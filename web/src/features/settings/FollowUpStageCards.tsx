import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/input';
import { StatusLine } from './parts';
import { useDirtySection } from './dirty';

/** Sama dengan TOGGLEABLE_STAGES di src/follow-up-stage.js. */
export const FOLLOW_UP_STAGES = ['inquiry', 'summary', 'proforma', 'payment'] as const;
export type FollowUpStage = (typeof FOLLOW_UP_STAGES)[number];
export type StageToggles = Record<FollowUpStage, boolean>;

type Mode = 'ai' | 'manual';
type Slot = { hour: number; minute: number; mode: Mode; goal: string; text: string };
type Day = { slots: Slot[] };
type Plan = { stage: FollowUpStage | null; productId: string | null; days: Day[] };
type PlansResponse = {
  plans: Plan[];
  products: { id: string; name: string }[];
  goals: string[];
  limits: { maxDays: number; maxStageMessages?: number; firstHour?: number; lastHour?: number };
};

/** Satu pesan di kartu. `day` = H+n (1 = besok, dihitung dari pesan terakhir kita). */
type Message = Slot & { day: number };

/** '' = Umum (berlaku untuk semua produk). */
const GENERAL = '';
const keyOf = (stage: FollowUpStage | null, productId: string | null) => `${stage ?? '-'}|${productId ?? GENERAL}`;
const LINE = 'border-[#EAEAEA]';
const pad = (n: number) => String(n).padStart(2, '0');
const selectCls = cn('rounded-[6px] border bg-white px-2 py-1.5 text-[13px] text-ink outline-none focus:border-ink/40', LINE);

function toMessages(days: Day[]): Message[] {
  return days.flatMap((d, i) => d.slots.slice(0, 1).map((s) => ({ ...s, day: i + 1 })));
}

function toDays(messages: Message[]): Day[] {
  const sorted = [...messages].sort((a, b) => a.day - b.day);
  const last = sorted.length ? sorted[sorted.length - 1].day : 0;
  return Array.from({ length: last }, (_, i) => {
    const m = sorted.find((x) => x.day === i + 1);
    return { slots: m ? [{ hour: m.hour, minute: m.minute, mode: m.mode, goal: m.goal, text: m.text }] : [] };
  });
}

/** Hari pesan berikutnya: jeda makin panjang (H+1, H+3, H+6). */
function nextDay(messages: Message[], maxDays: number): number {
  if (!messages.length) return 1;
  const days = messages.map((m) => m.day).sort((a, b) => a - b);
  const last = days[days.length - 1];
  const gap = days.length > 1 ? last - days[days.length - 2] : last;
  return Math.min(maxDays, last + gap + 1);
}

function newMessage(day: number, goal: string): Message {
  return { day, hour: 10, minute: 0, mode: 'ai', goal, text: '' };
}

/** Jadwal awal saat supervisor mulai mengubah jadwal bawaan. */
function starterDays(stage: FollowUpStage): Day[] {
  const plan = stage === 'inquiry'
    ? [newMessage(1, 'ingatkan'), newMessage(3, 'penutup')]
    : [newMessage(1, 'ingatkan'), newMessage(2, 'keberatan'), newMessage(4, 'penutup')];
  return toDays(plan);
}

function CrossIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden className="size-3" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
    </svg>
  );
}

type Props = {
  available: FollowUpStage[];
  defaults: Partial<Record<FollowUpStage, { offsetsHours: number[] }>>;
  toggles: StageToggles;
  onToggle: (stage: FollowUpStage, on: boolean) => void;
  hasPayment: boolean;
};

/**
 * Pengaturan > Follow-up, tab Jadwal: satu kartu = satu tahap. Hanya tahap
 * yang fiturnya aktif di company ini yang tampil (availableStages dari
 * server). Disimpan lewat bar "Simpan perubahan" global, bukan tombol sendiri.
 */
