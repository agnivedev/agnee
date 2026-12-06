import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { numberStatusKey } from './connection-status';
import type { InboxNumber } from './types';

/**
 * Tab nomor WhatsApp di atas daftar percakapan: satu baris yang bisa digeser,
 * bukan wrap. Wrap membuat tinggi header ikut bertambah per nomor dan
 * mendorong daftar chat ke bawah. Tepi yang masih menyimpan chip memudar
 * (utility `chip-scroller`), dan chip terpilih selalu digeser masuk layar.
 */
export function NumberTabs({
  numbers,
  value,
  onChange,
}: {
  numbers: InboxNumber[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const { t } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ start: false, end: false });

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => {
      const max = element.scrollWidth - element.clientWidth;
      setMore({ start: element.scrollLeft > 2, end: element.scrollLeft < max - 2 });
    };
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [numbers]);

  useEffect(() => {
    scroller.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value]);

  return (
    <div
      ref={scroller}
      role="tablist"
      aria-label={t('inbox.numbers')}
      data-more-start={more.start || undefined}
      data-more-end={more.end || undefined}
      className="chip-scroller mb-2.5 min-w-0 gap-1.5"
    >
      {[{ id: null, label: t('inbox.allNumbers'), phase: 'ready' }, ...numbers].map((number) => {
        const selected = value === number.id;
        return (
          <button
            key={number.id ?? 'all'}
            type="button"
            role="tab"
            title={number.id ? `${number.label}: ${t(numberStatusKey(number))}` : number.label}
            aria-selected={selected}
            onClick={() => onChange(number.id)}
            className={cn(
              'flex max-w-[13rem] shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] border px-[11px] py-[6px] text-xs transition-colors',
              selected
                ? 'border-ink bg-ink text-white'
                : 'border-border bg-transparent text-muted hover:border-ink/25 hover:text-ink',
            )}
          >
            {number.id ? (
              <span
                aria-hidden="true"
                className={cn('size-1.5 shrink-0 rounded-full', number.phase === 'ready' ? 'bg-green' : number.lowMemory ? 'bg-[#d59b34]' : 'bg-muted/50')}
              />
            ) : null}
            <span className="min-w-0 truncate">{number.label}</span>
          </button>
        );
      })}
    </div>
  );
}
