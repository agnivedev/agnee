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

module.exports = { runLimited };