export function FollowUpStageCards({ available, defaults, toggles, onToggle, hasPayment }: Props) {
  const { t } = useI18n();
  const [data, setData] = useState<PlansResponse | null>(null);
  const [saved, setSaved] = useState<Record<string, Day[]>>({});
  const [drafts, setDrafts] = useState<Record<string, Day[]>>({});
  const [scope, setScope] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    void api<PlansResponse>('/v1/follow-up/plans')
      .then((response) => {
        const map = Object.fromEntries(response.plans.map((p) => [keyOf(p.stage, p.productId), p.days]));
        setData(response);
        setSaved(map);
        setDrafts(map);
      })
      .catch(() => setLoadError(t('fu.plan.loadFailed')));
  }, [t]);

  const maxDays = data?.limits.maxDays ?? 14;
  const maxMessages = data?.limits.maxStageMessages ?? 3;
  const firstHour = data?.limits.firstHour ?? 8;
  const lastHour = data?.limits.lastHour ?? 20;
  const times = useMemo(() => {
    const out: { hour: number; minute: number }[] = [];
    for (let h = firstHour; h <= lastHour; h += 1) {
      out.push({ hour: h, minute: 0 });
      if (h < lastHour) out.push({ hour: h, minute: 30 });
    }
    return out;
  }, [firstHour, lastHour]);
  const productName = (id: string) => data?.products.find((p) => p.id === id)?.name ?? '';

  const allKeys = useMemo(() => [...new Set([...Object.keys(saved), ...Object.keys(drafts)])], [saved, drafts]);
  const same = (key: string) => JSON.stringify(drafts[key] ?? []) === JSON.stringify(saved[key] ?? []);
  const dirtyKeys = allKeys.filter((key) => !same(key));
  const legacyKeys = allKeys.filter((key) => key.startsWith('-|') && (drafts[key]?.length ?? 0) > 0);

  async function save() {
    for (const key of dirtyKeys) {
      const days = drafts[key] ?? [];
      const [stagePart, productPart] = key.split('|');
      const stage = stagePart === '-' ? null : (stagePart as FollowUpStage);
      const emptyAt = toMessages(days).findIndex((m) => m.mode === 'manual' && !m.text.trim());
      if (emptyAt >= 0) {
        throw new Error(t('fu.card.manualEmpty', { stage: stage ? t(`fu.stage.${stage}`) : t('fu.legacyTitle'), n: emptyAt + 1 }));
      }
      const result = await api<{ days: Day[] }>('/v1/follow-up/plans', {
        method: 'PUT',
        body: { stage, productId: productPart || null, days },
      });
      setSaved((current) => ({ ...current, [key]: result.days }));
      setDrafts((current) => ({ ...current, [key]: result.days }));
    }
  }
  function reset() {
    setDrafts(saved);
  }
  useDirtySection('followUpPlans', t('fu.card.sectionLabel'), dirtyKeys.length > 0, save, reset);

  if (loadError) return <StatusLine tone="error">{loadError}</StatusLine>;
  if (!data) {
    return (
      <div aria-busy="true" className="grid animate-pulse gap-3 motion-reduce:animate-none">
        {[0, 1].map((i) => <div key={i} className={cn('h-40 rounded-[12px] border bg-[#FBFBFA]', LINE)} />)}
      </div>
    );
  }

  const hidden = FOLLOW_UP_STAGES.filter((s) => !available.includes(s));

  return (
    <div className="grid gap-4">
      {available.map((stage) => {
        const product = scope[stage] ?? GENERAL;
        const key = keyOf(stage, product || null);
        const generalKey = keyOf(stage, null);
        const days = drafts[key] ?? [];
        const messages = toMessages(days);
        const custom = messages.length > 0;
        const generalCustom = (drafts[generalKey]?.length ?? 0) > 0;
        const on = toggles[stage];
        const offsets = defaults[stage]?.offsetsHours ?? [];
        const setMessages = (next: Message[]) => setDrafts((current) => ({ ...current, [key]: toDays(next) }));
        const update = (index: number, patch: Partial<Message>) =>
          setMessages(messages.map((m, i) => (i === index ? { ...m, ...patch } : m)));
        const usedDays = new Set(messages.map((m) => m.day));
        const summary = custom
          ? t('fu.card.summaryCustom', {
            count: messages.length,
            days: messages.map((m) => `H+${m.day}`).join(', '),
          })
          : t(`fu.card.default.${stage === 'inquiry' ? 'inquiry' : 'three'}`);

        return (
          <section
            key={stage}
            aria-labelledby={`fu-stage-${stage}`}
            className={cn('grid gap-3 rounded-[12px] border bg-white p-4 transition-opacity', LINE, !on && 'bg-[#FBFBFA]')}
          >
            <header className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 id={`fu-stage-${stage}`} className="m-0 text-[15px] font-semibold tracking-[-.01em] text-ink">{t(`fu.stage.${stage}`)}</h3>
                <p className="mt-1 mb-0 max-w-[62ch] text-[12px] leading-relaxed text-muted">{t(`fu.stage.${stage}Hint`)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2 pt-0.5">
                <span className="text-[12px] text-muted">{on ? t('fu.card.on') : t('fu.card.off')}</span>
                <Switch checked={on} onChange={(next) => onToggle(stage, next)} label={t('fu.card.toggle', { stage: t(`fu.stage.${stage}`) })} />
              </div>
            </header>

            <div className={cn('grid gap-3', !on && 'opacity-55')}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {data.products.length ? (
                  <label className="flex items-center gap-2 text-[12px] text-muted">
                    {t('fu.card.appliesTo')}
                    <select
                      value={product}
                      onChange={(event) => setScope((current) => ({ ...current, [stage]: event.target.value }))}
                      className={selectCls}
                    >
                      <option value={GENERAL}>{t('fu.plan.general')}</option>
                      {data.products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}{(drafts[keyOf(stage, p.id)]?.length ?? 0) > 0 ? ` · ${t('fu.card.ownSchedule')}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <span className="font-mono text-[11px] text-muted">{summary}</span>
                {!same(key) ? (
                  <span className="inline-flex items-center rounded-full bg-[#FBF3DB] px-2 py-0.5 text-[10px] font-semibold tracking-[0.05em] text-[#956400] uppercase">
                    {t('fu.plan.unsaved')}
                  </span>
                ) : null}
              </div>

              {!custom ? (
                <div className={cn('grid gap-2 rounded-[8px] border border-dashed px-3 py-3', LINE)}>
                  {product && generalCustom ? (
                    <p className="m-0 text-[12px] text-muted">{t('fu.card.followsGeneral', { name: productName(product) })}</p>
                  ) : (
                    <ol className="m-0 grid list-none gap-1.5 p-0">
                      {offsets.map((hours, i) => (
                        <li key={hours} className="flex items-baseline gap-2 text-[13px] text-ink">
                          <span className="w-16 shrink-0 font-mono text-[11px] text-muted">{t('fu.card.messageN', { n: i + 1 })}</span>
                          <span>{hours < 24 ? t('fu.card.defaultHours', { hours }) : t('fu.card.defaultDay', { day: Math.round(hours / 24) + 1 })}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDrafts((current) => ({
                        ...current,
                        [key]: product && generalCustom ? (current[generalKey] ?? []) : starterDays(stage),
                      }))}
                      className={cn('h-9 cursor-pointer rounded-[6px] border bg-white px-3 text-[13px] font-semibold text-ink transition-colors hover:border-ink/30 active:scale-[0.98] max-md:h-11', LINE)}
                    >
                      {product ? t('fu.card.customizeProduct') : t('fu.card.customize')}
                    </button>
                    <span className="text-[11px] text-muted">{product && generalCustom ? '' : t('fu.card.defaultNote')}</span>
                  </div>
                </div>
              ) : (
                <ol className="m-0 grid list-none gap-2 p-0">
                  {messages.map((m, index) => (
                    <li key={`${key}-${index}`} className={cn('grid gap-2 rounded-[8px] border bg-white p-3', LINE)}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-16 shrink-0 font-mono text-[11px] font-semibold text-ink">{t('fu.card.messageN', { n: index + 1 })}</span>
                        <select
                          aria-label={t('fu.card.day')}
                          value={m.day}
                          onChange={(event) => update(index, { day: Number(event.target.value) })}
                          className={selectCls}
                        >
                          {Array.from({ length: maxDays }, (_, i) => i + 1)
                            .filter((d) => d === m.day || !usedDays.has(d))
                            .map((d) => <option key={d} value={d}>H+{d}</option>)}
                        </select>
                        <select
                          aria-label={t('fu.plan.time')}
                          value={`${m.hour}:${m.minute}`}
                          onChange={(event) => {
                            const [hour, minute] = event.target.value.split(':').map(Number);
                            update(index, { hour, minute });
                          }}
                          className={selectCls}
                        >
                          {times.map((tm) => (
                            <option key={`${tm.hour}:${tm.minute}`} value={`${tm.hour}:${tm.minute}`}>{pad(tm.hour)}.{pad(tm.minute)}</option>
                          ))}
                        </select>
                        <div className={cn('inline-grid grid-cols-2 rounded-[6px] border p-0.5 text-[12px]', LINE)}>
                          {(['ai', 'manual'] as Mode[]).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              aria-pressed={m.mode === mode}
                              // Arahan untuk AI bukan pesan untuk customer: kalau
                              // dibawa ke mode tulis sendiri, ia terkirim apa adanya.
                              onClick={() => m.mode !== mode && update(index, { mode, text: '' })}
                              className={cn('cursor-pointer rounded-[4px] px-2 py-1 font-medium whitespace-nowrap transition-colors', m.mode === mode ? 'bg-[#F0EFEC] text-ink' : 'text-muted hover:text-ink')}
                            >
                              {t(mode === 'ai' ? 'fu.plan.modeAi' : 'fu.plan.modeManual')}
                            </button>
                          ))}
                        </div>
                        {m.mode === 'ai' ? (
                          <select
                            aria-label={t('fu.plan.goal')}
                            value={m.goal}
                            onChange={(event) => update(index, { goal: event.target.value })}
                            className={selectCls}
                          >
                            {data.goals.map((goal) => <option key={goal} value={goal}>{t(`fu.goal.${goal}`)}</option>)}
                          </select>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setMessages(messages.filter((_, i) => i !== index))}
                          aria-label={t('fu.card.removeMessage', { n: index + 1 })}
                          className="ml-auto cursor-pointer rounded-[4px] p-1.5 text-muted hover:bg-[#F7F6F3] hover:text-ink"
                        >
                          <CrossIcon />
                        </button>
                      </div>
                      <Textarea
                        aria-label={m.mode === 'ai' ? t('fu.plan.note') : t('fu.plan.text')}
                        placeholder={m.mode === 'ai' ? t('fu.plan.notePlaceholder') : t('fu.card.textPlaceholder')}
                        maxLength={600}
                        value={m.text}
                        onChange={(event) => update(index, { text: event.target.value })}
                        className={cn('min-h-12 rounded-[6px] bg-white px-2 py-1.5 text-[12px] leading-relaxed focus:ring-0', LINE)}
                      />
                      {m.mode === 'manual' ? <small className="text-[11px] text-muted">{t('fu.plan.textHint')}</small> : null}
                    </li>
                  ))}
                </ol>
              )}

              {custom ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {messages.length < maxMessages ? (
                    <button
                      type="button"
                      onClick={() => {
                        // Penutup sopan tetap di pesan terakhir: pesan yang
                        // tadinya penutup jadi pesan bernilai (manfaat).
                        const closing = messages.some((m) => m.goal === 'penutup');
                        setMessages([
                          ...messages.map((m) => (m.goal === 'penutup' ? { ...m, goal: 'manfaat' } : m)),
                          newMessage(nextDay(messages, maxDays), closing ? 'penutup' : 'ingatkan'),
                        ]);
                      }}
                      className={cn('h-9 cursor-pointer rounded-[6px] border border-dashed bg-transparent px-3 text-[13px] text-ink transition-colors hover:border-ink/30 max-md:h-11', LINE)}
                    >
                      {t('fu.card.addMessage')}
                    </button>
                  ) : (
                    <span className="text-[11px] text-muted">{t('fu.card.maxReached', { max: maxMessages })}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    className="cursor-pointer bg-transparent text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline"
                  >
                    {product ? t('fu.card.backToGeneral') : t('fu.card.backToDefault')}
                  </button>
                  <span className="text-[11px] text-muted">{t('fu.card.gapHint', { from: pad(firstHour), to: pad(lastHour) })}</span>
                </div>
              ) : null}
            </div>
          </section>
        );
      })}

      {hidden.length ? (
        <p className="m-0 text-[11px] text-muted">
          {t('fu.card.hiddenStages', {
            list: hidden.map((s) => `${t(`fu.stage.${s}`)} (${t(`fu.card.feature.${s}`)})`).join('; '),
          })}
        </p>
      ) : null}
      <p className="m-0 text-[11px] text-muted">{hasPayment ? t('fu.stagesAlwaysPayment') : t('fu.stagesAlways')}</p>

      {legacyKeys.length ? (
        <div className={cn('flex flex-wrap items-center gap-3 rounded-[8px] border bg-[#FBF3DB]/50 px-3 py-2', LINE)}>
          <p className="m-0 flex-1 text-[12px] text-ink">{t('fu.legacyNotice', { count: legacyKeys.length })}</p>
          <button
            type="button"
            onClick={() => setDrafts((current) => ({ ...current, ...Object.fromEntries(legacyKeys.map((k) => [k, []])) }))}
            className="cursor-pointer bg-transparent text-[12px] font-semibold text-ink underline-offset-2 hover:underline"
          >
            {t('fu.legacyRemove')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
