import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/**
 * Saran balasan "/" di kotak balasan.
 *
 * Staf mengetik "/" di kotak kosong: tiga saran dari AI muncul di atas kotak.
 * Memilih saran hanya mengisi kotak balasan; mengirim tetap lewat tombol Kirim,
 * jadi staf selalu membaca dan bisa menyunting dulu.
 */

export type SuggestionKind = 'recommended' | 'short' | 'alt';
export type Suggestion = { kind: SuggestionKind; text: string };

type State =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'ready'; items: Suggestion[]; customerMessage: string; followUp: boolean }
  | { phase: 'error'; message: string };

type Response = { suggestions: Suggestion[]; customerMessage?: string; silent?: boolean; followUp?: boolean };

/**
 * `stamp` = penanda aktivitas terakhir chat (waktu pesan terakhir). Saran yang
 * tersimpan hanya dipakai bila penandanya sama; kalau customer sudah membalas,
 * saran lama dibuang dan AI dipanggil ulang.
 */
export function useReplySuggestions(chatId: string, stamp: string | number = 0) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [active, setActive] = useState(0);
  // Hasil disimpan per chat sampai ada pesan terkirim atau staf minta ulang,
  // supaya "/" yang dihapus lalu diketik lagi tidak memanggil AI dua kali.
  const cache = useRef<Map<string, Extract<State, { phase: 'ready' }> & { stamp: string | number }>>(new Map());
  const request = useRef(0);
  const stampRef = useRef(stamp);
  stampRef.current = stamp;

  const load = useCallback(async (force = false) => {
    const cached = cache.current.get(chatId);
    if (cached && !force && cached.stamp === stampRef.current) {
      setState(cached);
      setActive(0);
      return;
    }
    const id = ++request.current;
    const requestStamp = stampRef.current;
    setState({ phase: 'loading' });
    setActive(0);
    try {
      const res = await api<Response>(`/v1/chats/${encodeURIComponent(chatId)}/reply-suggestions`, { method: 'POST' });
      if (id !== request.current) return;
      if (!res.suggestions.length) {
        const silentKey = res.followUp && !res.customerMessage ? 'suggest.followUpSilent' : 'suggest.silent';
        setState({ phase: 'error', message: t(res.silent ? silentKey : 'suggest.failed') });
        return;
      }
      const ready = {
        phase: 'ready' as const,
        items: res.suggestions,
        customerMessage: res.customerMessage || '',
        followUp: Boolean(res.followUp),
      };
      cache.current.set(chatId, { ...ready, stamp: requestStamp });
      setState(ready);
    } catch (error) {
      if (id !== request.current) return;
      const reasonKey = error instanceof ApiError ? (error.body as { reasonKey?: string } | undefined)?.reasonKey : undefined;
      const translated = reasonKey ? t(reasonKey) : '';
      setState({
        phase: 'error',
        message: translated && translated !== reasonKey
          ? translated
          : error instanceof Error && error.message ? error.message : t('suggest.failed'),
      });
    }
  }, [chatId, t]);

  const close = useCallback(() => {
    request.current += 1;
    setState({ phase: 'idle' });
  }, []);

  /** Setelah pesan terkirim, saran lama tidak lagi menjawab percakapan terbaru. */
  const invalidate = useCallback(() => {
    cache.current.delete(chatId);
  }, [chatId]);

  useEffect(() => {
    close();
  }, [chatId, close]);

  const items = state.phase === 'ready' ? state.items : [];
  return { state, items, active, setActive, load, close, invalidate, open: state.phase !== 'idle' };
}

const KIND_LABEL: Record<SuggestionKind, string> = {
  recommended: 'suggest.kind.recommended',
  short: 'suggest.kind.short',
  alt: 'suggest.kind.alt',
};

export function ReplySuggestionsPanel({
  state,
  active,
  onHover,
  onPick,
  onRetry,
  onClose,
}: {
  state: State;
  active: number;
  onHover: (index: number) => void;
  onPick: (text: string) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  if (state.phase === 'idle') return null;

  return (
    <div
      id="reply-suggestions"
      className="absolute right-0 bottom-full left-0 z-20 mb-2 overflow-hidden rounded-panel border border-border bg-white shadow-[0_14px_35px_rgba(28,50,42,.12)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-3.5 py-2">
        <div className="grid min-w-0 gap-0.5">
          <strong className="text-xs text-ink">{t('suggest.title')}</strong>
          {state.phase === 'ready' && (state.customerMessage || state.followUp) ? (
            <span className="truncate text-[11px] text-muted">
              {!state.customerMessage
                ? t('suggest.followUp')
                : t(state.followUp ? 'suggest.followUpAfter' : 'suggest.answering', { text: state.customerMessage.replace(/\s+/g, ' ') })}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {state.phase === 'ready' || state.phase === 'error' ? (
            <button
              type="button"
              onClick={onRetry}
              className="cursor-pointer rounded-lg border-0 bg-transparent px-2 py-1 text-[11px] font-semibold text-green-dark hover:bg-green/8"
            >
              {t('suggest.retry')}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('suggest.close')}
            className="size-7 cursor-pointer rounded-[9px] border-0 bg-ink/6"
          >
            ×
          </button>
        </div>
      </div>

      {state.phase === 'loading' ? (
        <p role="status" className="m-0 px-3.5 py-4 text-xs text-muted">{t('suggest.loading')}</p>
      ) : null}

      {state.phase === 'error' ? (
        <p role="alert" className="m-0 px-3.5 py-4 text-xs text-danger">{state.message}</p>
      ) : null}

      {state.phase === 'ready' ? (
        <ul role="listbox" aria-label={t('suggest.title')} className="m-0 grid max-h-[300px] list-none gap-0 overflow-y-auto p-1.5">
          {state.items.map((item, index) => (
            <li key={`${item.kind}-${index}`} role="option" aria-selected={index === active}>
              <button
                type="button"
                onMouseEnter={() => onHover(index)}
                onClick={() => onPick(item.text)}
                className={cn(
                  'grid w-full cursor-pointer gap-1 rounded-[11px] border-0 bg-transparent px-2.5 py-2 text-left',
                  index === active && 'bg-green/9',
                )}
              >
                <span className="flex items-center gap-2 font-mono text-[9px] font-medium tracking-wide text-muted uppercase">
                  <span className="text-ink/45">{index + 1}</span>
                  <span className={cn(item.kind === 'recommended' && 'text-green-dark')}>{t(KIND_LABEL[item.kind])}</span>
                </span>
                <span className="text-[13px] leading-[1.45] whitespace-pre-line text-ink">{item.text}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {state.phase === 'ready' ? (
        <p className="m-0 border-t border-border px-3.5 py-1.5 font-mono text-[9px] text-[#7f8783]">{t('suggest.keys')}</p>
      ) : null}
    </div>
  );
}
