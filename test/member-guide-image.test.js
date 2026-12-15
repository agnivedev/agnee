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
  assert.deepEqual(plan.urls, [URL_OK]);
  assert.equal(plan.id, 'ib-move:vantage');
  assert.match(plan.caption, /portal Vantage/);
  assert.match(f.contextSection(base), /gambar terpisah.*contoh gambarnya menyusul/);
  const en = f.guideImagePlan({ ...base, lang: 'en' });
  assert.match(en.caption, /IB transfer page/);
});

test('guideImagePlan: tidak ada URL / sudah pernah dikirim / bukan langkah pindah IB / broker tanpa jalur = null', () => {
  assert.equal(f.guideImagePlan({ ...base, broker: 'mahadana', wp: { stage: 'broker_move', broker: 'mahadana' } }), null, 'tanpa kiriman WP dan tanpa fallback statis (mahadana)');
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
  // Broker tanpa jalur pindah tercatat (Mahadana): diteruskan ke tim, tanpa gambar.
  assert.equal(f.guideImagePlan({ ...base, broker: 'mahadana', wp: { ...base.wp, broker: 'mahadana' } }), null);
  // Pendaftar baru / sudah Connected.
  // (gambar PINDAH IB tidak ikut di broker_signup; gambar buka akun punya rencana sendiri: test/member-open-guide.test.js)
  assert.notEqual(f.guideImagePlan({ ...base, wp: { stage: 'broker_signup', broker: 'vantage', guide_image_url: URL_OK }, answers: {} })?.kind, 'move');
  assert.equal(f.guideImagePlan({ ...base, memberStage: 'connected' }), null);
});

/* ── Link Transfer IB + beberapa gambar (11 Des 2026, temuan tes nomor XL) ── */

const LINK = 'https://secure.vantagemarkets.com/profile/transfer-ib-affiliate';
const IMG2 = 'https://bullbabecapital.com/wp-content/uploads/ib/vantage-2.jpg';
const IMG3 = 'https://bullbabecapital.com/wp-content/uploads/ib/vantage-3.jpg';

test('wpStageInfo: guide_link_url dan guide_image_urls (maks 3, tanpa dobel, hanya host situs)', () => {
  const wp = f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_link_url: LINK, guide_image_url: URL_OK, guide_image_urls: [URL_OK, IMG2, 'https://evil.com/x.jpg', IMG3, 'https://bullbabecapital.com/a4.jpg'] });
  assert.equal(wp.guide_link_url, LINK);
  assert.deepEqual(wp.guide_image_urls, [URL_OK, IMG2, IMG3]);
  assert.equal(wp.guide_image_url, URL_OK);
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_link_url: 'http://x.com/a' }).guide_link_url, undefined);
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_link_url: 'javascript:alert(1)' }).guide_link_url, undefined);
  assert.equal(f.wpStageInfo({ stage: 'broker_move', broker: 'Vantage', guide_link_url: '' }).guide_link_url, undefined);
  assert.equal(f.wpStageInfo({ stage: 'broker_signup', broker: 'Vantage', guide_link_url: LINK }).guide_link_url, undefined);
  // hanya guide_image_urls (tanpa guide_image_url) tetap dikenali
  assert.equal(f.wpStageInfo({ stage: 'broker_check', broker: 'Vantage', guide_image_urls: [IMG2] }).guide_image_url, IMG2);
});

test('cek_member: link dan daftar gambar tidak tampil ke model', () => {
  const s = mf.shapeResult({ ok: true, found: true, member: { stage: 'broker_move', guide_link_url: LINK, guide_image_url: URL_OK, guide_image_urls: [URL_OK, IMG2], accounts: [] } });
  assert.equal(s.guideLinkUrl, LINK);
  assert.deepEqual(s.guideImageUrls, [URL_OK, IMG2]);
  assert.doesNotMatch(JSON.stringify(s), /vantagemarkets|uploads/);
});

/** Jalankan fn tanpa fallback statis Ultima (menguji jalur "WP tidak mengirim apa-apa"). */
function noStatic(fn) {
  return () => {
    const saved = f.STATIC_GUIDES.ultima;
    delete f.STATIC_GUIDES.ultima;
    try { return fn(); } finally { f.STATIC_GUIDES.ultima = saved; }
  };
}

