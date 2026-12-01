'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mcr = require('../src/member-create.js');
const { createMemoryStore } = require('../src/member-wa-funnel-store.js');

/*
 * Alat daftar_member (POST bb/v1/agnee/member-create, kontrak plan bagian 10) dengan server
 * member palsu. Pola keamanan sama dengan ajukan_connect: nomor dari chat, email dibacakan dan
 * disetujui di pesan baru, idempotensi, tanpa password.
 */

const CFG = { createUrl: 'https://bb.test/wp-json/bb/v1/agnee/member-create', secret: 'tulis' };
const CTX = { companyId: 'c1', chatId: '6281234567890@c.us', phone: '6281234567890', lang: 'id', broker: 'valetax' };

function fakeServer(reply = { ok: true, status: 'created', first_name: 'Budi', stage: 'signup', app_url: 'https://app.bullbabecapital.com' }) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    const out = typeof reply === 'function' ? reply(calls) : reply;
    if (out instanceof Error) throw out;
    return { status: out.http || 200, json: async () => out };
  };
  return { calls, fetchImpl };
}

async function setup(server = fakeServer(), extra = {}) {
  const store = createMemoryStore();
  await store.ensure(CTX.companyId, CTX.chatId, { broker: 'valetax' });
  return { store, server, deps: { cfg: CFG, store, fetchImpl: server.fetchImpl, ...extra } };
}

test('preview: tidak memanggil WP, email dibacakan persis, nomor tidak dari argumen', async () => {
  const { deps, server, store } = await setup();
  const r = await mcr.run(deps, { ...CTX, text: 'email saya budi@gmail.com' }, { mode: 'preview', name: 'Budi Santoso', email: ' Budi@Gmail.com ', whatsapp: '6299999' });
  assert.equal(r.status, 'siap_konfirmasi');
  assert.equal(r.email, 'budi@gmail.com');
  assert.match(r.pesan, /BELUM dibuat/);
  assert.equal(server.calls.length, 0);
  assert.equal((await store.get(CTX.companyId, CTX.chatId)).pendingCreate.email, 'budi@gmail.com');
});

test('preview: salah ketik domain ditawarkan koreksinya; nomor bukan email; password ditolak', async () => {
  const { deps } = await setup();
  const typo = await mcr.run(deps, { ...CTX, text: 'budi@hotmail.comm' }, { mode: 'preview', name: 'Budi Santoso', email: 'budi@hotmail.comm' });
  assert.equal(typo.kemungkinan_salah_ketik, 'budi@hotmail.com');
  assert.equal((await mcr.run(deps, { ...CTX, text: '08123' }, { mode: 'preview', name: 'Budi Santoso', email: '0812 3456 789' })).status, 'perlu_diperbaiki');
  assert.equal((await mcr.run(deps, { ...CTX, text: 'budi' }, { mode: 'preview', name: 'Budi Santoso', email: 'budi' })).status, 'perlu_diperbaiki');
  const pw = await mcr.run(deps, { ...CTX, text: 'email budi@gmail.com password: rahasia123' }, { mode: 'preview', name: 'Budi Santoso', email: 'budi@gmail.com' });
  assert.equal(pw.status, 'password');
});

test('@lid tanpa nomor: tidak bisa membuat akun dari chat', async () => {
  const { deps, server } = await setup();
  const r = await mcr.run(deps, { ...CTX, phone: '', text: 'budi@gmail.com' }, { mode: 'preview', name: 'Budi Santoso', email: 'budi@gmail.com' });
  assert.equal(r.status, 'tidak_terbaca');
  assert.equal((await mcr.run(deps, { ...CTX, phone: '', text: 'ya' }, { mode: 'submit' })).status, 'tidak_terbaca');
  assert.equal(server.calls.length, 0);
});

test('submit di giliran yang sama dengan preview ditolak; balasan ragu ditolak; YA di pesan baru lolos', async () => {
  const { deps, server } = await setup();
  await mcr.run(deps, { ...CTX, text: 'budi@gmail.com' }, { mode: 'preview', name: 'Budi Santoso', email: 'budi@gmail.com' });
  assert.equal((await mcr.run(deps, { ...CTX, text: 'budi@gmail.com' }, { mode: 'submit' })).status, 'tunggu_konfirmasi');
  assert.equal((await mcr.run(deps, { ...CTX, text: 'ya tapi ganti dulu' }, { mode: 'submit' })).status, 'belum_setuju');
  assert.equal((await mcr.run(deps, { ...CTX, text: 'emailnya bener ga ya?' }, { mode: 'submit' })).status, 'belum_setuju');
  assert.equal(server.calls.length, 0);
  const ok = await mcr.run(deps, { ...CTX, text: 'Ya betul kak' }, { mode: 'submit' });
  assert.equal(ok.status, 'dibuat');
  assert.equal(server.calls.length, 1);
});

