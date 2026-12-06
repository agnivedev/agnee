import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeHistory, historyErrorKey, mergeHistory, IDLE_HISTORY, HISTORY_SLOW_MS, HISTORY_TIMEOUT_MS,
} from '../web/src/features/inbox/history-status.ts';
import { messages } from '../web/src/lib/messages.ts';

/**
 * Panel percakapan: status bertahap saat memuat riwayat (Bull Babe 4 Des:
 * klik chat, panel kosong total tanpa penanda apa pun).
 */

test('memuat: progress tak tentu, lalu "masih menghubungi WhatsApp" setelah lambat', () => {
  assert.deepEqual(describeHistory({ phase: 'loading', slow: false, source: null }, 0),
    { key: 'history.loading', progress: true, retry: false, tone: 'muted' });
  assert.equal(describeHistory({ phase: 'loading', slow: true, source: null }, 0).key, 'history.stillConnecting');
  const stored = describeHistory({ phase: 'loading', slow: true, source: 'stored' }, 4);
  assert.equal(stored.key, 'history.storedWhileConnecting');
  assert.equal(stored.progress, true);
  assert.ok(HISTORY_SLOW_MS < HISTORY_TIMEOUT_MS);
});

test('gagal: dengan riwayat tersimpan = peringatan + coba lagi; tanpa = galat + coba lagi', () => {
  const warn = describeHistory({ phase: 'error', slow: false, source: 'stored', errorKey: 'history.timeout' }, 3);
  assert.deepEqual(warn, { key: 'history.storedWaFailed', progress: false, retry: true, tone: 'warn' });
  const fail = describeHistory({ phase: 'error', slow: false, source: null, errorKey: 'history.waNotReady' }, 0);
  assert.deepEqual(fail, { key: 'history.waNotReady', progress: false, retry: true, tone: 'danger' });
  assert.equal(describeHistory({ phase: 'error', slow: false, source: null }, 0).key, 'history.failed');
});

test('selesai: kosong sungguhan = "belum ada pesan"; ada pesan = tanpa status; WA kosong tapi DB ada = riwayat tersimpan', () => {
  assert.equal(describeHistory({ phase: 'done', slow: false, source: 'whatsapp' }, 0).key, 'history.empty');
  assert.equal(describeHistory({ phase: 'done', slow: false, source: 'whatsapp' }, 5).key, null);
  assert.equal(describeHistory({ phase: 'done', slow: false, source: 'stored' }, 2).key, 'history.storedOnly');
  assert.equal(describeHistory(IDLE_HISTORY, 0).key, null);
});

test('kunci galat dari status HTTP', () => {
  assert.equal(historyErrorKey(null, true), 'history.timeout');
  assert.equal(historyErrorKey(503, false), 'history.waNotReady');
  assert.equal(historyErrorKey(403, false), 'history.forbidden');
  assert.equal(historyErrorKey(500, false), 'history.failed');
});

test('semua kunci status ada di ID dan EN', () => {
  const keys = ['history.loading', 'history.stillConnecting', 'history.storedWhileConnecting', 'history.storedWaFailed',
    'history.storedOnly', 'history.empty', 'history.failed', 'history.timeout', 'history.waNotReady', 'history.forbidden',
    'history.retry', 'lead.loadingTitle', 'lead.loadingDetail', 'suggest.empty', 'suggest.followUp', 'suggest.followUpAfter', 'suggest.followUpSilent'];
  for (const locale of ['id', 'en']) {
    for (const key of keys) assert.ok(messages[locale][key], `${locale}:${key}`);
  }
});

test('mergeHistory: pesan DB yang tidak ada di WhatsApp ditambahkan di urutan waktunya, duplikat sekali', () => {
  // Bull Babe: WhatsApp (baru tertaut ulang) hanya memuat balasan staf; DB punya pesan customer sebelumnya.
  const wa = [{ id: 'w1', body: 'Halo Kak, maaf baru sempat balas.', fromMe: true, timestamp: 1000 }];
  const stored = [
    { id: 'stored:500:0', body: 'Daftar dulu dan kemudian pilih pindah broker', fromMe: false, timestamp: 500 },
    { id: 'stored:1002:1', body: 'Halo Kak,  maaf baru sempat balas.', fromMe: true, timestamp: 1002 },
  ];
  const merged = mergeHistory(wa, stored, false);
  assert.deepEqual(merged.messages.map((m) => m.id), ['stored:500:0', 'w1']);
  assert.equal(merged.extraStored, 1);
});

test('mergeHistory: WhatsApp masih punya halaman lama, pesan DB yang lebih tua tidak disisipkan', () => {
  const wa = [{ id: 'w1', body: 'b', fromMe: false, timestamp: 1000 }];
  const stored = [{ id: 's0', body: 'a', fromMe: false, timestamp: 10 }, { id: 's1', body: 'b', fromMe: false, timestamp: 1000 }];
  assert.deepEqual(mergeHistory(wa, stored, true), { messages: wa, extraStored: 0 });
  assert.equal(mergeHistory(wa, stored, false).extraStored, 1);
  assert.deepEqual(mergeHistory(wa, [], false), { messages: wa, extraStored: 0 });
  assert.equal(mergeHistory([], stored, false).messages.length, 2);
});
