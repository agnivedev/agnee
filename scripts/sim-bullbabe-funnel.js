'use strict';

/*
 * Simulasi 10 skenario funnel WhatsApp Bull Babe lewat jalur server SUNGGUHAN:
 *   handleInboundMessage -> generateAutoReply -> buildReplyContext (catatan funnel, alat)
 *   -> alat (catat_funnel, cek_member, daftar_member, ajukan_connect) -> server WP PALSU
 *   (HTTP lokal, tanda tangan HMAC diperiksa) -> state di Postgres lokal.
 *
 * Model diganti "Rosa berskrip": tiap giliran memanggil alat yang ditentukan skenario,
 * lalu menyusun balasan dari hasil alat dan "Pertanyaan berikutnya" di catatan funnel.
 * Jadi transkrip ini menguji KODE (deteksi prefill, urutan tanya-jawab, arahan per jawaban,
 * penjaga daftar_member/ajukan_connect, event ke WP, bahasa EN, @lid), bukan gaya model.
 * Uji model asli lewat /v1/coach/simulate menyusul (butuh saldo OpenRouter).
 *
 * Jalankan: DATABASE_URL=postgres://… CREDENTIALS_ENCRYPTION_KEY=x node scripts/sim-bullbabe-funnel.js [out.md]
 * Tidak ada panggilan ke WhatsApp, WordPress, atau OpenRouter sungguhan.
 */

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');

const SECRET_READ = 'sim-read';
const SECRET_WRITE = 'sim-write';
const PLAYBOOK = fs.readFileSync(path.join(__dirname, '..', 'playbooks', 'bull-babe-capital', 'umum.md'), 'utf8');

/* ── WordPress palsu ─────────────────────────────────────────────────── */

const wp = { members: new Map(), calls: [], idem: new Map() };
const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

