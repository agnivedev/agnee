'use strict';

/*
 * Gambar panduan pindah IB untuk Rosa (Bull Babe), permintaan Hanny 11 Des 2026.
 *
 * WordPress mengirim `guide_image_url` (gambar JPG di bullbabecapital.com) bersama tahap broker_move / broker_check.
 * Agnee mengunduhnya sendiri (bukan URL dari model, bukan dari customer) lalu mengirimnya sebagai lampiran WhatsApp
 * lewat jalur gambar panduan yang sudah ada (guideOutbox -> sendGuideImages). Batasan unduhan:
 * hanya https://bullbabecapital.com, tanpa kredensial/port, maksimal 1 MB, timeout, jenis jpeg/png/webp (dicek di
 * header DAN isi berkas), redirect hanya ke URL yang lolos aturan yang sama.
 */

const guideImages = require('./guide-images.js');

const ALLOWED_HOST = 'bullbabecapital.com';
const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 2;
const ALLOWED_TYPES = /^image\/(jpeg|png|webp)$/;

/** URL gambar yang lolos aturan (https, host persis bullbabecapital.com, tanpa kredensial/port), atau null. */
function safeImageUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return null;
  let u;
  try { u = new URL(value.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== ALLOWED_HOST || u.port || u.username || u.password) return null;
  return u.href;
}

/** Link halaman Transfer IB di portal broker (dari WP, tepercaya): https, ada host bertitik, tanpa kredensial/spasi. */
function safeLinkUrl(value) {
  if (typeof value !== 'string' || value.length > 300 || /[\s\u0000-\u001f]/.test(value.trim())) return null;
  let u;
  try { u = new URL(value.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || !u.hostname.includes('.') || u.username || u.password) return null;
  return u.href;
}

const MAX_IMAGES = 3;

/** Daftar URL gambar dari WP: guide_image_url (pertama) + guide_image_urls, lolos aturan host, tanpa dobel, maks 3. */
function imageUrlsFrom(body = {}) {
  const raw = [body.guide_image_url, ...(Array.isArray(body.guide_image_urls) ? body.guide_image_urls : [])];
  const out = [];
  for (const item of raw) {
    const url = safeImageUrl(item);
    if (url && !out.includes(url)) out.push(url);
    if (out.length >= MAX_IMAGES) break;
  }
  return out;
}

const BROKER_TOPICS = ['account_number', 'kyc', 'deposit'];
const APP_TOPICS = ['withdraw', 'broker', 'friends', 'ganti_akun', 'connect'];

function topicImages(list) {
  return imageUrlsFrom({ guide_image_urls: Array.isArray(list) ? list : [] });
}

/**
 * Link dan gambar per topik dari WP (PR situs #140, 14 Des 2026), dirapikan untuk kode (bukan model):
 * per broker {account_number, kyc, deposit}: guide_<T>_link_url + guide_<T>_image_urls; guide_portal_url;
 * menu app Bull Babe: guide_app_url + guide_app_<menu>_image_urls. Nilai kosong/tidak lolos aturan dibuang;
 * hasil null bila semuanya kosong (WP kosong = tidak ada gambar dan tidak ada link, tanpa tebakan).
 */
function topicsFrom(body = {}) {
  if (!body || typeof body !== 'object') return null;
  const out = {};
  const portal = safeLinkUrl(body.guide_portal_url);
  if (portal) out.portal_url = portal;
  for (const t of BROKER_TOPICS) {
    const link = safeLinkUrl(body[`guide_${t}_link_url`]);
    const images = topicImages(body[`guide_${t}_image_urls`]);
    if (link || images.length) out[t] = { ...(link ? { link } : {}), ...(images.length ? { images } : {}) };
  }
  const app = {};
  const appUrl = safeLinkUrl(body.guide_app_url);
  if (appUrl) app.url = appUrl;
  for (const t of APP_TOPICS) {
    const images = topicImages(body[`guide_app_${t}_image_urls`]);
    if (images.length) app[t] = images;
  }
  if (Object.keys(app).length) out.app = app;
  return Object.keys(out).length ? out : null;
}

async function readLimited(res, maxBytes) {
  const declared = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('too_large');
  if (!res.body?.getReader) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('too_large');
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) { await reader.cancel().catch(() => {}); throw new Error('too_large'); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/**
 * Unduh gambar panduan. Melempar Error bila gagal (pemanggil hanya mencatat log).
 * @returns {Promise<{ mimetype: string, data: string, bytes: number }>} data = base64
 */
async function downloadGuideImage(url, { fetchImpl = (...a) => fetch(...a), timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  let current = safeImageUrl(url);
  if (!current) throw new Error('url_tidak_diizinkan');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const res = await fetchImpl(current, { redirect: 'manual', signal: controller.signal, headers: { accept: 'image/jpeg,image/png,image/webp' } });
      if (res.status >= 300 && res.status < 400) {
        const next = safeImageUrl(new URL(res.headers.get('location') || '', current).href);
        if (!next) throw new Error('redirect_tidak_diizinkan');
        current = next;
        continue;
      }
      if (res.status !== 200) throw new Error(`http_${res.status}`);
      const type = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_TYPES.test(type)) throw new Error('jenis_tidak_diizinkan');
      const buf = await readLimited(res, maxBytes);
      const checked = guideImages.validateUpload({ mimeType: type, dataBase64: buf.toString('base64') });
      if (!checked.ok) throw new Error('isi_bukan_gambar');
      return { mimetype: checked.mimeType, data: checked.data.toString('base64'), bytes: checked.data.length };
    }
    throw new Error('terlalu_banyak_redirect');
  } finally {
    clearTimeout(timer);
  }
}