test('submit: body kontrak bagian 10, tanda tangan member-create, nomor dari JID, idempotency stabil', async () => {
  const { deps, server } = await setup(fakeServer(), { now: 1700000000000 });
  await mcr.run(deps, { ...CTX, text: 'budi@gmail.com', name: 'Budi Santoso' }, { mode: 'preview', email: 'budi@gmail.com', name: 'Budi Santoso' });
  await mcr.run(deps, { ...CTX, text: 'yes' }, { mode: 'submit' });
  const c = server.calls[0];
  assert.equal(c.url, CFG.createUrl);
  assert.deepEqual(Object.keys(c.body).sort(), ['broker', 'chat_ref', 'email', 'idempotency_key', 'lang', 'name', 'whatsapp']);
  assert.equal(c.body.whatsapp, '6281234567890');
  assert.equal(c.body.email, 'budi@gmail.com');
  assert.equal(c.body.broker, 'Valetax');
  assert.equal(c.body.lang, 'id');
  assert.match(c.body.idempotency_key, /^bbm-[0-9a-f]{40}$/);
  const expected = 'sha256=' + crypto.createHmac('sha256', 'tulis').update(`1700000000000.POST.member-create.${crypto.createHash('sha256').update(c.opts.body).digest('hex')}`).digest('hex');
  assert.equal(c.opts.headers['x-agnive-signature'], expected);
  assert.equal(c.opts.headers['x-agnive-timestamp'], '1700000000000');
});

test('created: email mentah dibuang, hanya hash + versi tersamar; tidak bisa membuat kedua kali', async () => {
  const { deps, server, store } = await setup();
  await mcr.run(deps, { ...CTX, text: 'budi@gmail.com' }, { mode: 'preview', name: 'Budi Santoso', email: 'budi@gmail.com' });
  const r = await mcr.run(deps, { ...CTX, text: 'ok' }, { mode: 'submit' });
  assert.equal(r.status, 'dibuat');
  assert.match(r.pesan, /atur password/);
  assert.doesNotMatch(JSON.stringify(r), /budi@gmail\.com/);
  const row = await store.get(CTX.companyId, CTX.chatId);
  assert.equal(row.memberStatus, 'created');
  assert.equal(row.pendingCreate, null);
  assert.equal(row.createResult.email, 'bu•••@gmail.com');
  assert.doesNotMatch(JSON.stringify(row), /budi@gmail\.com/);
  assert.equal((await mcr.run(deps, { ...CTX, text: 'lain@x.com' }, { mode: 'preview', name: 'Budi Santoso', email: 'lain@x.com' })).status, 'sudah_member');
  assert.equal(server.calls.length, 1);
});

test('exists: nomor sudah member, tidak ada akun baru; email_taken: tidak ada yang diubah', async () => {
  let s = await setup(fakeServer({ ok: true, status: 'exists', first_name: 'Sari', stage: 'connected' }));
  await mcr.run(s.deps, { ...CTX, text: 'sari@x.com' }, { mode: 'preview', name: 'Budi Santoso', email: 'sari@x.com' });
  const ex = await mcr.run(s.deps, { ...CTX, text: 'iya' }, { mode: 'submit' });
  assert.equal(ex.status, 'sudah_member');
  assert.equal(ex.nama_depan, 'Sari');
  assert.match(ex.pesan, /TIDAK ada akun baru/);
  assert.equal((await s.store.get(CTX.companyId, CTX.chatId)).memberStatus, 'exists');

  // Kontrak WP (bullbabe PR #95): email_taken = galat 409.
  s = await setup(fakeServer({ ok: false, error: 'email_taken', http: 409 }));
  await mcr.run(s.deps, { ...CTX, text: 'orang@x.com' }, { mode: 'preview', name: 'Budi Santoso', email: 'orang@x.com' });
  const taken = await mcr.run(s.deps, { ...CTX, text: 'ya' }, { mode: 'submit' });
  assert.equal(taken.status, 'email_dipakai');
  assert.match(taken.pesan, /tautan masuk/);
  assert.doesNotMatch(taken.pesan, /gagal|ditolak/i);
});

