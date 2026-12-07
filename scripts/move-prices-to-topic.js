#!/usr/bin/env node
'use strict';

/**
 * Memindahkan harga dari playbook bagian Umum ke Topik, per company, dari file rencana (data).
 *
 * Aturan Hanny 7 Des 2026: harga hanya sah dari Topik playbook atau integrasi, bukan dari bagian
 * Umum (docs/KONTRAK-INTEGRASI.md bagian 12b). Skrip ini umum untuk semua company: tidak ada cek
 * slug. Perbedaan antar company hanya ada di file rencana `playbooks/harga-ke-topik/<slug>.json`.
 *
 *   node scripts/move-prices-to-topic.js <rencana.json>... [--dry-run]           tampilkan diff, tidak menulis
 *   node scripts/move-prices-to-topic.js <rencana.json>... --apply --backup-dir D cadangkan ke D, lalu tulis
 *   node scripts/move-prices-to-topic.js --rollback <cadangan.json> [--apply]     kembalikan dari cadangan
 *   node scripts/move-prices-to-topic.js <rencana.json> --seed <folder> [--apply] samakan seed playbooks/<slug>/
 *   node scripts/move-prices-to-topic.js --audit                                  angka uang tersisa di Umum/Fakta semua company
 *
 * Bawaan selalu dry-run. Tiap company ditulis dalam satu transaksi. Sebelum menulis, baris lama
 * (semua produk dan dokumen playbook company itu, plus Fakta yang disentuh) disimpan ke file cadangan.
 *
 * Bentuk rencana:
 * {
 *   "company": "<slug>",
 *   "topic": { "name": "...", "description": "...", "isDefault": true },   // boleh null (tanpa Topik)
 *   "edits": [ { "kind": "qna", "find": "teks persis", "replace": "teks baru", "all": false } ],
 *   "topicDocs": { "qna": "isi dokumen Topik jenis itu", ... },
 *   "facts": [ { "question": "pertanyaan Fakta persis", "find": "...", "replace": "..." } ],
 *   "keep": [ { "kind": "handoff", "text": "potongan yang tetap memuat angka", "reason": "..." } ],
 *   "drop": [ { "key": "idr:104000", "reason": "contoh format, bukan harga jual" } ]
 * }
 * Fakta: "kind" di keep ditulis "fact:<pertanyaan>"; "field": "question" menyunting pertanyaannya.
 *
 * Pemeriksaan sebelum menulis (gagal = tidak ada yang ditulis untuk company itu):
 *  - tiap `find` ada tepat sekali (atau minimal sekali bila `all`), kecuali sudah diterapkan;
 *  - sesudah suntingan, bagian Umum dan Fakta tidak memuat angka uang lagi, kecuali yang tercatat di `keep`;
 *  - tiap angka uang yang hilang dari Umum/Fakta muncul di dokumen Topik (tidak ada harga yang lenyap);
 *  - dokumen Topik yang sudah ada dengan isi berbeda tidak ditimpa.
 */

const fs = require('node:fs');
const path = require('node:path');
const { extractAmounts } = require('../src/price-guard.js');

const KINDS = ['persona', 'compliance', 'qna', 'discovery', 'objection', 'closing', 'followup', 'handoff'];

/** Judul bagian di seed Markdown yang dikenali src/playbook-import.js untuk tiap jenis. */
const SEED_HEADINGS = {
  persona: 'Persona dan gaya bicara',
  compliance: 'Larangan',
  qna: 'Tanya jawab',
  discovery: 'Menggali kebutuhan',
  objection: 'Keberatan',
  closing: 'Closing',
  followup: 'Follow-up',
  handoff: 'Kapan menyerahkan ke manusia',
};

// ── Angka uang ──────────────────────────────────────────────────────────────

/**
 * Semua angka uang di teks: rupiah (pola penjaga harga + "Rp0" kecil) dan dolar ("$20", "20 USD").
 * `key` dipakai membandingkan sebelum/sesudah; `raw` potongan teks aslinya.
 */