const SEND_TIMEOUT_MS = 20_000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}: timeout ${ms} ms`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Unduh lalu kirim gambar-gambar panduan satu per satu. Tes live 11 Des 2026: kirim gambar lewat WhatsApp Web
 * menggantung ~4 menit ("Runtime.callFunctionOn timed out") tanpa log apa pun sebelum itu, jadi tiap percobaan kirim
 * dibatasi waktu dan setiap langkah dicatat. Percobaan pertama = foto biasa (dilewati bila Chromium tanpa gambar, lihat
 * chromiumPhotosEnabled); bila gagal/timeout, sekali lagi sebagai
 * dokumen (jalur yang tidak memproses gambar di halaman WhatsApp Web, sama seperti PDF NERVA).
 *   send({ caption, attachment, asDocument }) -> Promise
 * @returns {Promise<{ delivered: number, failed: number }>}
 */
async function deliverImages({ urls = [], caption = '', restCaption = '', send, download = downloadGuideImage, log = {}, context = {}, sendTimeoutMs = SEND_TIMEOUT_MS, filenameBase = 'panduan-ib', photosEnabled = true }) {
  const info = (msg, extra) => log.info?.({ ...context, ...extra }, msg);
  const warn = (msg, extra) => log.warn?.({ ...context, ...extra }, msg);
  let delivered = 0;
  let failed = 0;
  for (const [index, url] of urls.entries()) {
    let file;
    try {
      file = await download(url);
      info('Gambar pindah IB: diunduh', { index, bytes: file.bytes });
    } catch (error) {
      failed += 1;
      warn('Gambar pindah IB: gagal diunduh (teks balasan tetap terkirim)', { index, err: error?.message });
      continue;
    }
    const attachment = { data: file.data, mimetype: file.mimetype, filename: `${filenameBase}-${index + 1}.${file.mimetype.split('/')[1].replace('jpeg', 'jpg')}` };
    // Gambar kedua dst. tidak boleh tanpa keterangan (15 Des 2026: satu foto sambutan terkirim tanpa caption).
    const text = delivered === 0 ? caption : (restCaption ? `${restCaption} (${delivered + 1}/${urls.length})` : '');
    let ok = false;
    for (const asDocument of photosEnabled ? [false, true] : [true]) {
      if (!photosEnabled && asDocument) info('Gambar pindah IB: kirim sebagai foto dilewati (Chromium jalan tanpa memuat gambar; set WA_CHROMIUM_IMAGES=1), langsung sebagai dokumen', { index });
      try {
        await withTimeout(send({ caption: text, attachment, asDocument }), sendTimeoutMs, asDocument ? 'kirim dokumen' : 'kirim gambar');
        info(asDocument ? 'Gambar pindah IB: terkirim sebagai dokumen' : 'Gambar pindah IB: terkirim', { index });
        ok = true;
        break;
      } catch (error) {
        warn(asDocument ? 'Gambar pindah IB: kirim sebagai dokumen juga gagal' : 'Gambar pindah IB: kirim gagal, dicoba sebagai dokumen', { index, err: error?.message });
      }
    }
    if (ok) delivered += 1; else failed += 1;
  }
  return { delivered, failed };
}

/** Keterangan pendek untuk gambar kedua dst. dari satu kiriman (nomor urut ditambahkan deliverImages). */
function restCaptionText({ lang = 'id', kind = 'move', broker = '', topic = '' } = {}) {
  if (kind === 'topic') {
    const label = (TOPIC_LABEL[topic] || { id: topic, en: topic })[lang === 'en' ? 'en' : 'id'];
    return lang === 'en' ? `More: ${label}` : `Lanjutan contoh ${label}`;
  }
  if (kind === 'open' || kind === 'welcome_open') {
    return lang === 'en' ? `More of the ${broker} account opening page` : `Lanjutan contoh halaman buka akun ${broker}`;
  }
  return lang === 'en' ? `More of the ${broker} IB transfer page` : `Lanjutan contoh halaman pindah IB ${broker}`;
}

/** Keterangan singkat di bawah gambar, bahasa mengikuti chat. */
function captionText({ lang = 'id', broker = '', similar = false, kind = 'move', support = false, appLink = '' } = {}) {
  // Sambutan pendaftar baru (popup situs): foto buka akun + penjelasan app = web app di browser, login dengan email dan
  // password yang dibuat saat Sign up (password dibuat di form sejak 6 Des 2026; jangan menyuruh mencari email atur password).
  if (kind === 'welcome_open') {
    return lang === 'en'
      ? `Example of the account opening page in the ${broker} portal, so you can see where to start. After that, open the Bull Babe web app in your browser (Chrome/Safari, nothing to download): ${appLink} and log in with the email and password you created when you signed up.`
      : `Contoh halaman buka akun di portal ${broker}, Kak, biar lebih kebayang langkahnya. Setelah itu buka web app Bull Babe di browser (Chrome/Safari, tidak ada yang perlu diunduh): ${appLink} lalu login pakai email dan password yang Kakak buat saat Sign up.`;
  }
  if (kind === 'open') {
    return lang === 'en'
      ? `Here is an example of the account opening page in the ${broker} portal, so you can see where to start.`
      : `Ini contoh halaman buka akun di portal ${broker}, Kak, biar lebih kebayang langkahnya.`;
  }
  // support: portal tanpa menu pindah IB; gambar menunjukkan tempat menghubungi support untuk meminta pindah.
  if (support) {
    return lang === 'en'
      ? `Here is where to reach ${broker} support in the portal, so you can ask them to move your IB.`
      : `Ini tempat menghubungi support ${broker} di portalnya, Kak, buat minta pindah IB.`;
  }
  // similar: gambar dari portal satu keluarga; tampilan di portal broker ini bisa sedikit berbeda.
  if (similar) {
    return lang === 'en'
      ? `Here is an example of the IB transfer page (same portal family, the ${broker} portal may look slightly different), so you can see where to find it.`
      : `Ini contoh halaman pindah IB (portal satu keluarga, tampilan di ${broker} bisa sedikit berbeda), Kak, biar lebih kebayang letaknya.`;
  }
  return lang === 'en'
    ? `Here is an example of the IB transfer page in the ${broker} portal, so you can see where to find it.`
    : `Ini contoh halaman pindah IB di portal ${broker}, Kak, biar lebih kebayang letaknya.`;
}

const TOPIC_LABEL = {
  account_number: { id: 'tempat melihat nomor akun trading', en: 'where to find your trading account number' },
  kyc: { id: 'halaman verifikasi identitas (KYC)', en: 'the identity verification (KYC) page' },
  deposit: { id: 'halaman deposit', en: 'the deposit page' },
  withdraw: { id: 'menu Withdraw di app', en: 'the Withdraw menu in the app' },
  broker: { id: 'menu Broker di app', en: 'the Broker menu in the app' },
  friends: { id: 'menu Friends di app', en: 'the Friends menu in the app' },
  ganti_akun: { id: 'tombol Ganti akun di app', en: 'the Change account button in the app' },
  connect: { id: 'halaman Connect account di app', en: 'the Connect account page in the app' },
};

/** Keterangan gambar topik: jujur bahwa ini contoh tampilan, bukan halaman pribadi member. */
function topicCaption({ lang = 'id', topic, broker = '' } = {}) {
  const label = (TOPIC_LABEL[topic] || { id: topic, en: topic })[lang === 'en' ? 'en' : 'id'];
  const where = BROKER_TOPICS.includes(topic) && broker ? (lang === 'en' ? ` (${broker} portal)` : ` (portal ${broker})`) : '';
  return lang === 'en' ? `Example of ${label}${where}, so you can see where to look.` : `Contoh ${label}${where}, Kak, biar lebih kebayang letaknya.`;
}

module.exports = { SEND_TIMEOUT_MS, deliverImages, ALLOWED_HOST, MAX_BYTES, MAX_IMAGES, TIMEOUT_MS, safeImageUrl, safeLinkUrl, topicCaption, TOPIC_LABEL, imageUrlsFrom, topicsFrom, BROKER_TOPICS, APP_TOPICS, downloadGuideImage, captionText, restCaptionText };
