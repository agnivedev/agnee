/**
 * Status memuat riwayat percakapan di panel tengah.
 *
 * Riwayat diminta dari dua tempat sekaligus: WhatsApp (`/messages`, lengkap
 * tapi bisa lambat puluhan detik di nomor yang baru tertaut ulang) dan DB
 * (`/stored-messages`, cepat tapi hanya pesan yang pernah tercatat Agnee).
 * Bull Babe 4 Des: klik chat, panel kosong total tanpa penanda apa pun,
 * jadi staf tidak tahu sedang memuat, gagal, atau memang kosong.
 *
 * Tidak ada persen sungguhan dari WhatsApp, jadi progress bar-nya tak tentu.
 */

export type HistorySource = 'whatsapp' | 'stored';

export type HistoryState = {
  /** loading = WhatsApp belum menjawab; done = sudah; error = gagal atau lewat batas waktu. */
  phase: 'idle' | 'loading' | 'done' | 'error';
  /** WhatsApp belum menjawab setelah HISTORY_SLOW_MS. */
  slow: boolean;
  /** Asal pesan yang sedang tampil; null = belum ada yang tampil. */
  source: HistorySource | null;
  /** Kunci pesan galat (messages.ts) bila phase = error. */
  errorKey?: string;
};

export const HISTORY_SLOW_MS = 5_000;
// Server menyerah membaca WhatsApp sekitar 20-40 dtk; klien tidak menunggu selamanya.
export const HISTORY_TIMEOUT_MS = 45_000;

export const IDLE_HISTORY: HistoryState = { phase: 'idle', slow: false, source: null };

export type HistoryView = {
  /** Kunci teks status, atau null bila tidak ada yang perlu ditampilkan. */
  key: string | null;
  progress: boolean;
  retry: boolean;
  tone: 'muted' | 'warn' | 'danger';
};

const NONE: HistoryView = { key: null, progress: false, retry: false, tone: 'muted' };

export function describeHistory(state: HistoryState, messageCount: number): HistoryView {
  if (state.phase === 'loading') {
    if (state.source === 'stored') return { key: 'history.storedWhileConnecting', progress: true, retry: false, tone: 'muted' };
    return { key: state.slow ? 'history.stillConnecting' : 'history.loading', progress: true, retry: false, tone: 'muted' };
  }
  if (state.phase === 'error') {
    if (state.source === 'stored') return { key: 'history.storedWaFailed', progress: false, retry: true, tone: 'warn' };
    return { key: state.errorKey || 'history.failed', progress: false, retry: true, tone: 'danger' };
  }
  if (state.phase === 'done') {
    if (state.source === 'stored') return { key: 'history.storedOnly', progress: false, retry: true, tone: 'warn' };
    if (!messageCount) return { key: 'history.empty', progress: false, retry: false, tone: 'muted' };
  }
  return NONE;
}

/** Kunci galat dari status HTTP /messages. */
export function historyErrorKey(status: number | null | undefined, timedOut: boolean): string {
  if (timedOut) return 'history.timeout';
  if (status === 503) return 'history.waNotReady';
  if (status === 403) return 'history.forbidden';
  return 'history.failed';
}

type HistoryMessage = { body: string; fromMe: boolean; timestamp: number };

const norm = (text: string) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Riwayat WhatsApp dilengkapi pesan DB yang tidak ada di sana. WhatsApp yang
 * baru tertaut ulang hanya memuat jendela terbaru, dan pesan yang masuk saat
 * nomor putus hanya ada di salah satunya. Pesan DB yang lebih tua dari pesan
 * WhatsApp tertua hanya ditambahkan bila WhatsApp bilang tidak ada lagi
 * (`waHasMore` false); kalau masih ada, itu halaman lama yang belum dimuat.
 * Pesan yang sama (arah, isi, waktu ±5 menit) dihitung sekali.
 */
export function mergeHistory<T extends HistoryMessage>(wa: T[], stored: T[], waHasMore = false): { messages: T[]; extraStored: number } {
  if (!stored.length) return { messages: wa, extraStored: 0 };
  const oldestWa = wa.length ? Math.min(...wa.map((m) => Number(m.timestamp) || 0)) : 0;
  const used = new Set<number>();
  const extra = stored.filter((s) => {
    if (wa.length && waHasMore && Number(s.timestamp) < oldestWa) return false;
    const hit = wa.findIndex((w, i) => !used.has(i) && w.fromMe === s.fromMe && norm(w.body) === norm(s.body)
      && Math.abs((Number(w.timestamp) || 0) - (Number(s.timestamp) || 0)) <= 300);
    if (hit < 0) return true;
    used.add(hit);
    return false;
  });
  if (!extra.length) return { messages: wa, extraStored: 0 };
  const messages = [...wa, ...extra]
    .map((m, i) => ({ m, i }))
    .sort((a, b) => (Number(a.m.timestamp) || 0) - (Number(b.m.timestamp) || 0) || a.i - b.i)
    .map(({ m }) => m);
  return { messages, extraStored: extra.length };
}