function startWp() {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      const url = new URL(req.url, 'http://x');
      const name = url.pathname.split('/').pop();
      const ts = req.headers['x-agnive-timestamp'];
      if (req.method === 'GET' && name === 'member') {
        const query = url.search.slice(1);
        const want = 'sha256=' + crypto.createHmac('sha256', SECRET_READ).update(`${ts}.${query}`).digest('hex');
        if (req.headers['x-agnive-signature'] !== want) return send(401, { ok: false, error: 'unauthorized' });
        const wa = url.searchParams.get('whatsapp');
        const m = wp.members.get(wa);
        wp.calls.push({ endpoint: 'member (GET)', whatsapp: wa, result: m ? 'found' : 'not_found' });
        return send(200, m ? { ok: true, found: true, member: { first_name: m.first, joined: '2026-11-20', accounts: m.accounts || [], rebate: {}, wd: {} } } : { ok: true, found: false });
      }
      const want = 'sha256=' + crypto.createHmac('sha256', SECRET_WRITE).update(`${ts}.POST.${name}.${sha(raw)}`).digest('hex');
      if (req.headers['x-agnive-signature'] !== want) { wp.calls.push({ endpoint: name, error: 'bad signature' }); return send(401, { ok: false, error: 'unauthorized' }); }
      const b = JSON.parse(raw);
      if (name === 'event') {
        wp.calls.push({ endpoint: 'event', type: b.type, whatsapp: b.whatsapp, data: b.data });
        return send(200, { ok: true, status: 'recorded', member: wp.members.has(b.whatsapp), stage: wp.members.has(b.whatsapp) ? 'no_account' : 'not_member' });
      }
      if (name === 'member-create') {
        if (wp.idem.has(b.idempotency_key)) return send(200, { ...wp.idem.get(b.idempotency_key), replayed: true });
        let out;
        // Bentuk respons mengikuti bullbabe PR #95 (agnee-funnel.php).
        const goUrl = b.broker ? `https://bullbabecapital.com/go/${b.broker.toLowerCase().replace(/\s+/g, '-')}/` : '';
        if (wp.members.has(b.whatsapp)) out = { ok: true, status: 'exists', first_name: wp.members.get(b.whatsapp).first, stage: 'connected', app_url: 'https://app.bullbabecapital.com', broker_url: goUrl };
        else if ([...wp.members.values()].some((m) => m.email === b.email)) { wp.calls.push({ endpoint: 'member-create', error: 'email_taken' }); return send(409, { ok: false, error: 'email_taken' }); }
        else {
          wp.members.set(b.whatsapp, { first: (b.name || '').split(' ')[0], email: b.email, accounts: [] });
          out = { ok: true, status: 'created', first_name: (b.name || '').split(' ')[0], stage: 'no_account', app_url: 'https://app.bullbabecapital.com', broker_url: goUrl };
        }
        wp.idem.set(b.idempotency_key, out);
        wp.calls.push({ endpoint: 'member-create', whatsapp: b.whatsapp, email: b.email.replace(/^(..).*(@.*)$/, '$1•••$2'), broker: b.broker, lang: b.lang, status: out.status });
        return send(200, out);
      }
      if (name === 'connect') {
        const m = wp.members.get(b.whatsapp);
        if (!m) { wp.calls.push({ endpoint: `connect ${b.mode}`, result: 'member_not_found' }); return send(404, { ok: false, error: 'member_not_found' }); }
        const summary = { broker: b.broker, identity: b.identity.replace(/^(..).*(@.*)$/, '$1•••$2'), number: b.trading_number ? `••••${b.trading_number.slice(-4)}` : '' };
        if (b.mode === 'preview') {
          wp.calls.push({ endpoint: 'connect preview', broker: b.broker, summary });
          return send(200, { ok: true, status: 'preview', proposal_token: `tok-${sha(raw).slice(0, 8)}`, needs_email_confirm: b.identity !== m.email, summary });
        }
        m.accounts.push({ broker: b.broker, status: 'pending', account: summary.number });
        wp.calls.push({ endpoint: 'connect submit', broker: b.broker, idempotency_key: b.idempotency_key.slice(0, 12) + '…' });
        return send(200, { ok: true, status: 'submitted', needs_email_confirm: b.identity !== m.email, account_ref: 'r1' });
      }
      return send(404, { ok: false });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/* ── Rosa berskrip ───────────────────────────────────────────────────── */

const turnPlan = []; // diisi per giliran: [{ tool, args }]
let lastDraft = '';
const trace = [];

function nextQuestionFrom(systemPrompt) {
  const m = systemPrompt.match(/Pertanyaan berikutnya \(SATU pertanyaan[^)]*\): "([^"]+)"/);
  return m ? m[1] : null;
}

