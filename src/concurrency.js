'use strict';

/**
 * Jalankan `fn` untuk tiap item dengan paling banyak `limit` sekaligus.
 * `fn` mengembalikan false untuk menghentikan pekerja itu (mis. nomor
 * terputus lagi). Galat per item tidak menghentikan yang lain.
 */
async function runLimited(items, limit, fn) {
  const queue = [...items];
  const width = Math.max(1, Math.min(limit, queue.length));
  const workers = Array.from({ length: width }, async () => {
    while (queue.length) {
      const item = queue.shift();
      let keepGoing;
      try { keepGoing = await fn(item); } catch { keepGoing = true; }
      if (keepGoing === false) return;
    }
  });
  await Promise.all(workers);
}

/**
 * Tolak bila `promise` belum selesai dalam `ms`. Panggilan Puppeteer ke
 * halaman WhatsApp yang setengah mati baru gagal setelah protocolTimeout
 * 240 dtk; jalur balasan AI tidak boleh menunggu selama itu.
 */
function withDeadline(promise, ms, label = 'operasi') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`${label} melewati ${ms} ms`), { code: 'DEADLINE' })), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Jalankan `fn` setelah `delayMs`, lalu tunda per `delayMs` selama `isBusy()`
 * benar, paling banyak `maxWaits` kali; sesudah itu tetap dijalankan.
 */
function runWhenIdle(fn, { isBusy, delayMs, maxWaits }) {
  let waits = 0;
  const attempt = () => {
    if (isBusy() && waits < maxWaits) {
      waits += 1;
      setTimeout(attempt, delayMs).unref?.();
      return;
    }
    fn();
  };
  setTimeout(attempt, delayMs).unref?.();
}

module.exports = { runLimited, withDeadline, runWhenIdle };
