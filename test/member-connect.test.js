'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mc = require('../src/member-connect.js');
const { createMemoryStore } = require('../src/member-connect-store.js');

/*
 * Bull Babe tahap 3 (alat ajukan_connect): semua dengan server member palsu. Tidak ada
 * panggilan ke sistem member sungguhan.
 */

const CFG = { enabled: true, url: 'https://member.test/wp-json/bb/v1/agnee/connect', secret: 's3cret', company: 'bull-babe' };
const CTX = { companyId: 'c1', chatId: '6281234567890@c.us', phone: '6281234567890' };

/** Server member palsu: mencatat setiap panggilan dan menjawab sesuai skrip. */
function fakeServer(script = {}) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url, headers: opts.headers, body, raw: opts.body });
    const h = script[body.mode];
    const out = typeof h === 'function' ? h(body, calls) : h;
    if (out instanceof Error) throw out;
    const o = out || {};
    return { status: o.http || 200, json: async () => o.body ?? {} };
  };
  return { calls, fetchImpl };
}
const previewOk = { body: { ok: true, status: 'preview', proposal_token: 'tok1', needs_email_confirm: false, summary: { broker: 'Exness', identity: 'ab•••@x.com', number: '••••5678' } } };
const submitOk = { body: { ok: true, status: 'submitted', needs_email_confirm: false, account_ref: 'r1' } };

function deps(server, store = createMemoryStore(), extra = {}) {
  return { cfg: CFG, store, fetchImpl: server.fetchImpl, ...extra };
}
const DATA = { mode: 'preview', broker: 'Exness', identity: 'ab@x.com', trading_number: '12345678' };

test('konfigurasi: perlu flag, URL https, secret, dan company yang cocok', () => {
  assert.equal(mc.enabledFor(CFG, { companyId: 'x', slug: 'bull-babe' }), true);
  assert.equal(mc.enabledFor(CFG, { companyId: 'x', slug: 'lain' }), false);
  assert.equal(mc.enabledFor({ ...CFG, enabled: false }, { slug: 'bull-babe' }), false);
  assert.equal(mc.enabledFor({ ...CFG, url: 'http://member.test/x' }, { slug: 'bull-babe' }), false);
  assert.equal(mc.enabledFor({ ...CFG, secret: '' }, { slug: 'bull-babe' }), false);
  const env = mc.readConfig({ MEMBER_CONNECT_ENABLED: '1', MEMBER_CONNECT_URL: 'https://a/b', MEMBER_CONNECT_SECRET: 'z', MEMBER_LOOKUP_COMPANY: 'bb' });
  assert.deepEqual(env, { enabled: true, url: 'https://a/b', secret: 'z', company: 'bb' });
});

test('tanda tangan: HMAC atas ts.POST.connect.sha256(body) dan ikut di header', async () => {
  const srv = fakeServer({ preview: previewOk });
  await mc.run(deps(srv, undefined, { now: 1700000000000 }), { ...CTX, text: 'data saya' }, DATA);
  const c = srv.calls[0];
  const expected = 'sha256=' + crypto.createHmac('sha256', 's3cret').update(`1700000000000.POST.connect.${crypto.createHash('sha256').update(c.raw).digest('hex')}`).digest('hex');
  assert.equal(c.headers['x-agnive-signature'], expected);
  assert.equal(c.headers['x-agnive-timestamp'], '1700000000000');
  // nilai dari PHP (hash_hmac di BB_Agnee_Connect::handle): kedua sisi harus sama persis
  assert.equal(mc.sign('tulis-rahasia', '1700000000000', '{"mode":"preview"}'), 'sha256=95becb16551516f897cf0d866a16f804ae2ebd153d945a887179cb531dfa22cc');
});

test('preview: nomor WA dari chat (bukan argumen), tidak ada tulis, ringkasan tersamar', async () => {
  const srv = fakeServer({ preview: previewOk });
  const r = await mc.run(deps(srv), { ...CTX, text: 'email ab@x.com akun 12345678' }, { ...DATA, whatsapp: '620000' });
  assert.equal(r.status, 'siap_konfirmasi');
  assert.ok(r.proposal_id);
  assert.equal(srv.calls.length, 1);
  assert.equal(srv.calls[0].body.mode, 'preview');
  assert.equal(srv.calls[0].body.whatsapp, '6281234567890');
  assert.equal(r.ringkasan.email, 'ab•••@x.com');
  assert.equal(r.ringkasan.nomor_akun, '••••5678');
  assert.doesNotMatch(JSON.stringify(r), /ab@x\.com|12345678/);
});

