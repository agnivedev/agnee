'use strict';

/*
 * Gambar panduan pindah IB untuk Rosa (11 Des 2026): validasi URL, unduhan dengan batas ketat (fetch palsu),
 * rencana kirim sekali per broker per chat, dan field guide_image_url dari WP. Tanpa jaringan, tanpa model.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const gimg = require('../src/member-guide-image.js');
const f = require('../src/member-wa-funnel.js');
const mf = require('../src/member-funnel.js');

const URL_OK = 'https://bullbabecapital.com/wp-content/uploads/ib/vantage.jpg';
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);

const resp = (body, { status = 200, type = 'image/jpeg', headers = {} } = {}) => new Response(body, { status, headers: { 'content-type': type, ...headers } });
const redirect = (to, status = 302) => new Response(null, { status, headers: { location: to } });

test('safeImageUrl: hanya https://bullbabecapital.com polos', () => {
  assert.equal(gimg.safeImageUrl(URL_OK), URL_OK);
  for (const bad of [
    'http://bullbabecapital.com/a.jpg', 'https://evil.com/a.jpg', 'https://bullbabecapital.com.evil.com/a.jpg',
    'https://www.bullbabecapital.com/a.jpg', 'https://user:pw@bullbabecapital.com/a.jpg', 'https://bullbabecapital.com:8443/a.jpg',
    'https://evil.com/?https://bullbabecapital.com/a.jpg', '//bullbabecapital.com/a.jpg', 'javascript:alert(1)', '', null, undefined, 42, 'https://bullbabecapital.com/' + 'a'.repeat(600),
  ]) assert.equal(gimg.safeImageUrl(bad), null, String(bad));
});

test('download: jpg sah diubah ke base64 + mimetype', async () => {
  let seen;
  const out = await gimg.downloadGuideImage(URL_OK, { fetchImpl: async (u, o) => { seen = { u, o }; return resp(JPG); } });
  assert.equal(out.mimetype, 'image/jpeg');
  assert.equal(out.data, JPG.toString('base64'));
  assert.equal(seen.o.redirect, 'manual');
  const png = await gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => resp(PNG, { type: 'image/png' }) });
  assert.equal(png.mimetype, 'image/png');
});

test('download: URL di luar host ditolak sebelum fetch', async () => {
  let called = false;
  await assert.rejects(gimg.downloadGuideImage('https://evil.com/a.jpg', { fetchImpl: async () => { called = true; return resp(JPG); } }), /url_tidak_diizinkan/);
  assert.equal(called, false);
});

test('download: redirect ke host lain ditolak, redirect di host sama diikuti (maks 2)', async () => {
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => redirect('https://evil.com/x.jpg') }), /redirect_tidak_diizinkan/);
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => redirect('http://bullbabecapital.com/x.jpg') }), /redirect_tidak_diizinkan/);
  const calls = [];
  const ok = await gimg.downloadGuideImage(URL_OK, {
    fetchImpl: async (u) => { calls.push(u); return calls.length === 1 ? redirect('/wp-content/uploads/baru.jpg', 301) : resp(JPG); },
  });
  assert.equal(calls[1], 'https://bullbabecapital.com/wp-content/uploads/baru.jpg');
  assert.equal(ok.mimetype, 'image/jpeg');
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => redirect('/loop.jpg') }), /terlalu_banyak_redirect/);
});

test('download: lebih dari 1 MB, jenis salah, isi bukan gambar, status bukan 200 ditolak', async () => {
  const big = Buffer.concat([JPG, Buffer.alloc(gimg.MAX_BYTES)]);
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => resp(big) }), /too_large/);
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => resp(JPG, { headers: { 'content-length': String(big.length) } }) }), /too_large/);
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => resp('<svg onload=x>', { type: 'image/svg+xml' }) }), /jenis_tidak_diizinkan/);
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => resp('GIF89a', { type: 'image/gif' }) }), /jenis_tidak_diizinkan/);
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => resp('<html>bukan gambar</html>', { type: 'image/jpeg' }) }), /isi_bukan_gambar/);
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => resp(JPG, { type: 'image/png' }) }), /isi_bukan_gambar/);
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: async () => resp('nf', { status: 404 }) }), /http_404/);
});

test('download: timeout membatalkan permintaan', async () => {
  const hang = (u, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  await assert.rejects(gimg.downloadGuideImage(URL_OK, { fetchImpl: hang, timeoutMs: 20 }), /aborted/);
});

test('caption: bahasa mengikuti chat', () => {
  assert.match(gimg.captionText({ lang: 'id', broker: 'Vantage' }), /contoh halaman pindah IB di portal Vantage/);
  assert.match(gimg.captionText({ lang: 'en', broker: 'Vantage' }), /example of the IB transfer page in the Vantage portal/);
});

test('wpStageInfo: guide_image_url hanya untuk broker_move/broker_check dan hanya host situs', () => {
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_image_url: URL_OK }).guide_image_url, URL_OK);
  assert.equal(f.wpStageInfo({ stage: 'broker_check', broker: 'Vantage', guide_image_url: URL_OK }).guide_image_url, URL_OK);
  assert.equal(f.wpStageInfo({ stage: 'broker_signup', broker: 'Vantage', guide_image_url: URL_OK }).guide_image_url, undefined);
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_image_url: 'https://evil.com/a.jpg' }).guide_image_url, undefined);
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_image_url: '' }).guide_image_url, undefined);
});

test('cek_member: URL gambar tidak tampil di hasil alat (tak enumerable), tetap terbaca kode', () => {
  const shaped = mf.shapeResult({ ok: true, found: true, member: { stage: 'broker_move', broker_url: 'https://bullbabecapital.com/go/vantage/', guide_image_url: URL_OK, accounts: [] } });
  assert.equal(shaped.guideImageUrl, URL_OK);
  assert.doesNotMatch(JSON.stringify(shaped), /uploads|guide_image|guideImage/);
  const signup = mf.shapeResult({ ok: true, found: true, member: { stage: 'broker_signup', guide_image_url: URL_OK, accounts: [] } });
  assert.equal(signup.guideImageUrl, undefined);
});

const base = { lang: 'id', broker: 'vantage', answers: { jalur: 'other_ib' }, hasPhone: true, prefill: true, memberKnown: true, firstName: 'Tes', wp: { stage: 'broker_move', broker: 'vantage', guide_image_url: URL_OK } };

test('guideImagePlan: langkah pindah IB + URL dari WP + belum pernah dikirim', () => {
  const plan = f.guideImagePlan(base);
  assert.equal(plan.url, URL_OK);
  assert.equal(plan.id, 'ib-move:vantage');
  assert.match(plan.caption, /portal Vantage/);
  assert.match(f.contextSection(base), /gambar terpisah.*Jangan menyebut/);
  const en = f.guideImagePlan({ ...base, lang: 'en' });
  assert.match(en.caption, /IB transfer page/);
});

test('guideImagePlan: tidak ada URL / sudah pernah dikirim / bukan langkah pindah IB / broker tanpa jalur = null', () => {
  assert.equal(f.guideImagePlan({ ...base, wp: { stage: 'broker_move', broker: 'vantage' } }), null);
  assert.equal(f.guideImagePlan({ ...base, answers: { jalur: 'other_ib', guide_image_sent: 'vantage' } }), null);
  assert.equal(f.contextSection({ ...base, answers: { jalur: 'other_ib', guide_image_sent: 'vantage' } }).includes('gambar terpisah'), false);
  // Sudah pindah: langkah Hubungkan, tanpa gambar.
  assert.equal(f.guideImagePlan({ ...base, answers: { jalur: 'other_ib', sudah_pindah_ib: 'sudah' } }), null);
  // broker_check yang belum dicek IB-nya: baru minta email + nomor akun, gambar menunggu langkah pindah.
  const check = { ...base, answers: { jalur: 'unknown_ib' }, wp: { stage: 'broker_check', broker: 'vantage', guide_image_url: URL_OK } };
  assert.equal(f.guideImagePlan(check), null);
  assert.ok(f.guideImagePlan({ ...check, answers: { jalur: 'unknown_ib', ib_status: 'belum' } }));
  assert.ok(f.guideImagePlan({ ...check, answers: { jalur: 'unknown_ib', ib_status: 'tidak_bisa_dicek' } }));
  assert.equal(f.guideImagePlan({ ...check, answers: { jalur: 'unknown_ib', ib_status: 'bull_babe' } }), null);
  // Broker tanpa jalur pindah tercatat (Exness): diteruskan ke tim, tanpa gambar.
  assert.equal(f.guideImagePlan({ ...base, broker: 'exness', wp: { ...base.wp, broker: 'exness' } }), null);
  // Pendaftar baru / sudah Connected.
  assert.equal(f.guideImagePlan({ ...base, wp: { stage: 'broker_signup', broker: 'vantage', guide_image_url: URL_OK }, answers: {} }), null);
  assert.equal(f.guideImagePlan({ ...base, memberStage: 'connected' }), null);
});