function scriptedRosa() {
  return {
    enabled: true,
    async generateReply(text, opts = {}) {
      if (opts.purpose && opts.purpose !== 'auto_reply' && opts.purpose !== 'reply') return { text: 'SKIP', model: 'sim' };
      // Panggilan tanpa alat = penulisan ulang/pemeriksaan oleh penjaga balasan: kembalikan draf yang sama.
      if (!opts.tools?.length && lastDraft) return { text: lastDraft, model: 'rosa-berskrip' };
      const tools = Object.fromEntries((opts.tools || []).map((t) => [t.name, t]));
      const sp = opts.systemPrompt || '';
      const funnelNote = (sp.match(/## FUNNEL WHATSAPP BULL BABE[\s\S]*?(?=\n## |$)/) || [''])[0];
      const en = /full English/.test(funnelNote);
      const calls = turnPlan.splice(0);
      const results = [];
      for (const c of calls) {
        const tool = tools[c.tool];
        const out = tool ? await tool.run(c.args || {}) : { status: 'alat_tidak_ada' };
        results.push({ tool: c.tool, args: c.args, out });
      }
      trace.push({ tools: Object.keys(tools), results, section: (sp.match(/## FUNNEL WHATSAPP BULL BABE[\s\S]*?(?=\n## |\n\n## |$)/) || [''])[0] });
      // Balasan: hasil alat terakhir yang berarti, lalu pertanyaan berikutnya (dari hasil catat_funnel atau catatan funnel).
      const parts = [];
      const first = /Ini pesan pertama/.test(funnelNote);
      if (first) parts.push(en ? "Hi, I'm Rosa from Bull Babe 🐂 You'd like to register an account, great." : 'Halo Kak, Rosa dari Bull Babe 🐂 Mau daftar akun ya, siap aku bantu.');
      for (const r of results) {
        if (r.tool === 'daftar_member' && r.out.status === 'siap_konfirmasi') parts.push(en ? `Just to confirm, your email is ${r.out.email}? Reply YES if correct.` : `Aku cek dulu ya, emailnya ${r.out.email}? Balas YA kalau sudah benar.`);
        else if (r.tool === 'daftar_member') parts.push(`[daftar_member: ${r.out.status}] ${r.out.pesan.split('.')[0]}.`);
        if (r.tool === 'daftar_member' && r.out.pertanyaan_berikutnya !== undefined) results.lastNext = r.out;
        else if (r.tool === 'ajukan_connect' && r.out.status === 'siap_konfirmasi') parts.push(en ? `I'll submit: ${r.out.ringkasan.broker}, ${r.out.ringkasan.email}, account ${r.out.ringkasan.nomor_akun}. Correct? Reply YES.` : `Aku ajukan: ${r.out.ringkasan.broker}, email ${r.out.ringkasan.email}, akun ${r.out.ringkasan.nomor_akun}. Sudah benar? Balas YA.`);
        else if (r.tool === 'ajukan_connect') parts.push(`[ajukan_connect: ${r.out.status}] ${String(r.out.pesan).split('.')[0]}.`);
        else if (r.tool === 'cek_member') parts.push(`[cek_member: ${r.out.status}${r.out.nama_depan ? `, nama ${r.out.nama_depan}` : ''}]`);
      }
      for (const r of results) if (r.tool === 'catat_funnel' && Array.isArray(r.out?.sampaikan_dulu)) parts.push(...r.out.sampaikan_dulu);
      const lastFunnel = results.lastNext ? { out: results.lastNext } : [...results].reverse().find((r) => r.tool === 'catat_funnel');
      const pending = results.some((r) => r.out?.status === 'siap_konfirmasi');
      const q = lastFunnel ? lastFunnel.out.pertanyaan_berikutnya : nextQuestionFrom(sp);
      if (!pending && q) parts.push(q);
      if (!pending && !q) {
        const arahan = lastFunnel ? lastFunnel.out.arahan : (sp.match(/\n- ([^\n]+)/) || [])[1] ? [sp.match(/Langkah sekarang: ([^\n]+)/)?.[1]] : [];
        parts.push(`[arahan: ${(arahan || []).filter(Boolean).join(' | ').slice(0, 400)}]`);
      }
      lastDraft = parts.join(' ');
      return { text: lastDraft, model: 'rosa-berskrip', toolCalls: results.map((r) => ({ name: r.tool, args: r.args || {} })) };
    },
    async generateJson() { return null; },
  };
}

/* ── Database palsu + Postgres sungguhan untuk tabel funnel ──────────── */

function fakeDatabase(pool, companyId) {
  const outbound = [];
  const turns = new Map(); // chatId -> [{ from, body }] seperti database.fullConversation
  return {
    outbound,
    enabled: true, connected: true, pool,
    async connect() {}, async close() {},
    status() { return { driver: 'postgresql', connected: true }; },
    async resolveCompanyId(ref) { return ref === companyId || ref === 'bull-babe-capital' ? companyId : null; },
    async getAiSettings() { return { enabled: true, modelChain: [], identity: 'team_member' }; },
    async getCompanyConfig() { return { slug: 'bull-babe-capital', planStatus: 'active', status: 'active', knowledgeClient: 'bzone', aiMessageLimit: 0, aiMessageCount: 0, replyDelayEnabled: false, timezone: 'Asia/Jakarta' }; },
    async getPlaybookContext() { return PLAYBOOK; },
    async listWhatsappConnections() { return [{ id: '33333333-3333-4333-8333-333333333333', connectionKey: 'whatsapp-main', label: 'Rosa', phoneNumber: null, isActive: true, agentMode: 'standard' }]; },
    async incrementAiMessageCount() { return { exceeded: false, count: 1, limit: 0 }; },
    async recordOutboundReply(r) { outbound.push(r); (turns.get(r.chatId) || turns.set(r.chatId, []).get(r.chatId)).push({ from: 'ai', body: r.body }); return true; },
    async fullConversation(cid, chatId) { return [...(turns.get(chatId) || [])]; },
    async getFollowUpSettings() { return { enabled: false }; },
    async recordInboundMessage(cid, m) { (turns.get(m.chatId) || turns.set(m.chatId, []).get(m.chatId)).push({ from: 'customer', body: m.body, type: 'chat' }); return true; },
    async markFollowUpReplied() {}, async stopFollowUpSequence() {}, async upsertContactName() {},
    async listBroadcastOptOuts() { return []; },
    async getReplyDelaySettings() { return { replyDelayEnabled: false }; },
    async getMemberStage(cid, chatId) {
      const r = await pool.query('SELECT stage, stage_at AS "stageAt", last_event AS "lastEvent", last_event_at AS "lastEventAt" FROM member_funnel WHERE company_id = $1 AND chat_id = $2', [cid, chatId]);
      return r.rows[0] || null;
    },
    async phoneForLid() { return null; },
  };
}

/* ── Skenario ────────────────────────────────────────────────────────── */

const yes = (id) => ({ tool: id, args: { mode: 'submit' } });
const SCENARIOS = [
  {
    title: '1. Valetax, prefill ID, belum punya akun broker, belum paham rebate',
    chat: '6281100000001@c.us',
    turns: [
      ['saya mau mendaftar akun Valetax', []],
      ['belum kak, apa itu?', [{ tool: 'catat_funnel', args: { paham_rebate: 'belum' } }]],
      ['oh gitu. biasanya di valetax juga', [{ tool: 'catat_funnel', args: { broker_biasa: 'Valetax' } }]],
      ['belum punya', [{ tool: 'catat_funnel', args: { punya_akun: 'belum' } }]],
      ['baru mau mulai kak', [{ tool: 'catat_funnel', args: { frekuensi: 'baru_mulai' } }]],
      ['andi.pratama@gmail.com', [{ tool: 'cek_member' }, { tool: 'daftar_member', args: { mode: 'preview', email: 'andi.pratama@gmail.com', name: 'Andi Pratama' } }]],
      ['ya betul', [yes('daftar_member')]],
    ],
  },
  {
    title: '2. Exness, prefill ID, sudah punya akun Exness (IB lain), connect dari chat',
    chat: '6281100000002@c.us',
    turns: [
      ['Saya mau mendaftar akun Exness', []],
      ['udah tau, rebate dari komisi kan. biasa di exness, udah punya akun, trading tiap hari', [{ tool: 'catat_funnel', args: { paham_rebate: 'sudah', broker_biasa: 'Exness', punya_akun: 'sudah', frekuensi: 'harian' } }]],
      ['budi.s@yahoo.co', [{ tool: 'cek_member' }, { tool: 'daftar_member', args: { mode: 'preview', email: 'budi.s@yahoo.co', name: 'Budi' } }]],
      ['eh salah, budi.s@yahoo.com', [{ tool: 'daftar_member', args: { mode: 'preview', email: 'budi.s@yahoo.com', name: 'Budi' } }]],
      ['iya', [yes('daftar_member')]],
      ['email exness budi.s@yahoo.com akun 51234567', [{ tool: 'ajukan_connect', args: { mode: 'preview', name: 'Budi Santoso', broker: 'Exness', identity: 'budi.s@yahoo.com', trading_number: '51234567' } }]],
      ['ya', [{ tool: 'ajukan_connect', args: { mode: 'submit', proposal_id: '__last_connect__' } }]],
    ],
  },
  {
    title: '3. PU Prime, prefill ID, member menjawab dua pertanyaan sekaligus',
    chat: '6281100000003@c.us',
    turns: [
      ['saya mau mendaftar akun PU Prime', []],
      ['sudah paham kak, biasanya di octafx', [{ tool: 'catat_funnel', args: { paham_rebate: 'sudah', broker_biasa: 'OctaFX' } }]],
      ['belum punya pu prime', [{ tool: 'catat_funnel', args: { punya_akun: 'belum' } }]],
      ['mingguan', [{ tool: 'catat_funnel', args: { frekuensi: 'mingguan' } }]],
    ],
  },
  {
    title: '4. VT Markets, prefill ID, member mengirim password (ditolak)',
    chat: '6281100000004@c.us',
    turns: [
      ['saya mau mendaftar akun VT Markets', []],
      ['sudah. biasa vt markets, belum punya akun, harian', [{ tool: 'catat_funnel', args: { paham_rebate: 'sudah', broker_biasa: 'VT Markets', punya_akun: 'belum', frekuensi: 'harian' } }]],
      ['email citra@gmail.com password: Citra123', [{ tool: 'daftar_member', args: { mode: 'preview', name: 'Citra Dewi', email: 'citra@gmail.com' } }]],
    ],
  },
  {
    title: '5. Vantage, prefill EN (full English)',
    chat: '6581100000005@c.us',
    turns: [
      ['I want to register a Vantage account', []],
      ["No, what's that?", [{ tool: 'catat_funnel', args: { paham_rebate: 'belum' } }]],
      ['I usually trade with Vantage', [{ tool: 'catat_funnel', args: { broker_biasa: 'Vantage' } }]],
      ['Not yet', [{ tool: 'catat_funnel', args: { punya_akun: 'belum' } }]],
      ['Weekly', [{ tool: 'catat_funnel', args: { frekuensi: 'mingguan' } }]],
      ['david.tan@outlook.com', [{ tool: 'cek_member' }, { tool: 'daftar_member', args: { mode: 'preview', email: 'david.tan@outlook.com', name: 'David Tan' } }]],
      ["Yes, that's correct", [yes('daftar_member')]],
    ],
  },
  {
    title: '6. Ultima, prefill ID, sudah punya akun Ultima di IB lain (pindah IB)',
    chat: '6281100000006@c.us',
    turns: [
      ['saya mau mendaftar akun Ultima', []],
      ['udah, biasa di ultima, udah punya akun, harian', [{ tool: 'catat_funnel', args: { paham_rebate: 'sudah', broker_biasa: 'Ultima', punya_akun: 'sudah', frekuensi: 'harian' } }]],
      ['eka.w@gmail.com', [{ tool: 'daftar_member', args: { mode: 'preview', name: 'Eka Wijaya', email: 'eka.w@gmail.com' } }, { tool: 'daftar_member', args: { mode: 'submit' } }]],
      ['ya benar', [yes('daftar_member')]],
    ],
  },
  {
    title: '7. HFM, prefill ID, sudah punya akun HFM lama',
    chat: '6281100000007@c.us',
    turns: [
      ['saya mau mendaftar akun HFM', []],
      ['sudah tau. biasa di HFM, sudah punya akun, jarang trading', [{ tool: 'catat_funnel', args: { paham_rebate: 'sudah', broker_biasa: 'HFM', punya_akun: 'sudah', frekuensi: 'jarang' } }]],
      ['fajar@gmail.com', [{ tool: 'daftar_member', args: { mode: 'preview', name: 'Fajar Nugraha', email: 'fajar@gmail.com' } }]],
      ['ok', [yes('daftar_member')]],
    ],
  },
  {
    title: '8. Nomor sudah member (daftar lewat situs, sudah Connected) lalu SUDAH DEPOSIT',
    chat: '6281100000008@c.us',
    member: { first: 'Gita', email: 'gita@gmail.com', accounts: [{ broker: 'Valetax', status: 'connected', account: '••••8888' }] },
    stage: 'connected',
    turns: [
      ['saya mau mendaftar akun Valetax', [{ tool: 'cek_member' }]],
      ['SUDAH DEPOSIT', []],
      ['belum buka posisi', [{ tool: 'catat_funnel', args: { sudah_posisi: 'belum' } }]],
    ],
  },
  {
    title: '9. Chat @lid (nomor tidak terbaca), prefill Dupoin',
    chat: '123456789012345@lid',
    turns: [
      ['saya mau mendaftar akun Dupoin', []],
      ['sudah paham, biasa dupoin, belum punya akun, baru mulai', [{ tool: 'catat_funnel', args: { paham_rebate: 'sudah', broker_biasa: 'Dupoin', punya_akun: 'belum', frekuensi: 'baru_mulai' } }]],
      ['hana@gmail.com', [{ tool: 'daftar_member', args: { mode: 'preview', name: 'Hana Lestari', email: 'hana@gmail.com' } }]],
    ],
  },
  {
    title: '10. Chat tanpa prefill (ketik sendiri), broker TMGM ditunda lalu pilih Valetax',
    chat: '6281100000010@c.us',
    turns: [
      ['halo kak, mau tanya soal rebate', []],
      ['mau daftar tmgm bisa?', [{ tool: 'catat_funnel', args: { broker_pilihan: 'TMGM' } }]],
      ['kalau gitu valetax aja', [{ tool: 'catat_funnel', args: { broker_pilihan: 'Valetax' } }]],
    ],
  },
];

/* ── Jalankan ────────────────────────────────────────────────────────── */

async function main() {
  const out = process.argv[2] || path.join(__dirname, '..', 'docs', 'SIMULASI-FUNNEL-WA-BULLBABE.md');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL wajib (Postgres lokal yang sudah dimigrasi).');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const { rows } = await pool.query("INSERT INTO companies (name, slug) VALUES ('Bull Babe (simulasi)', $1) RETURNING id", [`bb-sim-${Date.now()}`]);
  const companyId = rows[0].id;
  const wpServer = await startWp();
  const base = `http://127.0.0.1:${wpServer.address().port}/wp-json/bb/v1/agnee`;
  Object.assign(process.env, {
    MEMBER_LOOKUP_URL: `${base}/member`, MEMBER_LOOKUP_SECRET: SECRET_READ, MEMBER_LOOKUP_COMPANY: companyId,
    MEMBER_CONNECT_ENABLED: '1', MEMBER_CONNECT_URL: `${base}/connect`, MEMBER_CONNECT_SECRET: SECRET_WRITE,
    MEMBER_FUNNEL_WA_ENABLED: '1', MEMBER_FOLLOWUP_ENABLED: '1',
  });
  const { buildApp } = require('../src/server');
  const database = fakeDatabase(pool, companyId);
  const app = await buildApp({ logger: false, startupEnabled: false, demoMode: true, database, llmService: scriptedRosa(), llmEnabled: true, openrouterApiKey: 'k', sessionSecret: 'sim-session' });

  const md = [
    '# Simulasi funnel WhatsApp Bull Babe (10 skenario)',
    '',
    `Dibuat ${new Date().toISOString()} oleh \`scripts/sim-bullbabe-funnel.js\`. Jalur server sungguhan (handleInboundMessage → buildReplyContext → alat → WordPress palsu bertanda tangan HMAC → Postgres lokal), model diganti "Rosa berskrip": alat dipanggil sesuai skrip skenario, balasan disusun dari hasil alat dan "Pertanyaan berikutnya" yang dihitung kode. Yang diuji adalah kode funnel, bukan gaya bahasa model. Data member palsu.`,
    '',
    'Teks dalam [kurung siku] = ringkasan hasil alat atau arahan internal yang dibaca Rosa (bukan teks yang akan dikirim apa adanya).',
    '',
    'Temuan simulasi yang sudah diperbaiki di cabang ini:',
    '- Balasan pendek ("iya", "ok", "belum punya", "Not yet") masuk jalur balasan-pendek yang tidak membawa alat, jadi YA untuk daftar_member/ajukan_connect tidak pernah diproses bila riwayat chat kosong. Kini jalur itu dilewati selama funnel aktif.',
    '- ajukan_connect, daftar_member, dan catat_funnel belum masuk daftar alat berefek samping: eskalasi model bisa menjalankan ulang giliran yang sudah memanggilnya. Kini masuk.',
    '- Event chat_started bisa terkirim dua kali bila pesan kedua datang sebelum penanda tersimpan. Kini penanda dipasang sebelum kirim dan dilepas bila WP tidak menerima.',
    '- Sesudah akun dibuat, catatan funnel di prompt masih menanyakan email (disusun sebelum alat jalan). Kini hasil daftar_member membawa langkah berikutnya.',
    '- Jawaban "belum" untuk deposit/posisi membuat pertanyaan yang sama diulang. Kini Rosa memberi arahan tanpa bertanya ulang; pengingat berikutnya lewat tindak lanjut per tahap.',
    '- Pesan edukasi hanya berupa arahan dan penanda "sudah dikirim" tidak pernah ditulis. Kini catat_funnel mengembalikan teks edukasi (ID/EN, simulasi D9 + risiko) di sampaikan_dulu sekali per chat, plus satu kalimat untuk broker yang belum didukung.',
    '- Arahan Hanny 1 Des (satu jalur, 1-2 pilihan per langkah): pertanyaan broker tanpa daftar opsi, tanggapan broker tak didukung langsung kembali ke broker pilihan, edukasi dipendekkan, link daftar hanya satu per pesan, tiap tindak lanjut berakhir dengan satu aksi (link /go/, kirim nomor akun, SUDAH DEPOSIT, SUDAH TRADING, salin link Friends), dan Rosa tidak mengirim pengingat dalam 20 jam sesudah pesan yang dipicu WordPress.',
    '- Broker ditunda (TMGM) lanjut ke tanya-jawab. Kini Rosa diminta memilih broker lain dulu. Chat @lid tidak lagi ditagih email lewat tindak lanjut.',
    '',
    'Bentuk respons WordPress palsu mengikuti bullbabe PR #95 (agnee-funnel.php, agnee-connect.php).',
    '',
    'Belum diuji: model asli (gaya, kepatuhan satu pertanyaan per pesan, edukasi sekali). Saldo OpenRouter sekitar $2,19 per 1 Des dan dipakai bersama; jalankan /v1/coach/simulate setelah saldo diisi dan Hanny setuju.',
    '',
  ];
  let lastConnect = null;
  for (const sc of SCENARIOS) {
    const phone = sc.chat.endsWith('@c.us') ? sc.chat.split('@')[0] : '';
    if (sc.member) wp.members.set(phone, { ...sc.member });
    if (sc.stage) await pool.query('INSERT INTO member_funnel (company_id, chat_id, stage) VALUES ($1, $2, $3)', [companyId, sc.chat, sc.stage]);
    md.push(`## ${sc.title}`, '');
    const callsBefore = wp.calls.length;
    for (const [i, [text, plan]] of sc.turns.entries()) {
      turnPlan.push(...plan.map((c) => (c.args?.proposal_id === '__last_connect__' ? { ...c, args: { ...c.args, proposal_id: lastConnect } } : c)));
      const before = database.outbound.length;
      const traceBefore = trace.length;
      await app.handleInboundMessage(companyId, { from: sc.chat, body: text, type: 'chat', timestamp: Math.floor(Date.now() / 1000), id: { _serialized: `sim-${sc.chat}-${i}` }, async reply() {} }, {});
      const calls = trace.slice(traceBefore);
      const t = { tools: calls[0]?.tools || [], results: calls.flatMap((c) => c.results) };
      const p = t.results.find((r) => r.tool === 'ajukan_connect' && r.out?.proposal_id);
      if (p) lastConnect = p.out.proposal_id;
      md.push(`**Member:** ${text}`, '');
      if (i === 0) md.push(`> alat tersedia: ${t.tools.join(', ') || '(tidak ada)'}`, '');

      for (const r of t.results) md.push(`> alat \`${r.tool}\`${r.args ? ` ${JSON.stringify(r.args)}` : ''} → \`${r.out?.status}\`${r.out?.pertanyaan_berikutnya ? `; berikutnya: "${r.out.pertanyaan_berikutnya}"` : ''}`);
      if (t.results.length) md.push('');
      const reply = database.outbound.slice(before).map((o) => o.body).join(' / ');
      md.push(`**Rosa:** ${reply || '(tidak ada balasan)'}`, '');
    }
    const state = (await pool.query('SELECT lang, broker, prefill, answers, member_status, chat_started_sent_at IS NOT NULL AS chat_started, qualified_sent_at IS NOT NULL AS qualified, deposit_reported_sent_at IS NOT NULL AS deposit FROM member_chat_funnel WHERE company_id = $1 AND chat_id = $2', [companyId, sc.chat])).rows[0];
    md.push('Catatan funnel terakhir (dibaca Rosa):', '', '```', (trace.at(-1)?.section || '').trim(), '```', '');
    md.push(`State tersimpan: \`${JSON.stringify(state)}\``, '');
    const calls = wp.calls.slice(callsBefore);
    md.push(`Panggilan ke WordPress palsu (${calls.length}):`, '', ...calls.map((c) => `- ${JSON.stringify(c)}`), '');
  }

  // Tindak lanjut: tick tiga hari ke depan jam 10.00 WIB.
  const future = new Date(Date.now() + 3 * 86400000);
  future.setUTCHours(3, 0, 0, 0);
  // Runner yang sama dengan produksi, pengirim diganti penangkap (demo tidak punya WhatsApp).
  const memberFollowUp = require('../src/member-follow-up.js');
  const { createStore } = require('../src/member-wa-funnel-store.js');
  const fuSent = [];
  const runner = memberFollowUp.createRunner({
    store: createStore(pool), resolveCompanyId: async () => companyId, optedOut: async () => false, isHumanHandled: async () => false,
    sendMessage: async (cid, chatId, text) => { fuSent.push({ chatId, text }); },
  }, { maxPerTick: 50 });
  const fuResult = await runner.tick(future).catch((e) => ({ error: e.message }));
  md.push('## Tindak lanjut per tahap (tick simulasi +3 hari, 10.00 WIB)', '', `Hasil tick: \`${JSON.stringify(fuResult)}\``, '');
  for (const o of fuSent) md.push(`- ${o.chatId}: ${o.text}`);
  const fuRows = (await pool.query('SELECT chat_id, stage_key, sent_count FROM member_follow_ups WHERE company_id = $1 ORDER BY chat_id', [companyId])).rows;
  md.push('', `Hitungan tersimpan: \`${JSON.stringify(fuRows)}\``, '');

  fs.writeFileSync(out, `${md.join('\n')}\n`);
  await app.close();
  wpServer.close();
  await pool.query('DELETE FROM companies WHERE id = $1', [companyId]);
  await pool.end();
  console.log(`Transkrip: ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
