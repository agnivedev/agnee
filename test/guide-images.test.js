'use strict';

/**
 * Gambar panduan (migrasi 125): koleksi screenshot per company yang boleh dikirim AI.
 * Dicek: pemeriksaan unggahan, antrean per giliran, alat kirim_gambar, rute supervisor,
 * simulator menampilkan gambar yang akan dikirim, dan chat sungguhan mengirim gambar
 * SETELAH teks balasan.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const gi = require('../src/guide-images');
const { harness, agent, CHAT } = require('./support/behavior-harness');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);
const IMG_ID = '44444444-4444-4444-8444-444444444444';
const IMAGE = { id: IMG_ID, title: 'Letak nomor akun HFM', whenToUse: 'customer tidak tahu di mana nomor akun trading', caption: 'Nomor akun ada di menu Akun', mimeType: 'image/png', isActive: true };

test('validateUpload: jenis dibaca dari isi berkas, bukan dari klaim', () => {
  const ok = gi.validateUpload({ mimeType: 'image/png', dataBase64: PNG.toString('base64') });
  assert.equal(ok.ok, true);
  assert.equal(ok.mimeType, 'image/png');
  assert.equal(gi.validateUpload({ mimeType: 'image/jpg', dataBase64: JPG.toString('base64') }).ok, true);
  assert.match(gi.validateUpload({ mimeType: 'image/jpeg', dataBase64: PNG.toString('base64') }).error, /tidak sesuai/);
  assert.match(gi.validateUpload({ mimeType: 'image/png', dataBase64: Buffer.from('<svg onload=x>').toString('base64') }).error, /PNG, JPG, atau WebP/);
  assert.match(gi.validateUpload({ mimeType: 'image/png', dataBase64: '' }).error, /kosong/);
  const big = Buffer.concat([PNG, Buffer.alloc(gi.MAX_BYTES)]);
  assert.match(gi.validateUpload({ mimeType: 'image/png', dataBase64: big.toString('base64') }).error, /3 MB/);
});

test('outbox: maksimal 2 per balasan, tanpa dobel, tidak kirim ulang dalam 6 jam', () => {
  let now = 1000;
  const box = gi.createOutbox({ now: () => now });
  assert.equal(box.add('k', { id: 'a' }), true);
  assert.equal(box.add('k', { id: 'a' }), false);
  assert.equal(box.add('k', { id: 'b' }), true);
  assert.equal(box.add('k', { id: 'c' }), false);
  assert.deepEqual(box.take('k').map((x) => x.id), ['a', 'b']);
  assert.deepEqual(box.take('k'), []);
  box.markSent('k', 'a');
  assert.equal(box.recentlySent('k', 'a'), true);
  now += gi.RESEND_AFTER_MS + 1;
  assert.equal(box.recentlySent('k', 'a'), false);
});

test('toolSpec: akan_dikirim, sudah_dikirim, batas, tidak_ada', async () => {
  const chosen = [];
  const spec = gi.toolSpec({
    images: [IMAGE, { ...IMAGE, id: 'b' }, { ...IMAGE, id: 'c' }],
    choose: (img) => (chosen.length < 2 ? (chosen.push(img), true) : false),
    recentlySent: (id) => id === 'c',
  });
  assert.equal(spec.name, 'kirim_gambar');
  assert.deepEqual(spec.parameters.properties.id.enum, [IMG_ID, 'b', 'c']);
  assert.equal((await spec.run({ id: 'zzz' })).status, 'tidak_ada');
  assert.equal((await spec.run({ id: 'c' })).status, 'sudah_dikirim');
  assert.equal((await spec.run({ id: IMG_ID })).status, 'akan_dikirim');
  assert.equal((await spec.run({ id: 'b' })).status, 'akan_dikirim');
  assert.equal((await spec.run({ id: IMG_ID })).status, 'batas');
  assert.equal(gi.section([]), '');
  assert.match(gi.section([IMAGE]), /GAMBAR PANDUAN[\s\S]*Letak nomor akun HFM[\s\S]*Dipakai saat: customer tidak tahu/);
  assert.equal(gi.outboundBody(IMAGE), '[Gambar panduan: Letak nomor akun HFM]\nNomor akun ada di menu Akun');
});

/** DB tiruan untuk gambar panduan. */
function guideDb(store = [IMAGE]) {
  return {
    async listGuideImages(_companyId, { activeOnly } = {}) { return store.filter((x) => !activeOnly || x.isActive); },
    async countGuideImages() { return store.length; },
    async getGuideImage(_c, id, { withData } = {}) { const x = store.find((i) => i.id === id); return x ? { ...x, ...(withData ? { data: PNG } : {}) } : null; },
    async createGuideImage(_c, input) { const row = { id: '55555555-5555-4555-8555-555555555555', ...input, data: undefined }; store.push(row); return row; },
    async updateGuideImage(_c, id, patch) { const x = store.find((i) => i.id === id); if (!x) return null; Object.assign(x, patch); return x; },
    async deleteGuideImage(_c, id) { const i = store.findIndex((x) => x.id === id); if (i < 0) return false; store.splice(i, 1); return true; },
    async getUncertaintyGuard() { return 'off'; },
  };
}