test('submit tanpa pesan baru (giliran yang sama dengan preview) ditolak, server tak dipanggil', async () => {
  const srv = fakeServer({ preview: previewOk, submit: submitOk });
  const store = createMemoryStore();
  const text = 'email ab@x.com akun 12345678';
  const p = await mc.run(deps(srv, store), { ...CTX, text }, DATA);
  const r = await mc.run(deps(srv, store), { ...CTX, text }, { mode: 'submit', proposal_id: p.proposal_id });
  assert.equal(r.status, 'tunggu_konfirmasi');
  assert.equal(srv.calls.filter((c) => c.body.mode === 'submit').length, 0);
});

test('submit hanya setelah persetujuan jelas; kalimat lain, tanya, koreksi = belum setuju', async () => {
  const srv = fakeServer({ preview: previewOk, submit: submitOk });
  const store = createMemoryStore();
  const p = await mc.run(deps(srv, store), { ...CTX, text: 'data saya' }, DATA);
  for (const t of ['hmm', 'bukan, salah', 'ya tapi emailnya ganti', 'benar kah?', 'apa itu rebate', '']) {
    const r = await mc.run(deps(srv, store), { ...CTX, text: t }, { mode: 'submit', proposal_id: p.proposal_id });
    assert.notEqual(r.status, 'diajukan', t);
    assert.ok(['belum_setuju', 'tunggu_konfirmasi'].includes(r.status), `${t} -> ${r.status}`);
  }
  assert.equal(srv.calls.filter((c) => c.body.mode === 'submit').length, 0);
  const ok = await mc.run(deps(srv, store), { ...CTX, text: 'Ya, benar kak' }, { mode: 'submit', proposal_id: p.proposal_id });
  assert.equal(ok.status, 'diajukan');
  const sub = srv.calls.find((c) => c.body.mode === 'submit');
  assert.equal(sub.body.proposal_token, 'tok1');
  assert.match(sub.body.idempotency_key, /^bbc-[0-9a-f]{40}$/);
  assert.equal(sub.body.identity, 'ab@x.com');
  assert.equal(store.rows[0].status, 'submitted');
  assert.equal(store.rows[0].payload, null, 'data mentah dihapus setelah submit');
});

test('isApproval: pendek dan jelas saja', () => {
  for (const t of ['ya', 'Ya.', 'iya kak', 'betul', 'ok', 'oke siap', 'Sudah benar', 'yes', 'lanjut']) assert.equal(mc.isApproval(t), true, t);
  for (const t of ['ya?', 'tidak', 'ya tapi', 'jangan dulu', 'nanti ya', 'belum', 'ya, tolong ubah emailnya jadi lain', 'x'.repeat(60)]) assert.equal(mc.isApproval(t), false, t);
});

test('model tidak bisa memalsukan persetujuan lewat argumen', async () => {
  const srv = fakeServer({ preview: previewOk, submit: submitOk });
  const store = createMemoryStore();
  const p = await mc.run(deps(srv, store), { ...CTX, text: 'data saya' }, DATA);
  const r = await mc.run(deps(srv, store), { ...CTX, text: 'hmm bentar' }, { mode: 'submit', proposal_id: p.proposal_id, confirmed: true, text: 'ya' });
  assert.equal(r.status, 'belum_setuju');
  assert.equal(srv.calls.filter((c) => c.body.mode === 'submit').length, 0);
});

test('usulan: milik chat lain tidak bisa dipakai, kedaluwarsa 15 menit, diganti usulan baru', async () => {
  const srv = fakeServer({ preview: previewOk, submit: submitOk });
  const store = createMemoryStore();
  const t0 = Date.now();
  const p = await mc.run(deps(srv, store, { now: t0 }), { ...CTX, text: 'data' }, DATA);
  const other = await mc.run(deps(srv, store), { ...CTX, chatId: '6289999@c.us', phone: '6289999', text: 'ya' }, { mode: 'submit', proposal_id: p.proposal_id });
  assert.equal(other.status, 'usulan_tidak_ada');
  const late = await mc.run(deps(srv, store, { now: t0 + mc.PROPOSAL_TTL_MS + 1000 }), { ...CTX, text: 'ya' }, { mode: 'submit', proposal_id: p.proposal_id });
  assert.equal(late.status, 'usulan_kedaluwarsa');
  assert.equal(store.rows[0].status, 'expired');
  const p2 = await mc.run(deps(srv, store), { ...CTX, text: 'data baru' }, DATA);
  const p3 = await mc.run(deps(srv, store), { ...CTX, text: 'data lagi' }, DATA);
  assert.equal((await store.getProposal(CTX.companyId, CTX.chatId, p2.proposal_id)).status, 'superseded');
  const gone = await mc.run(deps(srv, store), { ...CTX, text: 'ya' }, { mode: 'submit', proposal_id: p2.proposal_id });
  assert.equal(gone.status, 'usulan_tidak_ada');
  assert.ok(p3.proposal_id);
});