test('WP 5xx/timeout/401: tidak klaim dibuat; kirim ulang memakai idempotency key yang sama', async () => {
  let n = 0;
  const server = fakeServer(() => (++n === 1 ? { ok: false, http: 503 } : { ok: true, status: 'created', replayed: true }));
  const { deps } = await setup(server);
  await mcr.run(deps, { ...CTX, text: 'budi@gmail.com' }, { mode: 'preview', name: 'Budi Santoso', email: 'budi@gmail.com' });
  const down = await mcr.run(deps, { ...CTX, text: 'ya' }, { mode: 'submit' });
  assert.equal(down.status, 'gagal');
  assert.match(down.pesan, /Jangan klaim/);
  const again = await mcr.run(deps, { ...CTX, text: 'ya kak' }, { mode: 'submit' });
  assert.equal(again.status, 'dibuat');
  assert.equal(server.calls[0].body.idempotency_key, server.calls[1].body.idempotency_key);
  const thrown = await setup(fakeServer(new Error('timeout')));
  await mcr.run(thrown.deps, { ...CTX, text: 'a@b.co' }, { mode: 'preview', name: 'Budi Santoso', email: 'a@b.co' });
  assert.equal((await mcr.run(thrown.deps, { ...CTX, text: 'ya' }, { mode: 'submit' })).status, 'gagal');
  const unauth = await setup(fakeServer({ ok: false, error: 'unauthorized', http: 401 }));
  await mcr.run(unauth.deps, { ...CTX, text: 'a@b.co' }, { mode: 'preview', name: 'Budi Santoso', email: 'a@b.co' });
  assert.equal((await mcr.run(unauth.deps, { ...CTX, text: 'ya' }, { mode: 'submit' })).status, 'gagal');
});

test('not_enabled dari WP: arahkan ke form situs, tanpa kata gagal ke member', async () => {
  const { deps } = await setup(fakeServer({ ok: false, error: 'not_enabled', http: 403 }));
  await mcr.run(deps, { ...CTX, text: 'a@b.co' }, { mode: 'preview', name: 'Budi Santoso', email: 'a@b.co' });
  const r = await mcr.run(deps, { ...CTX, text: 'ya' }, { mode: 'submit' });
  assert.equal(r.status, 'tidak_tersedia');
  assert.match(r.pesan, /bullbabecapital\.com/);
});

test('usulan kedaluwarsa 15 menit; batas 3 submit per hari per chat', async () => {
  const t0 = 1700000000000;
  const { deps, store } = await setup(fakeServer({ ok: false, error: 'bad_email', http: 400 }), { now: t0 });
  await mcr.run(deps, { ...CTX, text: 'a@b.co' }, { mode: 'preview', name: 'Budi Santoso', email: 'a@b.co' });
  const late = await mcr.run({ ...deps, now: t0 + mcr.PROPOSAL_TTL_MS + 1 }, { ...CTX, text: 'ya' }, { mode: 'submit' });
  assert.equal(late.status, 'usulan_kedaluwarsa');
  for (let i = 0; i < 3; i += 1) {
    await mcr.run({ ...deps, now: t0 + i * 1000 }, { ...CTX, text: `a${i}@b.co` }, { mode: 'preview', name: 'Budi Santoso', email: `a${i}@b.co` });
    assert.equal((await mcr.run({ ...deps, now: t0 + i * 1000 + 10 }, { ...CTX, text: 'ya' }, { mode: 'submit' })).status, 'perlu_diperbaiki');
  }
  await mcr.run({ ...deps, now: t0 + 5000 }, { ...CTX, text: 'z@b.co' }, { mode: 'preview', name: 'Budi Santoso', email: 'z@b.co' });
  assert.equal((await mcr.run({ ...deps, now: t0 + 5010 }, { ...CTX, text: 'ya' }, { mode: 'submit' })).status, 'batas');
  assert.equal((await store.get(CTX.companyId, CTX.chatId)).createSubmits.length, 3);
});

test('nama wajib (sesuai KTP, huruf saja) sebelum preview; need_name dari WP minta nama; broker_url diteruskan', async () => {
  const { deps, server } = await setup(fakeServer({ ok: true, status: 'created', first_name: 'Budi', stage: 'no_account', app_url: 'https://app.bullbabecapital.com', broker_url: 'https://bullbabecapital.com/go/valetax/' }));
  const noName = await mcr.run(deps, { ...CTX, text: 'budi@gmail.com' }, { mode: 'preview', email: 'budi@gmail.com' });
  assert.equal(noName.status, 'perlu_diperbaiki');
  assert.equal(noName.field, 'name');
  assert.equal((await mcr.run(deps, { ...CTX, text: 'x' }, { mode: 'preview', email: 'budi@gmail.com', name: 'B0di_123' })).field, 'name');
  const pv = await mcr.run(deps, { ...CTX, text: 'Budi Santoso, budi@gmail.com' }, { mode: 'preview', email: 'budi@gmail.com', name: 'Budi Santoso' });
  assert.equal(pv.nama, 'Budi Santoso');
  const ok = await mcr.run(deps, { ...CTX, text: 'ya' }, { mode: 'submit' });
  assert.equal(ok.link_daftar_broker, 'https://bullbabecapital.com/go/valetax/');
  assert.equal(server.calls[0].body.name, 'Budi Santoso');
  const s2 = await setup(fakeServer({ ok: false, error: 'need_name', http: 400 }));
  await mcr.run(s2.deps, { ...CTX, text: 'a' }, { mode: 'preview', email: 'a@b.co', name: 'Ab' });
  assert.match((await mcr.run(s2.deps, { ...CTX, text: 'ya' }, { mode: 'submit' })).pesan, /nama lengkap sesuai KTP/);
});