for (const lang of ['id', 'en']) {
  // Ultima (fallback statisnya dilepas sementara lewat noStatic): jalur pindah tercatat tapi TANPA fallback statis (Vantage punya fallback, diuji terpisah di bawah).
  const st = (wp) => ({ ...base, lang, broker: 'ultima', wp: { stage: 'broker_move', broker: 'ultima', ...wp } });
  const msg = (wp) => f.nextStep(st(wp)).message;
  const LINK_LINE = lang === 'en' ? `Open the Transfer IB page here: ${LINK}` : `Buka halaman Transfer IB di sini: ${LINK}`;
  const BELOW = /di bawah|below/i;

  test(`broker_move ${lang}: link + gambar = pesan memuat link, gambar menyusul (maks 3, keterangan di plan)`, noStatic(() => {
    const s = st({ guide_link_url: LINK, guide_image_url: URL_OK, guide_image_urls: [URL_OK, IMG2, IMG3] });
    const text = f.nextStep(s).message;
    assert.ok(text.includes(LINK_LINE), text);
    assert.doesNotMatch(text, BELOW);
    const plan = f.guideImagePlan(s);
    assert.deepEqual(plan.urls, [URL_OK, IMG2, IMG3]);
    assert.match(plan.caption, lang === 'en' ? /IB transfer page/ : /halaman pindah IB/);
  }));

  test(`broker_move ${lang}: hanya link = link di teks, tanpa gambar`, noStatic(() => {
    const s = st({ guide_link_url: LINK });
    const text = f.nextStep(s).message;
    assert.ok(text.includes(LINK_LINE));
    assert.doesNotMatch(text, BELOW);
    assert.equal(f.guideImagePlan(s), null);
  }));

  test(`broker_move ${lang}: tanpa link dan tanpa gambar = tanpa rujukan "di bawah", arahkan ke support/Rosa`, noStatic(() => {
    const s = st({});
    const text = msg({});
    assert.doesNotMatch(text, BELOW);
    assert.doesNotMatch(text, /https?:\/\/secure/);
    assert.match(text, lang === 'en' ? /reply here or ask Ultima support/ : /balas aku di sini atau tanya support Ultima/);
    assert.equal(f.guideImagePlan(s), null);
  }));

  test(`broker_move ${lang}: hanya gambar (tanpa link) = teks tanpa link, gambar menyusul`, noStatic(() => {
    const s = st({ guide_image_url: URL_OK });
    const text = f.nextStep(s).message;
    assert.doesNotMatch(text, BELOW);
    assert.ok(f.guideImagePlan(s));
  }));
}

test('playbook umum.md: tidak ada rujukan "langkah di bawah" yang tak terpenuhi', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const playbook = fs.readFileSync(path.join(__dirname, '..', 'playbooks', 'bull-babe-capital', 'umum.md'), 'utf8');
  assert.doesNotMatch(playbook, /lewat langkah di bawah/);
  assert.match(playbook, /guide_link_url|link halaman Transfer IB/);
});

/* ── Jalur 2/3 tidak bergantung WP (11 Des 2026, tes nomor XL, chat @lid) ── */

const FALLBACK_LINK = 'https://secure.vtg-mkt-apac.com/profile/transfer-ib-affiliate';
const FALLBACK_IMGS = [
  'https://bullbabecapital.com/wp-content/plugins/bull-babe-fx-elementor/assets/panduan-ib/vantage.jpg',
  'https://bullbabecapital.com/wp-content/plugins/bull-babe-fx-elementor/assets/panduan-ib/vantage-2.jpg',
];
// Persis keadaan chat uji: prefill dikenali, member tidak dikenal WP, nomor @lid tanpa nomor HP, tanpa wp.
const noWp = (extra = {}) => ({ lang: 'id', broker: 'vantage', prefill: true, hasPhone: false, memberKnown: false, firstName: '', isFirstMessage: true, answers: { jalur: 'other_ib' }, ...extra });

test('fallback statis: sama dengan manifest situs dan semua gambarnya lolos aturan host', () => {
  assert.equal(f.STATIC_GUIDES.vantage.link, FALLBACK_LINK);
  assert.deepEqual(f.guideAssets({ broker: 'vantage' }).images, FALLBACK_IMGS);
  assert.ok(f.guideAssets({ broker: 'puprime' }).images.every((u) => gimg.safeImageUrl(u)));
  assert.deepEqual(f.guideAssets({ broker: 'mahadana' }), { link: null, images: [] });
});