test('password dan OTP: ditolak di preview dan submit, tanpa panggilan ke server', async () => {
  const srv = fakeServer({ preview: previewOk, submit: submitOk });
  const store = createMemoryStore();
  const a = await mc.run(deps(srv, store), { ...CTX, text: 'email ab@x.com password: Abc12345' }, { ...DATA, identity: 'ab@x.com' });
  assert.equal(a.status, 'password');
  const b = await mc.run(deps(srv, store), { ...CTX, text: 'pw saya rahasia' }, DATA);
  assert.equal(b.status, 'password');
  const p = await mc.run(deps(srv, store), { ...CTX, text: 'data saya' }, DATA);
  const c = await mc.run(deps(srv, store), { ...CTX, text: 'ya, passwordnya Abc123' }, { mode: 'submit', proposal_id: p.proposal_id });
  assert.equal(c.status, 'password');
  assert.equal(srv.calls.filter((x) => x.body.mode === 'submit').length, 0);
  assert.equal(mc.looksLikeSecret('OTP 123456'), true);
  assert.equal(mc.looksLikeSecret('email saya a@x.com akun 12345678'), false);
});

test('validasi lokal: nomor di kolom email, email di kolom nomor, kosong', async () => {
  const srv = fakeServer({ preview: previewOk });
  const run = (args) => mc.run(deps(srv), { ...CTX, text: 'x' }, { mode: 'preview', ...args });
  assert.equal((await run({ broker: 'Exness', identity: '12345678' })).status, 'perlu_diperbaiki');
  assert.match((await run({ broker: 'Exness', identity: '12345678' })).pesan, /nomor akun/i);
  assert.match((await run({ broker: 'Exness', identity: 'ab@x.com', trading_number: 'ab@x.com' })).pesan, /email/i);
  assert.equal((await run({ broker: 'Exness', identity: 'ab@x.com', trading_number: '12' })).field, 'trading_number');
  assert.equal((await run({ broker: '', identity: 'ab@x.com' })).field, 'broker');
  assert.equal(srv.calls.length, 0, 'tak ada panggilan selama isian salah');
});

test('chat tanpa nomor (@lid): tidak ada pengajuan', async () => {
  const srv = fakeServer({ preview: previewOk });
  const r = await mc.run(deps(srv), { companyId: 'c1', chatId: '1@lid', phone: '', text: 'x' }, DATA);
  assert.equal(r.status, 'tidak_terbaca');
  assert.equal(srv.calls.length, 0);
});

test('kesalahan server member diterjemahkan ke arahan aman, tanpa kata terlarang', async () => {
  const codes = ['member_not_found', 'member_ambiguous', 'duplicate_other', 'need_number', 'bad_number', 'limit', 'add_wait', 'not_enabled', 'aneh'];
  for (const code of codes) {
    const srv = fakeServer({ preview: { http: 400, body: { ok: false, error: code } } });
    const r = await mc.run(deps(srv), { ...CTX, text: 'x' }, DATA);
    assert.ok(r.status && r.pesan, code);
    assert.doesNotMatch(r.pesan, /rejected|ditolak/i, code);
  }
  const srv = fakeServer({ preview: { http: 400, body: { ok: false, error: 'duplicate_other' } } });
  const r = await mc.run(deps(srv), { ...CTX, text: 'x' }, DATA);
  assert.equal(r.status, 'perlu_tim');
  assert.doesNotMatch(JSON.stringify(r), /pemilik\s+\w+@/);
});

test('server member mati/5xx/401: tidak mengklaim sukses, usulan tetap bisa diulang dengan key sama', async () => {
  let fail = true;
  const srv = fakeServer({ preview: previewOk, submit: () => (fail ? { http: 503, body: {} } : submitOk) });
  const store = createMemoryStore();
  const p = await mc.run(deps(srv, store), { ...CTX, text: 'data' }, DATA);
  const a = await mc.run(deps(srv, store), { ...CTX, text: 'ya' }, { mode: 'submit', proposal_id: p.proposal_id });
  assert.equal(a.status, 'gagal');
  assert.equal(store.rows[0].status, 'previewed');
  fail = false;
  const b = await mc.run(deps(srv, store), { ...CTX, text: 'ya' }, { mode: 'submit', proposal_id: p.proposal_id });
  assert.equal(b.status, 'diajukan');
  const keys = srv.calls.filter((c) => c.body.mode === 'submit').map((c) => c.body.idempotency_key);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1], 'idempotency key stabil antar percobaan');
  const down = fakeServer({ preview: new Error('ECONNRESET') });
  assert.equal((await mc.run(deps(down), { ...CTX, text: 'x' }, DATA)).status, 'gagal');
  const bad = fakeServer({ preview: { http: 401, body: { ok: false, error: 'unauthorized' } } });
  assert.equal((await mc.run(deps(bad), { ...CTX, text: 'x' }, DATA)).status, 'gagal');
});