function moneyTokens(text) {
  const value = String(text || '');
  const out = [];
  const seen = new Set();
  const push = (key, index, raw) => {
    const id = `${index}:${key}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ key, index, raw });
  };
  for (const hit of extractAmounts(value)) push(`idr:${hit.amount}`, hit.index, value.slice(hit.index, hit.end ?? hit.index + 12));
  // Rupiah kecil yang tidak dihitung penjaga harga (di bawah 1.000), mis. "Fee Rp0".
  for (const m of value.matchAll(/\bRp\.?\s*(\d{1,3})(?![\d.,]*\d)/gi)) {
    if (out.some((t) => t.index === m.index)) continue;
    push(`idr:${Number(m[1])}`, m.index, m[0]);
  }
  const usd = (raw) => String(raw).replace(/[.,]$/, '').replace(/,/g, '.');
  for (const m of value.matchAll(/(?:US\$|\$)\s?(\d[\d.,]*\d|\d)/g)) push(`usd:${usd(m[1])}`, m.index, m[0]);
  for (const m of value.matchAll(/(?<![\w$])(\d[\d.,]*\d|\d)\s?(?:USD|dolar|dollar)\b/gi)) push(`usd:${usd(m[1])}`, m.index, m[0]);
  return out.sort((a, b) => a.index - b.index);
}

const countKeys = (tokens) => tokens.reduce((map, t) => map.set(t.key, (map.get(t.key) || 0) + 1), new Map());

// ── Perencanaan (murni, tanpa database) ──────────────────────────────────────

function occurrences(haystack, needle) {
  if (!needle) return 0;
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n += 1;
  return n;
}

function validatePlan(plan) {
  const problems = [];
  if (!plan || typeof plan !== 'object') return ['rencana bukan objek JSON'];
  if (!plan.company || typeof plan.company !== 'string') problems.push('"company" wajib diisi (slug atau id)');
  if (plan.topic != null) {
    if (!plan.topic.name || !String(plan.topic.name).trim()) problems.push('"topic.name" wajib diisi');
  }
  const topicDocs = plan.topicDocs || {};
  for (const kind of Object.keys(topicDocs)) {
    if (!KINDS.includes(kind)) problems.push(`topicDocs: jenis tidak dikenal "${kind}"`);
    if (!String(topicDocs[kind] || '').trim()) problems.push(`topicDocs.${kind} kosong`);
  }
  if (Object.keys(topicDocs).length && !plan.topic) problems.push('topicDocs butuh "topic"');
  for (const [i, edit] of (plan.edits || []).entries()) {
    if (!KINDS.includes(edit.kind)) problems.push(`edits[${i}]: jenis tidak dikenal "${edit.kind}"`);
    if (typeof edit.find !== 'string' || !edit.find) problems.push(`edits[${i}]: "find" kosong`);
    if (typeof edit.replace !== 'string') problems.push(`edits[${i}]: "replace" wajib string`);
    if (edit.find && edit.replace && edit.replace.includes(edit.find)) problems.push(`edits[${i}]: "replace" memuat "find" (tidak idempoten)`);
  }
  for (const [i, fact] of (plan.facts || []).entries()) {
    if (!fact.question || typeof fact.find !== 'string' || !fact.find || typeof fact.replace !== 'string') {
      problems.push(`facts[${i}]: butuh question, find, replace`);
    }
  }
  for (const [i, keep] of (plan.keep || []).entries()) {
    if (!keep.text || !keep.reason || !keep.kind) problems.push(`keep[${i}]: butuh kind, text, reason`);
  }
  for (const [i, drop] of (plan.drop || []).entries()) {
    if (!/^(idr|usd):[\d.]+$/.test(String(drop.key || '')) || !drop.reason) problems.push(`drop[${i}]: butuh key (mis. "idr:104000") dan reason`);
  }
  return problems;
}

function applyEdit(text, edit) {
  const n = occurrences(text, edit.find);
  if (n === 0) {
    // Sudah diterapkan di jalan sebelumnya: teks pengganti ada, teks lama tidak.
    if (edit.replace && text.includes(edit.replace)) return { text, status: 'sudah' };
    return { text, error: `tidak ditemukan: ${JSON.stringify(edit.find.slice(0, 80))}` };
  }
  if (!edit.all && n !== 1) return { text, error: `muncul ${n} kali (pakai "all": true atau perpanjang "find"): ${JSON.stringify(edit.find.slice(0, 80))}` };
  return { text: text.split(edit.find).join(edit.replace), status: 'ubah', count: n };
}

/**
 * Hitung perubahan dari keadaan sekarang.
 * @param {{ products: object[], docs: object[], facts: object[] }} state
 *   products: { id, name, description, active, isDefault }
 *   docs:     { kind, productId, contentMd }  (productId null = Umum)
 *   facts:    { id, question, answer }
 * @returns {{ errors: string[], general: Map, facts: object[], topic: object|null, topicDocs: object[], report: object }}
 */
function planChanges(state, plan) {
  const errors = validatePlan(plan);
  if (errors.length) return { errors };

  const generalBefore = new Map(state.docs.filter((d) => !d.productId).map((d) => [d.kind, d.contentMd]));
  const generalAfter = new Map(generalBefore);
  const editLog = [];
  for (const [i, edit] of (plan.edits || []).entries()) {
    if (!generalAfter.has(edit.kind)) { errors.push(`edits[${i}]: dokumen Umum "${edit.kind}" tidak ada`); continue; }
    const result = applyEdit(generalAfter.get(edit.kind), edit);
    if (result.error) { errors.push(`edits[${i}] (${edit.kind}): ${result.error}`); continue; }
    generalAfter.set(edit.kind, result.text);
    editLog.push({ index: i, kind: edit.kind, status: result.status, count: result.count || 0 });
  }

  // Fakta: `field` "answer" (bawaan) atau "question". Pertanyaan juga ikut ke prompt AI.
  const factChanges = [];
  const norm = (q) => String(q).trim().toLowerCase();
  // Pertanyaan yang sudah diganti di jalan sebelumnya tetap ditemukan lewat nama barunya (idempoten).
  const renamed = (q) => (plan.facts || [])
    .filter((c) => c.field === 'question' && norm(c.question) === norm(q))
    .reduce((acc, c) => acc.split(c.find).join(c.replace), q);
  for (const [i, change] of (plan.facts || []).entries()) {
    const want = norm(change.question);
    const fact = state.facts.find((f) => norm(f.question) === want)
      || state.facts.find((f) => factChanges.find((c) => c.id === f.id && norm(c.questionAfter) === want))
      || state.facts.find((f) => norm(f.question) === norm(renamed(change.question)));
    if (!fact) { errors.push(`facts[${i}]: Fakta tidak ditemukan: ${JSON.stringify(change.question.slice(0, 80))}`); continue; }
    let entry = factChanges.find((c) => c.id === fact.id);
    if (!entry) {
      entry = { id: fact.id, question: fact.question, questionAfter: fact.question, before: String(fact.answer || ''), after: String(fact.answer || '') };
      factChanges.push(entry);
    }
    const field = change.field === 'question' ? 'questionAfter' : 'after';
    const result = applyEdit(entry[field], change);
    if (result.error) { errors.push(`facts[${i}]: ${result.error}`); continue; }
    entry[field] = result.text;
  }
  const factText = (f) => {
    const c = factChanges.find((x) => x.id === f.id);
    return c ? `${c.questionAfter}\n${c.after}` : `${f.question}\n${f.answer || ''}`;
  };
  const factLabel = (f) => `fact:${factChanges.find((x) => x.id === f.id)?.questionAfter ?? f.question}`;

  // Angka uang yang tersisa di Umum dan Fakta harus tercatat di `keep`.
  const keeps = plan.keep || [];
  const leftover = [];
  const scan = (label, text) => {
    for (const token of moneyTokens(text)) {
      const kept = keeps.some((k) => k.kind === label && text.includes(k.text) && k.text.includes(token.raw.trim()));
      if (!kept) leftover.push({ where: label, raw: token.raw.trim() });
    }
  };
  for (const [kind, text] of generalAfter) scan(kind, text);
  for (const fact of state.facts) {
    // Fakta yang tidak disentuh rencana juga diperiksa: harga di Fakta tidak dipakai AI saat kontrak on.
    scan(factLabel(fact), factText(fact));
  }
  for (const item of leftover) errors.push(`masih ada angka uang di ${item.where}: "${item.raw}" (pindahkan, atau catat di "keep" dengan alasannya)`);
  for (const [i, keep] of keeps.entries()) {
    const fact = keep.kind.startsWith('fact:') ? state.facts.find((f) => factLabel(f) === keep.kind) : null;
    const text = keep.kind.startsWith('fact:') ? (fact ? factText(fact) : '') : (generalAfter.get(keep.kind) || '');
    if (!text.includes(keep.text)) errors.push(`keep[${i}]: teks tidak ada di ${keep.kind}: ${JSON.stringify(keep.text.slice(0, 60))}`);
  }

  // Tidak ada harga yang lenyap: yang hilang dari Umum/Fakta harus ada di Topik.
  const topicText = Object.values(plan.topicDocs || {}).join('\n');
  const topicKeys = countKeys(moneyTokens(topicText));
  const beforeKeys = countKeys([...generalBefore.values(), ...factChanges.map((c) => `${c.question}\n${c.before}`)].flatMap(moneyTokens));
  const afterKeys = countKeys([...generalAfter.values(), ...factChanges.map((c) => `${c.questionAfter}\n${c.after}`)].flatMap(moneyTokens));
  const moved = [];
  for (const [key, n] of beforeKeys) {
    const gone = n - (afterKeys.get(key) || 0);
    if (gone <= 0) continue;
    moved.push({ key, count: gone });
    const dropped = (plan.drop || []).some((d) => d.key === key && d.reason);
    if (!topicKeys.has(key) && !dropped) errors.push(`angka ${key} dihapus dari Umum/Fakta tapi tidak ada di topicDocs (pindahkan, atau catat di "drop" dengan alasannya)`);
  }

  // Topik.
  let topic = null;
  const topicDocChanges = [];
  if (plan.topic) {
    const name = plan.topic.name.trim();
    const existing = state.products.find((p) => p.name.trim().toLowerCase() === name.toLowerCase()) || null;
    const isDefault = Boolean(plan.topic.isDefault);
    const otherDefault = state.products.find((p) => p.isDefault && p !== existing);
    if (isDefault && otherDefault) errors.push(`Topik bawaan sudah ada: "${otherDefault.name}". Lepas dulu di layar Latih AI.`);
    topic = {
      name,
      description: String(plan.topic.description || '').trim(),
      isDefault,
      existingId: existing?.id || null,
      status: !existing ? 'baru'
        : (existing.description === String(plan.topic.description || '').trim() && Boolean(existing.isDefault) === isDefault && existing.active !== false ? 'sama' : 'berubah'),
    };
    for (const [kind, content] of Object.entries(plan.topicDocs || {})) {
      const current = existing ? state.docs.find((d) => d.productId === existing.id && d.kind === kind) : null;
      const contentMd = String(content).trim();
      if (current && current.contentMd !== contentMd) {
        errors.push(`dokumen Topik "${name}" jenis ${kind} sudah ada dengan isi lain; rencana tidak menimpa tulisan orang`);
      }
      topicDocChanges.push({ kind, contentMd, status: !current ? 'baru' : 'sama' });
    }
  }

  const generalChanges = [...generalAfter]
    .filter(([kind, text]) => generalBefore.get(kind) !== text)
    .map(([kind, text]) => ({ kind, before: generalBefore.get(kind), after: text }));

  return {
    errors,
    general: generalChanges,
    facts: factChanges.filter((c) => c.before !== c.after || c.question !== c.questionAfter),
    topic,
    topicDocs: topicDocChanges,
    report: {
      edits: editLog,
      moved,
      kept: keeps.map((k) => ({ kind: k.kind, text: k.text, reason: k.reason })),
      dropped: (plan.drop || []).map((d) => ({ key: d.key, reason: d.reason })),
    },
  };
}

// ── Diff teks ────────────────────────────────────────────────────────────────

/** Diff baris sederhana (LCS) untuk dry-run. */
function lineDiff(before, after, { context = 1 } = {}) {
  const a = String(before || '').split('\n');
  const b = String(after || '').split('\n');
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) for (let j = n - 1; j >= 0; j -= 1) {
    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) { ops.push([' ', a[i]]); i += 1; j += 1; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(['-', a[i]]); i += 1; }
    else { ops.push(['+', b[j]]); j += 1; }
  }
  while (i < m) ops.push(['-', a[i++]]);
  while (j < n) ops.push(['+', b[j++]]);
  const keep = ops.map((op, k) => op[0] !== ' ' || ops.slice(Math.max(0, k - context), k + context + 1).some((o) => o[0] !== ' '));
  const lines = [];
  let skipped = false;
  ops.forEach((op, k) => {
    if (keep[k]) { lines.push(`${op[0]} ${op[1]}`); skipped = false; }
    else if (!skipped) { lines.push('  …'); skipped = true; }
  });
  return lines.join('\n');
}

function renderDryRun(slug, result) {
  const out = [`=== ${slug} ===`];
  if (result.topic) {
    out.push(`Topik: "${result.topic.name}" (${result.topic.status})${result.topic.isDefault ? ', Topik bawaan' : ''}`);
    for (const doc of result.topicDocs) {
      out.push(`--- Topik ${doc.kind} (${doc.status})`);
      if (doc.status === 'baru') out.push(doc.contentMd.split('\n').map((l) => `+ ${l}`).join('\n'));
    }
  }
  for (const change of result.general) {
    out.push(`--- Umum ${change.kind}`);
    out.push(lineDiff(change.before, change.after));
  }
  for (const change of result.facts) {
    out.push(`--- Fakta: ${change.question}`);
    if (change.question !== change.questionAfter) out.push(`- T: ${change.question}\n+ T: ${change.questionAfter}`);
    if (change.before !== change.after) out.push(lineDiff(change.before, change.after));
  }
  const moved = result.report.moved.map((m) => `${m.key}×${m.count}`).join(', ') || '-';
  out.push(`Ringkas: ${result.general.length} dokumen Umum, ${result.facts.length} Fakta, ${result.topicDocs.filter((d) => d.status === 'baru').length} dokumen Topik baru; angka keluar dari Umum/Fakta: ${moved}`);
  for (const keep of result.report.kept) out.push(`Dibiarkan (${keep.kind}): "${keep.text}" — ${keep.reason}`);
  for (const drop of result.report.dropped) out.push(`Dihapus tanpa dipindah: ${drop.key} — ${drop.reason}`);
  return out.join('\n');
}

// ── Database ─────────────────────────────────────────────────────────────────

async function readState(client, companyId, { lock = false } = {}) {
  const suffix = lock ? ' FOR UPDATE' : '';
  const products = await client.query(`
    SELECT id, name, description, active, is_default AS "isDefault", created_at AS "createdAt", updated_at AS "updatedAt"
    FROM playbook_products WHERE company_id = $1 ORDER BY created_at${suffix}
  `, [companyId]);
  const docs = await client.query(`
    SELECT id, kind, product_id AS "productId", content_md AS "contentMd", version, updated_at AS "updatedAt"
    FROM playbook_docs WHERE company_id = $1 ORDER BY product_id NULLS FIRST, kind${suffix}
  `, [companyId]);
  const facts = await client.query(`
    SELECT id, category, question, answer, updated_at AS "updatedAt"
    FROM playbook_facts WHERE company_id = $1 ORDER BY category, question${suffix}
  `, [companyId]);
  return { products: products.rows, docs: docs.rows, facts: facts.rows };
}

async function resolveCompany(client, idOrSlug) {
  const result = await client.query(`
    SELECT id, slug FROM companies WHERE id::text = $1 OR lower(slug) = lower($1)
    ORDER BY (id::text = $1) DESC LIMIT 1
  `, [String(idOrSlug)]);
  return result.rows[0] || null;
}

/** Simpan dokumen seperti Database.savePlaybookDoc: versi lama masuk riwayat, version naik bila isi berubah. */
async function saveDoc(client, { companyId, productId, kind, contentMd }) {
  const existing = await client.query(`
    SELECT id, content_md, version FROM playbook_docs
    WHERE company_id = $1 AND kind = $2 AND product_id IS NOT DISTINCT FROM $3::uuid FOR UPDATE
  `, [companyId, kind, productId]);
  const prev = existing.rows[0];
  if (prev && prev.content_md === contentMd) return 'sama';
  if (prev) {
    await client.query('INSERT INTO playbook_doc_versions (doc_id, version, content_md, updated_by) VALUES ($1, $2, $3, NULL)',
      [prev.id, prev.version, prev.content_md]);
    await client.query('UPDATE playbook_docs SET content_md = $2, version = version + 1, updated_by = NULL, updated_at = NOW() WHERE id = $1',
      [prev.id, contentMd]);
    return 'ubah';
  }
  await client.query(`
    INSERT INTO playbook_docs (company_id, product_id, kind, content_md, interview, updated_by)
    VALUES ($1, $2::uuid, $3, $4, '[]'::jsonb, NULL)
  `, [companyId, productId, kind, contentMd]);
  return 'baru';
}

function backupPath(dir, slug) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return path.join(dir, `harga-ke-topik-${slug}-${stamp}.json`);
}

/**
 * Jalankan satu rencana. dry-run tidak membuka transaksi tulis.
 * @returns {Promise<{ slug, result, backupFile? }>}
 */
async function runPlan(pool, plan, { apply = false, backupDir = null } = {}) {
  const client = await pool.connect();
  try {
    const company = await resolveCompany(client, plan.company);
    if (!company) throw new Error(`company "${plan.company}" tidak ditemukan`);
    if (!apply) {
      const state = await readState(client, company.id);
      return { slug: company.slug, result: planChanges(state, plan) };
    }
    if (!backupDir) throw new Error('--apply butuh --backup-dir <folder>');
    await client.query('BEGIN');
    const state = await readState(client, company.id, { lock: true });
    const result = planChanges(state, plan);
    if (result.errors.length) {
      await client.query('ROLLBACK');
      return { slug: company.slug, result };
    }
    // Cadangan ditulis sebelum baris pertama diubah; gagal menulis cadangan = tidak ada yang ditulis.
    const touchedFactIds = new Set(result.facts.map((f) => f.id));
    const backup = {
      format: 'harga-ke-topik/1',
      company: { id: company.id, slug: company.slug },
      takenAt: new Date().toISOString(),
      plan,
      products: state.products,
      docs: state.docs,
      facts: state.facts.filter((f) => touchedFactIds.has(f.id)),
    };
    fs.mkdirSync(backupDir, { recursive: true });
    const backupFile = backupPath(backupDir, company.slug);
    fs.writeFileSync(backupFile, `${JSON.stringify(backup, null, 2)}\n`, { flag: 'wx' });

    let productId = result.topic?.existingId || null;
    if (result.topic) {
      if (!productId) {
        const created = await client.query(`
          INSERT INTO playbook_products (company_id, name, description, is_default)
          VALUES ($1, $2, $3, $4) RETURNING id
        `, [company.id, result.topic.name, result.topic.description, result.topic.isDefault]);
        productId = created.rows[0].id;
      } else if (result.topic.status === 'berubah') {
        await client.query(`
          UPDATE playbook_products SET description = $3, is_default = $4, active = true, updated_at = NOW()
          WHERE id = $1 AND company_id = $2
        `, [productId, company.id, result.topic.description, result.topic.isDefault]);
      }
      for (const doc of result.topicDocs) {
        if (doc.status === 'baru') await saveDoc(client, { companyId: company.id, productId, kind: doc.kind, contentMd: doc.contentMd });
      }
    }
    for (const change of result.general) {
      await saveDoc(client, { companyId: company.id, productId: null, kind: change.kind, contentMd: change.after });
    }
    for (const change of result.facts) {
      await client.query('UPDATE playbook_facts SET question = $3, answer = $4, updated_by = NULL, updated_at = NOW() WHERE id = $1 AND company_id = $2',
        [change.id, company.id, change.questionAfter, change.after]);
    }
    await client.query('COMMIT');
    return { slug: company.slug, result, backupFile };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Kembalikan company ke isi cadangan: dokumen Umum dan Topik, produk, dan Fakta yang disentuh.
 * Topik yang dibuat sesudah cadangan dihapus (dokumennya ikut terhapus lewat FK).
 * Dokumen dikembalikan sebagai versi baru (riwayat tetap lengkap).
 */
async function rollback(pool, backup, { apply = false } = {}) {
  if (backup?.format !== 'harga-ke-topik/1') throw new Error('file cadangan tidak dikenal');
  const client = await pool.connect();
  const actions = [];
  try {
    await client.query('BEGIN');
    const companyId = backup.company.id;
    const state = await readState(client, companyId, { lock: true });
    const oldProducts = new Map(backup.products.map((p) => [p.id, p]));
    for (const product of state.products) {
      if (!oldProducts.has(product.id)) {
        actions.push(`hapus Topik baru "${product.name}"`);
        if (apply) await client.query('DELETE FROM playbook_products WHERE id = $1 AND company_id = $2', [product.id, companyId]);
      }
    }
    for (const old of backup.products) {
      const now = state.products.find((p) => p.id === old.id);
      if (!now) { actions.push(`Topik "${old.name}" sudah tidak ada, dilewati`); continue; }
      if (now.description !== old.description || Boolean(now.isDefault) !== Boolean(old.isDefault) || now.active !== old.active) {
        actions.push(`kembalikan setelan Topik "${old.name}"`);
        if (apply) {
          await client.query('UPDATE playbook_products SET description = $3, is_default = $4, active = $5, updated_at = NOW() WHERE id = $1 AND company_id = $2',
            [old.id, companyId, old.description, Boolean(old.isDefault), old.active]);
        }
      }
    }
    const docKey = (d) => `${d.productId || ''}:${d.kind}`;
    const oldDocs = new Map(backup.docs.map((d) => [docKey(d), d]));
    for (const doc of state.docs) {
      if (doc.productId && !oldProducts.has(doc.productId)) continue; // ikut terhapus bersama Topik baru
      const old = oldDocs.get(docKey(doc));
      if (!old) {
        actions.push(`hapus dokumen ${doc.productId ? 'Topik' : 'Umum'} ${doc.kind} yang dibuat sesudah cadangan`);
        if (apply) await client.query('DELETE FROM playbook_docs WHERE id = $1', [doc.id]);
      } else if (old.contentMd !== doc.contentMd) {
        actions.push(`kembalikan ${doc.productId ? 'Topik' : 'Umum'} ${doc.kind}`);
        if (apply) await saveDoc(client, { companyId, productId: doc.productId, kind: doc.kind, contentMd: old.contentMd });
      }
    }
    for (const old of backup.facts) {
      const now = await client.query('SELECT question, answer FROM playbook_facts WHERE id = $1 AND company_id = $2', [old.id, companyId]);
      if (!now.rows[0]) { actions.push(`Fakta "${old.question}" sudah tidak ada, dilewati`); continue; }
      if (now.rows[0].answer !== old.answer || now.rows[0].question !== old.question) {
        actions.push(`kembalikan Fakta "${old.question}"`);
        if (apply) {
          await client.query('UPDATE playbook_facts SET question = $3, answer = $4, updated_by = NULL, updated_at = NOW() WHERE id = $1 AND company_id = $2',
            [old.id, companyId, old.question, old.answer]);
        }
      }
    }
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    return { slug: backup.company.slug, actions };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// ── Seed playbooks/<slug>/ ───────────────────────────────────────────────────

function slugifyFile(name) {
  return String(name).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-') || 'topik';
}

/** Markdown seed untuk dokumen Topik; dibaca balik oleh scripts/load-playbooks.js. */
function renderTopicSeed(name, topicDocs) {
  const kinds = KINDS.filter((kind) => topicDocs[kind]);
  const sections = kinds.map((kind) => `## ${SEED_HEADINGS[kind]}\n\n${String(topicDocs[kind]).trim()}\n`);
  // Satu bagian saja: judul dokumen "#" akan dianggap tingkat potong oleh pemecah, jadi dihilangkan.
  return `${kinds.length > 1 ? `# ${name}\n\n` : ''}${sections.join('\n')}`;
}

/**
 * Terapkan rencana ke folder seed (produk.json + Markdown), lalu buktikan hasilnya sama dengan yang
 * akan ada di database: tiap file dibaca balik dengan pemecah yang sama dengan load-playbooks.
 */
function planSeed(folder, plan) {
  const { parsePlaybookFile } = require('./load-playbooks.js');
  const manifestPath = path.join(folder, 'produk.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const umumPath = path.join(folder, manifest.umum);
  const generalDocs = parsePlaybookFile(umumPath);
  const state = {
    products: (manifest.produk || []).map((p, i) => ({ id: `seed-${i}`, name: p.name, description: p.description || '', active: true, isDefault: Boolean(p.default) })),
    docs: [...generalDocs].map(([kind, contentMd]) => ({ kind, productId: null, contentMd })),
    facts: [],
  };
  const factless = { ...plan, facts: [], keep: (plan.keep || []).filter((k) => !k.kind.startsWith('fact:')) };
  const result = planChanges(state, factless);
  // Fakta tidak ada di seed; Fakta diperiksa di jalur database.
  if (result.errors.length) return { errors: result.errors };

  let umumText = fs.readFileSync(umumPath, 'utf8');
  for (const edit of plan.edits || []) {
    const r = applyEdit(umumText, edit);
    if (r.error) return { errors: [`seed ${manifest.umum}: ${r.error}`] };
    umumText = r.text;
  }
  const files = [{ file: manifest.umum, text: umumText }];
  const nextManifest = JSON.parse(JSON.stringify(manifest));
  if (plan.topic) {
    let entry = nextManifest.produk.find((p) => p.name.trim().toLowerCase() === plan.topic.name.trim().toLowerCase());
    if (!entry) {
      entry = { name: plan.topic.name.trim(), file: `${slugifyFile(plan.topic.name)}.md`, description: '' };
      nextManifest.produk.push(entry);
    }
    entry.description = String(plan.topic.description || '').trim();
    if (plan.topic.isDefault) entry.default = true;
    else delete entry.default;
    files.push({ file: entry.file, text: renderTopicSeed(entry.name, plan.topicDocs || {}) });
  }
  files.push({ file: 'produk.json', text: `${JSON.stringify(nextManifest, null, 2)}\n` });

  // Bukti: baca balik dari folder sementara, bandingkan dengan hasil rencana.
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'seed-harga-'));
  try {
    for (const f of files) fs.writeFileSync(path.join(tmp, f.file), f.text);
    const expectedGeneral = new Map(state.docs.map((d) => [d.kind, d.contentMd]));
    for (const change of result.general) expectedGeneral.set(change.kind, change.after);
    const gotGeneral = parsePlaybookFile(path.join(tmp, manifest.umum));
    const mismatch = [];
    for (const [kind, text] of expectedGeneral) if (gotGeneral.get(kind) !== text) mismatch.push(`Umum ${kind}`);
    if (plan.topic) {
      const entry = nextManifest.produk.find((p) => p.name.trim().toLowerCase() === plan.topic.name.trim().toLowerCase());
      const gotTopic = parsePlaybookFile(path.join(tmp, entry.file));
      for (const doc of result.topicDocs) if (gotTopic.get(doc.kind) !== doc.contentMd) mismatch.push(`Topik ${doc.kind}`);
      for (const kind of gotTopic.keys()) if (!result.topicDocs.some((d) => d.kind === kind)) mismatch.push(`Topik ${kind} (lebih)`);
    }
    if (mismatch.length) return { errors: [`seed tidak sama dengan hasil database: ${mismatch.join(', ')}`] };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { errors: [], files, result };
}

// ── Audit semua company (baca saja) ─────────────────────────────────────────

/** Angka uang yang masih ada di bagian Umum dan Fakta tiap company, plus jumlah Topik dan Topik bawaan. */
function auditState(state) {
  const general = state.docs.filter((d) => !d.productId)
    .flatMap((d) => moneyTokens(d.contentMd).map((t) => ({ where: `Umum ${d.kind}`, raw: t.raw.trim() })));
  const facts = state.facts
    .flatMap((f) => moneyTokens(`${f.question}\n${f.answer || ''}`).map((t) => ({ where: `Fakta "${String(f.question).slice(0, 50)}"`, raw: t.raw.trim() })));
  const active = state.products.filter((p) => p.active !== false);
  return { hits: [...general, ...facts], topics: active.length, defaultTopic: active.find((p) => p.isDefault)?.name || null };
}

async function audit(pool) {
  const client = await pool.connect();
  try {
    const companies = await client.query('SELECT id, slug FROM companies ORDER BY slug');
    const rows = [];
    for (const company of companies.rows) {
      const state = await readState(client, company.id);
      rows.push({ slug: company.slug, ...auditState(state) });
    }
    return rows;
  } finally {
    client.release();
  }
}

// ── CLI ──────────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = { plans: [], apply: false, backupDir: null, rollback: null, seed: null, audit: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--dry-run') args.apply = false;
    else if (a === '--backup-dir') args.backupDir = argv[++i];
    else if (a === '--rollback') args.rollback = argv[++i];
    else if (a === '--seed') args.seed = argv[++i];
    else if (a === '--audit') args.audit = true;
    else args.plans.push(a);
  }
  return args;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.plans.length && !args.rollback && !args.audit) {
    console.error('Pemakaian: node scripts/move-prices-to-topic.js <rencana.json>... [--dry-run | --apply --backup-dir D] | --rollback <cadangan.json> [--apply] | <rencana.json> --seed <folder> [--apply]');
    process.exit(2);
  }

  if (args.seed) {
    if (args.plans.length !== 1) throw new Error('--seed butuh tepat satu rencana');
    const out = planSeed(args.seed, readJson(args.plans[0]));
    if (out.errors.length) { console.error(out.errors.join('\n')); process.exit(1); }
    for (const f of out.files) {
      const target = path.join(args.seed, f.file);
      const same = fs.existsSync(target) && fs.readFileSync(target, 'utf8') === f.text;
      console.log(`${same ? 'sama  ' : 'ubah  '} ${target}`);
      if (args.apply && !same) fs.writeFileSync(target, f.text);
    }
    console.log(args.apply ? 'Seed ditulis.' : 'Simulasi seed. Tambahkan --apply untuk menulis.');
    return;
  }

  const Database = require('../src/database.js');
  const db = new Database({ logger: { info() {}, warn: console.warn } });
  if (!db.enabled) throw new Error('database tidak dikonfigurasi (DATABASE_URL atau PG*)');
  let failed = false;
  try {
    if (args.audit) {
      for (const row of await audit(db.pool)) {
        const head = `${row.slug}: Topik aktif ${row.topics}${row.defaultTopic ? `, bawaan "${row.defaultTopic}"` : ''}, angka uang di Umum/Fakta ${row.hits.length}`;
        console.log(head);
        for (const hit of row.hits) console.log(`  - ${hit.where}: ${hit.raw}`);
      }
      return;
    }
    if (args.rollback) {
      const out = await rollback(db.pool, readJson(args.rollback), { apply: args.apply });
      console.log(`=== rollback ${out.slug} ===`);
      console.log(out.actions.length ? out.actions.map((a) => `- ${a}`).join('\n') : '- tidak ada yang perlu dikembalikan');
      console.log(args.apply ? 'Rollback selesai.' : 'Simulasi rollback. Tambahkan --apply untuk menulis.');
      return;
    }
    for (const file of args.plans) {
      const plan = readJson(file);
      const out = await runPlan(db.pool, plan, { apply: args.apply, backupDir: args.backupDir });
      if (out.result.errors?.length) {
        failed = true;
        console.error(`=== ${out.slug}: DITOLAK, tidak ada yang ditulis ===\n${out.result.errors.map((e) => `- ${e}`).join('\n')}`);
        continue;
      }
      console.log(renderDryRun(out.slug, out.result));
      console.log(args.apply ? `Ditulis. Cadangan: ${out.backupFile}` : 'Simulasi. Tambahkan --apply --backup-dir <folder> untuk menulis.');
    }
  } finally {
    await db.pool.end();
  }
  if (failed) process.exit(1);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { auditState, moneyTokens, planChanges, applyEdit, lineDiff, renderDryRun, runPlan, rollback, planSeed, renderTopicSeed, validatePlan, KINDS };
