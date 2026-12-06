'use strict';

/**
 * Kabar ke customer saat chat dipegang staf manusia tetapi belum dibalas
 * (P2 / F1). Kalimat dari template tetap id/en, bukan LLM.
 */

function message(lang = 'id') {
  return lang === 'en'
    ? "Sorry for the wait. We've received your message and our team will reply here shortly."
    : 'Mohon maaf menunggu ya Kak, pesan kakak sudah kami terima dan tim kami akan segera membalas di sini.';
}

/** Menit diam yang sah: null (mati) atau bilangan bulat 10–480. */
function validateMinutes(value) {
  if (value === null) return null;
  if (!Number.isInteger(value) || value < 10 || value > 480) return 'Menit diam staf harus antara 10 dan 480.';
  return null;
}

module.exports = { message, validateMinutes };