test('percobaan submit dibatasi 3 kali', async () => {
  const srv = fakeServer({ preview: previewOk, submit: { http: 502, body: {} } });
  const store = createMemoryStore();
  const p = await mc.run(deps(srv, store), { ...CTX, text: 'data' }, DATA);
  for (let i = 0; i < 5; i += 1) await mc.run(deps(srv, store), { ...CTX, text: 'ya' }, { mode: 'submit', proposal_id: p.proposal_id });
  assert.equal(srv.calls.filter((c) => c.body.mode === 'submit').length, mc.MAX_ATTEMPTS);
  assert.equal(store.rows[0].status, 'failed');
});

test('batas: 10 preview per jam, 3 submit per hari, jeda 10 menit antar submit', async () => {
  const srv = fakeServer({ preview: previewOk, submit: submitOk });
  const store = createMemoryStore();
  for (let i = 0; i < mc.PREVIEW_PER_HOUR; i += 1) assert.equal((await mc.run(deps(srv, store), { ...CTX, text: `d${i}` }, DATA)).status, 'siap_konfirmasi');
  assert.equal((await mc.run(deps(srv, store), { ...CTX, text: 'd11' }, DATA)).status, 'batas');

  const srv2 = fakeServer({ preview: previewOk, submit: submitOk });
  const store2 = createMemoryStore();
  const first = await mc.run(deps(srv2, store2), { ...CTX, text: 'd' }, DATA);
  assert.equal((await mc.run(deps(srv2, store2), { ...CTX, text: 'ya' }, { mode: 'submit', proposal_id: first.proposal_id })).status, 'diajukan');
  const second = await mc.run(deps(srv2, store2), { ...CTX, text: 'e' }, DATA);
  assert.equal((await mc.run(deps(srv2, store2), { ...CTX, text: 'ya' }, { mode: 'submit', proposal_id: second.proposal_id })).status, 'batas', 'jeda 10 menit');
  assert.equal(srv2.calls.filter((c) => c.body.mode === 'submit').length, 1);
});

test('hasil submit: perlu email konfirmasi, sudah tercatat, ditolak server (duplikat)', async () => {
  const mk = async (submitBody, http = 200) => {
    const srv = fakeServer({ preview: previewOk, submit: { http, body: submitBody } });
    const store = createMemoryStore();
    const p = await mc.run(deps(srv, store), { ...CTX, text: 'd' }, DATA);
    return mc.run(deps(srv, store), { ...CTX, text: 'ya' }, { mode: 'submit', proposal_id: p.proposal_id });
  };
  const e = await mk({ ok: true, status: 'submitted', needs_email_confirm: true });
  assert.equal(e.status, 'diajukan_perlu_email');
  assert.match(e.pesan, /konfirmasi/);
  assert.equal((await mk({ ok: true, status: 'already_submitted', replayed: true })).status, 'sudah_tercatat');
  assert.equal((await mk({ ok: false, error: 'duplicate_other' }, 409)).status, 'perlu_tim');
});

test('preview untuk akun yang sudah tercatat: tidak membuat usulan', async () => {
  const srv = fakeServer({ preview: { body: { ok: true, status: 'already_submitted' } } });
  const store = createMemoryStore();
  const r = await mc.run(deps(srv, store), { ...CTX, text: 'x' }, DATA);
  assert.equal(r.status, 'sudah_tercatat');
  assert.equal(store.rows.length, 0);
});

test('alat: skema tanpa argumen nomor WA, panduan melarang klaim Connected dan password', () => {
  const t = mc.toolSpec({ run: () => ({}) });
  assert.equal(t.name, 'ajukan_connect');
  assert.deepEqual(Object.keys(t.parameters.properties).sort(), ['broker', 'identity', 'mode', 'proposal_id', 'trading_number']);
  assert.match(mc.GUIDE, /JANGAN bilang sudah Connected/);
  assert.match(mc.GUIDE, /password/i);
  assert.match(mc.GUIDE, /pesan BERIKUTNYA/);
});