for (const [lang, linkLine, appRe, captionRe] of [
  ['id', `Buka halaman Transfer IB di sini: ${FALLBACK_LINK}`, /app\.bullbabecapital\.com\/#connect/, /halaman pindah IB di portal Vantage/],
  ['en', `Open the Transfer IB page here: ${FALLBACK_LINK}`, /app\.bullbabecapital\.com\/#connect/, /IB transfer page in the Vantage portal/],
]) {
  test(`jalur 2 tanpa WP (${lang}): prefill saja memicu broker_move dengan teks + link + 2 gambar + link app`, () => {
    const s = noWp({ lang });
    assert.equal(f.accountPath(s), 'broker_move');
    const step = f.nextStep(s);
    assert.equal(step.key, 'broker_move');
    assert.ok(step.message.includes(linkLine), step.message);
    assert.match(step.message, appRe);
    assert.doesNotMatch(step.message, /di bawah|below/i);
    assert.doesNotMatch(step.message, /secure\.vantagemarkets/, 'satu alamat portal saja');
    const plan = f.guideImagePlan(s);
    assert.deepEqual(plan.urls, FALLBACK_IMGS);
    assert.match(plan.caption, captionRe);
    assert.match(f.contextSection(s), /Jangan memakai kalimat lama/);
  });

  test(`jalur 2 tanpa WP (${lang}): chat dengan riwayat sebelumnya (bukan pesan pertama) tetap broker_move`, () => {
    const s = noWp({ lang, isFirstMessage: false, memberStatus: 'unknown' });
    assert.equal(f.nextStep(s).key, 'broker_move');
    assert.ok(f.guideImagePlan(s));
  });

  test(`jalur 3 tanpa WP (${lang}): broker_check minta email+nomor dulu, sesudah ib_status belum = langkah pindah dengan link+gambar`, () => {
    const s = noWp({ lang, answers: { jalur: 'unknown_ib' } });
    assert.equal(f.accountPath(s), 'broker_check');
    assert.equal(f.nextStep(s).key, 'broker_check');
    assert.equal(f.guideImagePlan(s), null);
    const after = noWp({ lang, answers: { jalur: 'unknown_ib', ib_status: 'belum' } });
    const step = f.nextStep(after);
    assert.equal(step.key, 'broker_move');
    assert.ok(step.message.includes(linkLine));
    assert.match(step.message, appRe);
    assert.deepEqual(f.guideImagePlan(after).urls, FALLBACK_IMGS);
  });
}

test('data WP menang atas fallback statis; gambar sudah terkirim = tidak diulang', () => {
  const s = noWp({ wp: { stage: 'broker_move', broker: 'vantage', guide_link_url: 'https://portal.example.com/ib', guide_image_urls: [URL_OK] } });
  assert.match(f.nextStep(s).message, /portal\.example\.com\/ib/);
  assert.deepEqual(f.guideImagePlan(s).urls, [URL_OK]);
  assert.equal(f.guideImagePlan(noWp({ answers: { jalur: 'other_ib', guide_image_sent: 'vantage' } })), null);
});

test('jalur 2 tanpa WP: member sudah Connected tidak ditarik ke broker_move; pendaftar baru (new) tetap broker_signup/lama', () => {
  assert.equal(f.accountPath(noWp({ memberStage: 'connected' })), null);
  assert.notEqual(f.accountPath(noWp({ answers: { jalur: 'new' } })), 'broker_move');
});

test('playbook: kalimat lama "ini jalur cepatnya ... Sudah, tapi di bawah IB lain" tidak lagi dipakai tanpa link', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const pb = fs.readFileSync(path.join(__dirname, '..', 'playbooks', 'bull-babe-capital', 'umum.md'), 'utf8');
  assert.doesNotMatch(pb, /pilih 'Sudah, tapi di bawah IB lain'/);
  assert.match(pb, /app\.bullbabecapital\.com\/#connect/);
});

/* ── deliverImages: kirim dengan batas waktu + cadangan dokumen + log (tes live 11 Des: kirim gambar menggantung diam-diam) ── */

const fakeDownload = async () => ({ mimetype: 'image/jpeg', data: JPG.toString('base64'), bytes: JPG.length });
const logSink = () => { const lines = []; return { lines, info: (_c, m) => lines.push(['info', m]), warn: (_c, m) => lines.push(['warn', m]) }; };
const hang = () => new Promise(() => {});

test('deliverImages: dua gambar terkirim berurutan, keterangan hanya di gambar pertama', async () => {
  const sent = [];
  const log = logSink();
  const r = await gimg.deliverImages({ urls: [URL_OK, IMG2], caption: 'KET', download: fakeDownload, log, send: async (x) => { sent.push(x); } });
  assert.deepEqual(r, { delivered: 2, failed: 0 });
  assert.deepEqual(sent.map((x) => x.caption), ['KET', '']);
  assert.deepEqual(sent.map((x) => x.asDocument), [false, false]);
  assert.match(sent[0].attachment.filename, /^panduan-ib-1\.jpg$/);
  assert.ok(log.lines.some(([, m]) => /terkirim/.test(m)));
});

test('deliverImages: kirim menggantung -> timeout, lalu terkirim sebagai dokumen, dengan log jelas', async () => {
  const calls = [];
  const log = logSink();
  const r = await gimg.deliverImages({
    urls: [URL_OK], caption: 'KET', download: fakeDownload, log, sendTimeoutMs: 20,
    send: async (x) => { calls.push(x.asDocument); if (!x.asDocument) await hang(); },
  });
  assert.deepEqual(calls, [false, true]);
  assert.deepEqual(r, { delivered: 1, failed: 0 });
  assert.ok(log.lines.some(([l, m]) => l === 'warn' && /dicoba sebagai dokumen/.test(m)));
  assert.ok(log.lines.some(([, m]) => /terkirim sebagai dokumen/.test(m)));
});

test('deliverImages: gambar dan dokumen sama-sama gagal = failed, tanpa melempar; gagal unduh dilewati dan gambar lain lanjut', async () => {
  const log = logSink();
  const r1 = await gimg.deliverImages({ urls: [URL_OK], download: fakeDownload, log, send: async () => { throw new Error('WA down'); } });
  assert.deepEqual(r1, { delivered: 0, failed: 1 });
  assert.ok(log.lines.some(([, m]) => /juga gagal/.test(m)));
  let n = 0;
  const sent = [];
  const log2 = logSink();
  const r2 = await gimg.deliverImages({
    urls: [URL_OK, IMG2], caption: 'KET', log: log2,
    download: async () => { n += 1; if (n === 1) throw new Error('http_404'); return fakeDownload(); },
    send: async (x) => { sent.push(x.caption); },
  });
  assert.deepEqual(r2, { delivered: 1, failed: 1 });
  assert.deepEqual(sent, ['KET'], 'gambar pertama gagal diunduh: keterangan pindah ke gambar yang benar-benar terkirim');
  assert.ok(log2.lines.some(([, m]) => /gagal diunduh/.test(m)));
});

test('deliverImages: Chromium tanpa gambar -> langsung dokumen (tanpa menunggu timeout foto), dengan log', async () => {
  const calls = [];
  const log = logSink();
  const r = await gimg.deliverImages({ urls: [URL_OK], caption: 'KET', download: fakeDownload, log, photosEnabled: false, send: async (x) => { calls.push(x.asDocument); } });
  assert.deepEqual(calls, [true]);
  assert.deepEqual(r, { delivered: 1, failed: 0 });
  assert.ok(log.lines.some(([, m]) => /dilewati.*WA_CHROMIUM_IMAGES/.test(m)));
});

test('deliverImages: batas waktu bawaan per percobaan kirim 20 dtk', () => {
  assert.equal(gimg.SEND_TIMEOUT_MS, 20_000);
});

/* ── VT Markets (situs PR #133): link + 2 gambar, jalur 2 tanpa WP ── */

const VT_LINK = 'https://myaccount.idvtmarkets.com/profile/transfer-ib-affiliate';
const VT_BASE = 'https://bullbabecapital.com/wp-content/plugins/bull-babe-fx-elementor/assets/panduan-ib/';

test('fallback statis VT Markets: link dan dua berkas persis seperti manifest situs; Ultima: gambar keluarga VT, tanpa link', () => {
  assert.equal(f.STATIC_GUIDES.vtmarkets.link, VT_LINK);
  assert.deepEqual(f.guideAssets({ broker: 'vtmarkets' }).images, [`${VT_BASE}vt-markets.jpg`, `${VT_BASE}vt-markets-2.jpg`]);
  assert.deepEqual(f.guideAssets({ broker: 'mahadana' }), { link: null, images: [] });
});

test('Ultima (keputusan Hanny 14 Des): Transfer IB/CPA kode 33823763, gambar keluarga VT, tanpa link halaman, cadangan tiket support', () => {
  assert.equal(f.STATIC_GUIDES.ultima.link, null);
  assert.equal(f.STATIC_GUIDES.ultima.similar, true);
  assert.deepEqual(f.guideAssets({ broker: 'ultima' }).images, [`${VT_BASE}vt-markets.jpg`, `${VT_BASE}vt-markets-2.jpg`]);
  const s = { lang: 'id', broker: 'ultima', prefill: true, hasPhone: false, memberKnown: false, isFirstMessage: false, answers: { jalur: 'other_ib' } };
  const step = f.nextStep(s);
  assert.equal(step.key, 'broker_move');
  assert.match(step.message, /Transfer IB\/CPA.*33823763/);
  assert.match(step.message, /Kalau menu Transfer IB tidak ketemu di portal Ultima, tanya support Ultima lewat Support > Create New Ticket/);
  assert.doesNotMatch(step.message, /teruskan ke tim|https?:\/\/myaccount/i, 'tanpa janji tim dan tanpa URL karangan');
  const plan = f.guideImagePlan(s);
  assert.equal(plan.urls.length, 2);
  assert.match(plan.caption, /portal satu keluarga, tampilan di Ultima bisa sedikit berbeda/);
  assert.equal(f.requiredGuideLink(s), null, 'tanpa link halaman = tidak ada link wajib');
});

for (const [lang, linkLine, captionRe] of [
  ['id', `Buka halaman Transfer IB di sini: ${VT_LINK}`, /contoh halaman pindah IB \(portal satu keluarga, tampilan di VT Markets bisa sedikit berbeda\)/],
  ['en', `Open the Transfer IB page here: ${VT_LINK}`, /same portal family, the VT Markets portal may look slightly different/],
]) {
  test(`jalur 2 VT Markets tanpa WP (${lang}): teks + link + link app, dua gambar, keterangan "contoh portal serupa"`, () => {
    const s = noWp({ lang, broker: 'vtmarkets' });
    assert.equal(f.accountPath(s), 'broker_move');
    const step = f.nextStep(s);
    assert.equal(step.key, 'broker_move');
    assert.ok(step.message.includes(linkLine), step.message);
    assert.match(step.message, /app\.bullbabecapital\.com\/#connect/);
    assert.match(step.message, /34904799/);
    assert.doesNotMatch(step.message, /di bawah|below/i);
    const plan = f.guideImagePlan(s);
    assert.equal(plan.id, 'ib-move:vtmarkets');
    assert.deepEqual(plan.urls, [`${VT_BASE}vt-markets.jpg`, `${VT_BASE}vt-markets-2.jpg`]);
    assert.match(plan.caption, captionRe);
  });
}

test('VT Markets: id WP "vt-markets" dipetakan ke kunci Agnee dan guide_* dari WP menang; penanda per broker', () => {
  const wp = f.wpStageInfo({ stage: 'broker_move', broker: 'vt-markets', guide_link_url: VT_LINK, guide_image_urls: [`${VT_BASE}vt-markets.jpg`] });
  assert.equal(wp.broker, 'vtmarkets');
  const s = noWp({ broker: wp.broker, wp });
  assert.deepEqual(f.guideImagePlan(s).urls, [`${VT_BASE}vt-markets.jpg`]);
  // penanda Vantage tidak menghalangi VT Markets; penanda VT Markets menghalangi VT Markets saja
  assert.ok(f.guideImagePlan(noWp({ broker: 'vtmarkets', answers: { jalur: 'other_ib', guide_image_sent: 'vantage' } })));
  assert.equal(f.guideImagePlan(noWp({ broker: 'vtmarkets', answers: { jalur: 'other_ib', guide_image_sent: 'vtmarkets' } })), null);
  // keterangan Vantage tetap yang lama (bukan "portal serupa")
  assert.doesNotMatch(f.guideImagePlan(noWp()).caption, /satu keluarga/);
});

test('fallback statis Valetax = manifest situs (link Mitra Saya + valetax.jpg)', () => {
  assert.equal(f.STATIC_GUIDES.valetax.link, 'https://ma.valetax-indonesia.com/user/settings/partner');
  assert.deepEqual(f.guideAssets({ broker: 'valetax' }).images, ['https://bullbabecapital.com/wp-content/plugins/bull-babe-fx-elementor/assets/panduan-ib/valetax.jpg']);
});

test('gambar kedua dst. diberi keterangan pendek bernomor (15 Des: satu foto sambutan tanpa caption)', async () => {
  const mgi = require('../src/member-guide-image.js');
  const captions = [];
  const download = async () => ({ data: 'eA==', mimetype: 'image/jpeg', bytes: 1 });
  const { delivered } = await mgi.deliverImages({
    urls: ['https://bullbabecapital.com/a.jpg', 'https://bullbabecapital.com/b.jpg'],
    caption: 'Keterangan pertama', restCaption: mgi.restCaptionText({ lang: 'id', kind: 'welcome_open', broker: 'Vantage' }),
    download, send: async ({ caption }) => { captions.push(caption); return {}; },
  });
  assert.equal(delivered, 2);
  assert.deepEqual(captions, ['Keterangan pertama', 'Lanjutan contoh halaman buka akun Vantage (2/2)']);
  assert.match(mgi.restCaptionText({ lang: 'en', kind: 'move', broker: 'PU Prime' }), /More of the PU Prime IB transfer page/);
});
