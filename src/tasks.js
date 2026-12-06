'use strict';

/**
 * Tasks dua arah (P4): task bebas antara AI dan manusia.
 *
 * Murni: tidak menyentuh database, jam sistem selalu dioper. Yang dipakai ulang dari fondasi lama:
 * SLA jam kerja (`sla.js`) untuk tenggat bawaan, dan pertanyaan departemen (`department_questions`)
 * yang tampil sebagai task virtual tanpa dipindahkan datanya.
 */

const sla = require('./sla');

const TITLE_MAX = 140;
const BODY_MAX = 1000;
const RESULT_MAX = 2000;
const DEFAULT_DAILY_LIMIT = 10;
const MAX_DAILY_LIMIT = 100;
const MAX_OPEN_AI_CREATED_PER_CHAT = 3;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 15 * 60_000;
const MAX_DUE_AHEAD_MS = 90 * 24 * 3600_000;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const ASSIGNEE_KINDS = ['user', 'department', 'ai'];
const STATUSES = ['open', 'done', 'cancelled'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOOL_NAME = 'buat_tugas';

const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

/** Tenggat dari ambang SLA prioritas, dalam menit KERJA company (bukan menit dinding). */
function dueFromPriority(nowMs, priority = 'normal', timeZone = 'Asia/Jakarta') {
  const target = sla.AMBANG_MENIT[priority] || sla.AMBANG_MENIT.normal;
  const step = 15 * 60_000;
  let at = nowMs;
  let worked = 0;
  // Paling jauh 14 hari: perusahaan tanpa jam kerja tidak boleh membuat penyapu berputar tanpa ujung.
  for (let i = 0; i < 14 * 24 * 4 && worked < target; i += 1) {
    worked += sla.menitKerja(at, at + step, timeZone);
    at += step;
  }
  return new Date(Math.min(at, nowMs + 14 * 24 * 3600_000));
}

/**
 * Validasi pembuatan task dari manusia (API). Mengembalikan { error } atau { value }.
 * Task untuk AI: hanya supervisor, wajib menunjuk chat, tenggat bawaan = sekarang.
 */
function validateCreate(input = {}, { supervisor = false, nowMs = Date.now(), timeZone } = {}) {
  const title = clean(input.title, TITLE_MAX);
  if (!title) return { error: 'Judul tugas wajib diisi.' };
  const body = String(input.body || '').trim().slice(0, BODY_MAX);
  const assigneeKind = input.assigneeKind;
  if (!ASSIGNEE_KINDS.includes(assigneeKind)) return { error: 'Pemegang tugas harus user, department, atau ai.' };
  let assigneeId = null;
  if (assigneeKind === 'ai') {
    if (!supervisor) return { error: 'Hanya supervisor yang dapat memberi tugas ke AI.' };
  } else {
    assigneeId = String(input.assigneeId || '');
    if (!UUID.test(assigneeId)) return { error: 'Pilih pemegang tugas yang valid.' };
  }
  const chatId = input.chatId ? String(input.chatId).slice(0, 128) : null;
  if (assigneeKind === 'ai' && !chatId) return { error: 'Tugas untuk AI harus menunjuk chat customer.' };
  if (assigneeKind === 'ai' && chatId.endsWith('@g.us')) return { error: 'Tugas AI tidak untuk grup.' };
  const priority = input.priority || 'normal';
  if (!PRIORITIES.includes(priority)) return { error: 'Prioritas tidak dikenal.' };
  let dueAt = null;
  if (input.dueAt) {
    const ms = Date.parse(input.dueAt);
    if (!Number.isFinite(ms)) return { error: 'Tenggat tidak valid.' };
    if (ms > nowMs + MAX_DUE_AHEAD_MS) return { error: 'Tenggat maksimal 90 hari ke depan.' };
    dueAt = new Date(ms);
  } else if (assigneeKind !== 'ai') {
    dueAt = dueFromPriority(nowMs, priority, timeZone);
  }
  return { value: { title, body, assigneeKind, assigneeId, chatId, priority, dueAt } };
}

/** Pertanyaan departemen sebagai task virtual (tidak disimpan di `tasks`). */
function departmentQuestionAsTask(q) {
  const answered = q.status === 'answered';
  return {
    id: q.id,
    source: 'department_question',
    kind: 'department_question',
    title: clean(q.question, TITLE_MAX),
    body: q.customerText ? `Pesan customer: ${clean(q.customerText, 300)}` : '',
    assigneeKind: 'department',
    assigneeId: q.departmentId || null,
    assigneeName: q.department || null,
    chatId: q.chatId || null,
    priority: 'normal',
    dueAt: null,
    status: answered ? 'done' : 'open',
    createdByKind: 'ai',
    createdByName: null,
    result: q.answer || null,
    execStatus: null,
    overdue: false,
    createdAt: q.createdAt,
    updatedAt: q.answeredAt || q.createdAt,
  };
}

/** Bentuk yang dikirim ke klien dari baris `tasks`. */
function view(row, { nowMs = Date.now() } = {}) {
  const dueMs = row.dueAt ? new Date(row.dueAt).getTime() : null;
  return {
    id: row.id,
    source: 'task',
    kind: 'free',
    title: row.title,
    body: row.body || '',
    assigneeKind: row.assigneeKind,
    assigneeId: row.assigneeId || null,
    assigneeName: row.assigneeKind === 'ai' ? 'AI' : (row.assigneeName || null),
    chatId: row.chatId || null,
    priority: row.priority,
    dueAt: row.dueAt || null,
    status: row.status,
    createdByKind: row.createdByKind,
    createdByName: row.createdByKind === 'ai' ? 'AI' : (row.createdByName || null),
    result: row.result || null,
    execStatus: row.execStatus || null,
    overdue: row.status === 'open' && dueMs != null && dueMs < nowMs && row.assigneeKind !== 'ai',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * actor = { userId, supervisor, departmentIds: Set<string> }.
 * Supervisor melihat semuanya; anggota biasa hanya yang menyangkut dirinya atau departemennya.
 */
function involves(task, actor) {
  if (task.assigneeKind === 'user' && task.assigneeId === actor.userId) return true;
  if (task.assigneeKind === 'department' && actor.departmentIds.has(task.assigneeId)) return true;
  if (task.createdByKind === 'user' && task.createdByUserId === actor.userId) return true;
  return false;
}
const canSee = (task, actor) => actor.supervisor || involves(task, actor);
/** Menyelesaikan/mengubah: pemegang, anggota departemen pemegang, pembuat, atau supervisor. */
const canAct = (task, actor) => actor.supervisor || involves(task, actor);

/** Saringan layar: mine | ai | from_ai | department. Task departemen virtual ikut semua kecuali ai. */
function matchesFilter(task, filter, { actor, departmentId = null } = {}) {
  if (filter === 'mine') {
    return (task.assigneeKind === 'user' && task.assigneeId === actor.userId)
      || (task.assigneeKind === 'department' && actor.departmentIds.has(task.assigneeId));
  }
  if (filter === 'ai') return task.assigneeKind === 'ai';
  if (filter === 'from_ai') return task.createdByKind === 'ai';
  if (filter === 'department') {
    return task.assigneeKind === 'department' && (!departmentId || task.assigneeId === departmentId);
  }
  return true;
}

/** Spesifikasi alat `buat_tugas`: AI memberi kerjaan ke departemen. */
function toolSpec({ departments, run }) {
  return {
    name: TOOL_NAME,
    description: 'Beri tugas ke departemen internal (mis. Finance cek transfer, Gudang siapkan barang) untuk dikerjakan manusia. Pakai untuk kerjaan yang harus dilakukan staf, BUKAN untuk pertanyaan yang jawabannya dibutuhkan customer sekarang (itu ask_department). Satu tugas per kebutuhan.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['department', 'title'],
      properties: {
        department: { type: 'string', enum: departments.map((d) => d.name), description: 'Departemen yang paling berwenang.' },
        title: { type: 'string', maxLength: TITLE_MAX, description: 'Satu kalimat jelas apa yang harus dikerjakan, mis. "Cek transfer Rp 1.200.000 dari Budi".' },
        detail: { type: 'string', maxLength: BODY_MAX, description: 'Rincian singkat yang staf butuhkan (jumlah, barang, bukti yang sudah ada). Tanpa data pribadi yang tidak perlu.' },
        priority: { type: 'string', enum: PRIORITIES, description: 'Bawaan normal; urgent hanya bila customer menunggu di tempat.' },
      },
    },
    run,
  };
}

function guide(departments) {
  const names = departments.map((d) => d.name).join(', ');
  return `## MEMBERI TUGAS KE TIM (alat ${TOOL_NAME})
Departemen: ${names}.
Kalau customer membutuhkan sesuatu yang HARUS dikerjakan staf (cek transfer masuk, siapkan atau kirim barang, hubungi balik, proses retur), panggil ${TOOL_NAME} sekali dengan judul yang jelas, lalu beri tahu customer dengan jujur bahwa tim akan menindaklanjuti. Jangan menjanjikan jam selesai yang tidak ada di data.
- Jawaban atas pertanyaan customer yang belum kamu ketahui tetap lewat ask_department, bukan ${TOOL_NAME}.
- Jangan menyebut nama departemen, kata "tugas", atau proses internal ke customer: cukup bilang "kami teruskan ke tim terkait".
- Jangan membuat tugas untuk hal yang bisa kamu jawab sendiri, dan jangan membuat tugas kembar untuk chat yang sama.`;
}

/**
 * Prompt untuk AI yang mengeksekusi task dari staf: menulis SATU pesan WhatsApp ke customer.
 * `history` = [{ role: 'user'|'assistant', content }] terbaru di akhir.
 */
function executionPrompt({ task, history = [] }) {
  const lines = history.slice(-10).map((h) => `${h.role === 'user' ? 'Customer' : 'Kamu/tim'}: ${clean(h.content, 300)}`).join('\n');
  const instruction = [`Tugas: ${task.title}`, task.body ? `Rincian: ${task.body}` : ''].filter(Boolean).join('\n');
  return `[TUGAS DARI STAF, bukan pesan customer]
${instruction}

Percakapan terakhir:
${lines || '(belum ada riwayat)'}

Tulis SATU pesan WhatsApp untuk customer ini yang menjalankan tugas di atas, dengan gaya dan persona yang sama seperti balasan biasa. Aturan: jangan menyebut tugas, staf, atau sistem; jangan mengarang harga, stok, atau janji yang tidak ada di pengetahuan; tanpa daftar bernomor. Kalau tugas ini tidak bisa dijalankan dengan data yang ada atau tidak pantas dikirim sekarang, balas hanya dengan [DIAM].`;
}

/** Batas harian efektif (1..100), bawaan 10. */
function dailyLimit(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_DAILY_LIMIT) : DEFAULT_DAILY_LIMIT;
}

function validateSettings(patch = {}) {
  for (const key of ['aiTaskCreate', 'aiTaskRun']) {
    if (patch[key] !== undefined && typeof patch[key] !== 'boolean') return `${key} harus true atau false.`;
  }
  if (patch.aiTaskDailyLimit !== undefined && patch.aiTaskDailyLimit !== null
    && (!Number.isInteger(patch.aiTaskDailyLimit) || patch.aiTaskDailyLimit < 1 || patch.aiTaskDailyLimit > MAX_DAILY_LIMIT)) {
    return `Batas harian harus 1 sampai ${MAX_DAILY_LIMIT}.`;
  }
  return null;
}

module.exports = {
  TOOL_NAME, TITLE_MAX, BODY_MAX, RESULT_MAX, DEFAULT_DAILY_LIMIT, MAX_DAILY_LIMIT, MAX_OPEN_AI_CREATED_PER_CHAT,
  MAX_ATTEMPTS, RETRY_MS, PRIORITIES, ASSIGNEE_KINDS, STATUSES, UUID, clean,
  dueFromPriority, validateCreate, departmentQuestionAsTask, view, canSee, canAct, involves, matchesFilter,
  toolSpec, guide, executionPrompt, dailyLimit, validateSettings,
};