test('rute: supervisor mengunggah, agent ditolak, isi palsu ditolak, file disajikan dengan jenis aslinya', async (t) => {
  const store = [];
  const h = await harness(t, { extra: guideDb(store) });
  const body = { title: 'Menu akun', whenToUse: 'cari nomor akun', mimeType: 'image/png', data: PNG.toString('base64') };
  const created = await h.server.inject({ method: 'POST', url: '/v1/guide-images', headers: { cookie: h.login }, payload: body });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(store.length, 1);
  assert.ok(Buffer.isBuffer(store[0].data) || store[0].data === undefined);
  const fake = await h.server.inject({ method: 'POST', url: '/v1/guide-images', headers: { cookie: h.login }, payload: { ...body, data: Buffer.from('bukan gambar').toString('base64') } });
  assert.equal(fake.statusCode, 422);
  const agentCookie = await h.loginAs(agent);
  const denied = await h.server.inject({ method: 'POST', url: '/v1/guide-images', headers: { cookie: agentCookie }, payload: body });
  assert.equal(denied.statusCode, 403);
  const list = await h.server.inject({ method: 'GET', url: '/v1/guide-images', headers: { cookie: agentCookie } });
  assert.equal(list.json().images.length, 1, 'anggota tim boleh melihat');
  store[0].mimeType = 'image/png';
  const file = await h.server.inject({ method: 'GET', url: `/v1/guide-images/${store[0].id}/file`, headers: { cookie: h.login } });
  assert.equal(file.statusCode, 200);
  assert.equal(file.headers['content-type'], 'image/png');
  assert.equal(file.headers['x-content-type-options'], 'nosniff');
  const off = await h.server.inject({ method: 'PATCH', url: `/v1/guide-images/${store[0].id}`, headers: { cookie: h.login }, payload: { isActive: false } });
  assert.equal(off.statusCode, 200);
  assert.equal(store[0].isActive, false);
  const del = await h.server.inject({ method: 'DELETE', url: `/v1/guide-images/${store[0].id}`, headers: { cookie: h.login } });
  assert.equal(del.statusCode, 200);
  assert.equal(store.length, 0);
});

/** Model tiruan: memanggil kirim_gambar bila ditawarkan, lalu menulis teks balasan. */
function modelSendsImage(seen) {
  return async (_msg, opts) => {
    const tool = (opts.tools || []).find((x) => x.name === 'kirim_gambar');
    if (tool && !seen.out) seen.out = await tool.run({ id: IMG_ID });
    seen.prompt = opts.systemPrompt || opts.system || '';
    return 'Nomor akun ada di menu Akun, Kak. Aku kirim gambarnya ya.';
  };
}

test('simulate: gambar yang dipilih AI tampil di hasil simulasi, tidak benar-benar dikirim', async (t) => {
  const seen = {};
  const h = await harness(t, { script: modelSendsImage(seen), extra: guideDb(), captureSend: true });
  const res = await h.simulate('Nomor akun trading liat nya dimana');
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(seen.out?.status, 'akan_dikirim');
  assert.deepEqual(res.json().guideImages, [{ id: IMG_ID, title: 'Letak nomor akun HFM' }]);
  assert.equal(h.state.sent.length, 0, 'simulator tidak mengirim ke WhatsApp');
});

test('simulate: tanpa gambar aktif, alat kirim_gambar tidak ditawarkan', async (t) => {
  const seen = {};
  const h = await harness(t, { script: modelSendsImage(seen), extra: guideDb([{ ...IMAGE, isActive: false }]) });
  const res = await h.simulate('Nomor akun trading liat nya dimana');
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(seen.out, undefined);
  assert.deepEqual(res.json().guideImages, []);
});

test('chat sungguhan: gambar terkirim sebagai lampiran setelah teks, dicatat di riwayat', async (t) => {
  const seen = {};
  const h = await harness(t, { script: modelSendsImage(seen), extra: guideDb(), captureSend: true });
  const text = await h.chat('Nomor akun trading liat nya dimana');
  assert.equal(seen.out?.status, 'akan_dikirim');
  const all = [text, ...h.state.sent.map((s) => s.text)].join('\n');
  assert.match(all, /menu Akun/);
  const media = h.state.sent.filter((s) => s.attachment);
  assert.equal(media.length, 1, JSON.stringify(h.state.sent.map((s) => ({ ...s, attachment: Boolean(s.attachment) }))));
  assert.equal(media[0].chatId, CHAT);
  assert.equal(media[0].attachment.mimetype, 'image/png');
  assert.equal(media[0].attachment.data, PNG.toString('base64'));
  assert.equal(media[0].text, 'Nomor akun ada di menu Akun');
  assert.ok(h.state.outbound.some((o) => o.body === '[Gambar panduan: Letak nomor akun HFM]\nNomor akun ada di menu Akun'));

  // Giliran berikutnya: gambar yang sama tidak dikirim ulang.
  const seen2 = {};
  h.state.sent.length = 0;
  seen.out = undefined;
  Object.assign(seen, seen2);
  await h.chat('Masih belum ketemu kak');
  assert.equal(seen.out?.status, 'sudah_dikirim');
  assert.equal(h.state.sent.filter((s) => s.attachment).length, 0);
});
