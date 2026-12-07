'use strict';

/**
 * Gambar panduan: screenshot per company yang boleh dikirim AI ke customer (migrasi 125).
 *
 * Permintaan Hanny 7 Des 2026 sesudah uji Bull Babe: customer bertanya "akun trading lihatnya di
 * mana" dan hanya mendapat jawaban umum. "Kirim screenshot biar lebih jelas, kamu harus punya koleksi
 * screenshot yang penting." Koleksinya data per company; tidak ada kode khusus company.
 *
 * Alur: supervisor mengunggah gambar + "kapan dipakai" di Latih AI > Gambar panduan. Di tiap giliran
 * AI, gambar aktif masuk prompt (judul + kapan dipakai, tanpa isi gambar) dan alat `kirim_gambar`
 * ditawarkan. Gambar yang dipilih masuk antrean giliran itu dan dikirim SETELAH teks balasan
 * terkirim (sama seperti media NERVA). Simulator hanya menampilkan gambar yang akan dikirim.
 */

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_PER_COMPANY = 60;
const MAX_PER_REPLY = 2;
/** Gambar yang sama tidak dikirim ulang ke chat yang sama dalam jangka ini (kecuali diminta lagi nanti). */
const RESEND_AFTER_MS = 6 * 60 * 60 * 1000;
const TOOL_NAME = 'kirim_gambar';

const TYPES = {
  'image/png': (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
};

/**
 * Periksa unggahan: jenis dari isi berkas (bukan dari nama), ukuran maksimal 3 MB.
 * @returns {{ ok: true, mimeType: string, data: Buffer } | { ok: false, error: string }}
 */
function validateUpload({ mimeType, dataBase64 }) {
  const declared = String(mimeType || '').split(';')[0].trim().toLowerCase();
  let data;
  try { data = Buffer.from(String(dataBase64 || ''), 'base64'); } catch { data = Buffer.alloc(0); }
  if (!data.length) return { ok: false, error: 'Berkas gambar kosong.' };
  if (data.length > MAX_BYTES) return { ok: false, error: 'Gambar maksimal 3 MB.' };
  const actual = Object.keys(TYPES).find((type) => TYPES[type](data));
  if (!actual) return { ok: false, error: 'Hanya gambar PNG, JPG, atau WebP.' };
  if (declared && declared !== actual && !(declared === 'image/jpg' && actual === 'image/jpeg')) {
    return { ok: false, error: 'Jenis berkas tidak sesuai isinya.' };
  }
  return { ok: true, mimeType: actual, data };
}

const clean = (value, max) => String(value || '').replace(/[\r\t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

/** Antrean gambar per giliran (kunci `${companyId}:${chatId}`) dan jejak kirim untuk mencegah dobel. */
function createOutbox({ now = () => Date.now() } = {}) {
  const queued = new Map();
  const sentAt = new Map();
  return {
    reset(key) { queued.delete(key); },
    add(key, image) {
      const list = queued.get(key) || [];
      if (list.some((item) => item.id === image.id) || list.length >= MAX_PER_REPLY) return false;
      list.push(image);
      queued.set(key, list);
      return true;
    },
    take(key) { const list = queued.get(key) || []; queued.delete(key); return list; },
    markSent(key, id) {
      sentAt.set(`${key}|${id}`, now());
      if (sentAt.size > 5000) sentAt.delete(sentAt.keys().next().value);
    },
    recentlySent(key, id) {
      const at = sentAt.get(`${key}|${id}`);
      return Boolean(at && now() - at < RESEND_AFTER_MS);
    },
  };
}

/** Blok prompt: daftar gambar (judul + kapan dipakai). Isi gambar tidak pernah masuk prompt. */
function section(images) {
  if (!images?.length) return '';
  const lines = images.map((img) => `- ${img.id}: "${clean(img.title, 120)}"${img.whenToUse ? `. Dipakai saat: ${clean(img.whenToUse, 300)}` : ''}`);
  return [
    '## GAMBAR PANDUAN (alat kirim_gambar)',
    'Screenshot resmi company yang boleh kamu kirim ke customer. Kalau customer bertanya letak menu, tombol, atau data yang',
    'ada di gambar ini, panggil kirim_gambar dengan id-nya, lalu tulis penjelasan singkat di balasan ("Aku kirim gambarnya ya, Kak").',
    'Gambar terkirim setelah teks balasanmu. Paling banyak 2 gambar per balasan. Jangan mengarang gambar yang tidak ada di daftar ini,',
    'dan jangan menjanjikan gambar kalau tidak ada yang cocok.',
    ...lines,
  ].join('\n');
}

/**
 * Alat kirim_gambar untuk satu giliran.
 * @param {object} input
 * @param {{id:string,title:string,caption?:string}[]} input.images gambar aktif company
 * @param {(image:object) => boolean} input.choose  catat pilihan (antrean atau daftar simulasi)
 * @param {(id:string) => boolean} [input.recentlySent]
 */
function toolSpec({ images, choose, recentlySent = () => false }) {
  const byId = new Map(images.map((img) => [String(img.id), img]));
  return {
    name: TOOL_NAME,
    description: 'Kirim satu gambar panduan dari daftar GAMBAR PANDUAN ke customer (terkirim setelah teks balasan). Panggil sekali per gambar.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['id'],
      properties: { id: { type: 'string', enum: [...byId.keys()], description: 'id gambar dari daftar GAMBAR PANDUAN' } },
    },
    run: async (args = {}) => {
      const image = byId.get(String(args.id || ''));
      if (!image) return { status: 'tidak_ada', pesan: 'Gambar itu tidak ada di daftar. Jelaskan dengan kata-kata saja.' };
      if (recentlySent(image.id)) return { status: 'sudah_dikirim', pesan: 'Gambar ini sudah dikirim ke chat ini tadi. Rujuk gambar sebelumnya, jangan kirim ulang.' };
      if (!choose(image)) return { status: 'batas', pesan: 'Sudah 2 gambar di balasan ini.' };
      return { status: 'akan_dikirim', judul: image.title };
    },
  };
}

/** Isi baris outbound_replies untuk gambar yang terkirim (riwayat chat dan inbox). */
function outboundBody(image) {
  const caption = clean(image.caption, 500);
  return `[Gambar panduan: ${clean(image.title, 120)}]${caption ? `\n${caption}` : ''}`;
}

module.exports = {
  MAX_BYTES, MAX_PER_COMPANY, MAX_PER_REPLY, RESEND_AFTER_MS, TOOL_NAME,
  validateUpload, createOutbox, section, toolSpec, outboundBody, clean,
};
