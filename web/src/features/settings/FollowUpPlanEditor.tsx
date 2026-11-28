import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { useConfirm } from '@/components/ui/confirm';
import { StatusLine } from './parts';

type Mode = 'ai' | 'manual';
type Slot = { hour: number; minute: number; mode: Mode; goal: string; text: string };
type Day = { slots: Slot[] };
type PlansResponse = {
  plans: { productId: string | null; days: Day[] }[];
  products: { id: string; name: string }[];
  goals: string[];
  limits: { maxDays: number; maxSlots: number };
};

/** Kunci peta draf: '' = jadwal umum. */
const GENERAL = '';

/** Garis 1px hangat, satu nilai untuk semua kartu dan pembatas di editor ini. */
const LINE = 'border-[#EAEAEA]';

/** Tab produk: teks dengan garis bawah, tanpa kotak. */
const productTab = (active: boolean) =>
  cn(
    '-mb-px flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 bg-transparent px-0.5 pb-2 text-[13px] whitespace-nowrap transition-colors',
    active ? 'border-ink font-semibold text-ink' : 'border-transparent text-muted hover:text-ink',
  );

/** Tab hari: chip kecil bersudut 6px, aktif = isi gelap. */
const dayTab = (active: boolean) =>
  cn(
    'flex shrink-0 cursor-pointer items-baseline gap-1 rounded-[6px] border px-2.5 py-1 font-mono text-[12px] whitespace-nowrap transition-colors',
    active ? 'border-ink bg-ink text-white' : cn(LINE, 'bg-white text-ink hover:border-ink/30'),
  );

/** Lencana pastel: huruf kecil kapital, spasi lebar. */
const unsavedBadge =
  'inline-flex items-center rounded-full bg-[#FBF3DB] px-2 py-0.5 text-[10px] font-semibold tracking-[0.05em] text-[#956400] uppercase';

const compactSelect = cn('rounded-[6px] border bg-white px-2 py-1 text-[12px] text-ink outline-none focus:border-ink/40', LINE);

function CrossIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden className="size-3" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
      <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
    </svg>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

function newSlot(previous?: Slot): Slot {
  // Kiriman berikutnya 4 jam setelah yang terakhir, supaya tidak beruntun.
  const hour = previous ? Math.min(20, previous.hour + 4) : 10;
  return { hour, minute: 0, mode: 'ai', goal: 'ingatkan', text: '' };
}

export function FollowUpPlanEditor() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [data, setData] = useState<PlansResponse | null>(null);
  const [saved, setSaved] = useState<Record<string, Day[]>>({});
  const [drafts, setDrafts] = useState<Record<string, Day[]>>({});
  const [product, setProduct] = useState(GENERAL);
  const [dayIdx, setDayIdx] = useState(0);
  const [aiDays, setAiDays] = useState(3);
  const [aiPerDay, setAiPerDay] = useState(1);
  const [busy, setBusy] = useState<'' | 'save' | 'ai'>('');
  const [status, setStatus] = useState<{ text: string; tone: 'muted' | 'error' } | null>(null);

  useEffect(() => {
    void api<PlansResponse>('/v1/follow-up/plans')
      .then((response) => {
        const map = Object.fromEntries(response.plans.map((p) => [p.productId ?? GENERAL, p.days]));
        setData(response);
        setSaved(map);
        setDrafts(map);
      })
      .catch(() => setStatus({ text: t('fu.plan.loadFailed'), tone: 'error' }));
  }, [t]);

  const days = drafts[product] ?? [];
  const day = days[dayIdx];
  const maxDays = data?.limits.maxDays ?? 14;
  const maxSlots = data?.limits.maxSlots ?? 3;
  const tabs = useMemo(
    () => [{ id: GENERAL, name: t('fu.plan.general') }, ...(data?.products ?? [])],
    [data, t],
  );
  const productName = tabs.find((tab) => tab.id === product)?.name ?? '';
  const dirty = (key: string) => JSON.stringify(drafts[key] ?? []) !== JSON.stringify(saved[key] ?? []);

  function setDays(next: Day[]) {
    setDrafts((current) => ({ ...current, [product]: next }));
    setStatus(null);
  }
  function updateSlot(index: number, patch: Partial<Slot>) {
    setDays(days.map((d, i) => (i === dayIdx ? { slots: d.slots.map((s, j) => (j === index ? { ...s, ...patch } : s)) } : d)));
  }
  function addDay() {
    setDays([...days, { slots: [newSlot()] }]);
    setDayIdx(days.length);
  }
  function removeDay() {
    setDays(days.filter((_, i) => i !== dayIdx));
    setDayIdx(Math.max(0, dayIdx - 1));
  }
  function addSlot() {
    if (!day) return;
    setDays(days.map((d, i) => (i === dayIdx ? { slots: [...d.slots, newSlot(d.slots[d.slots.length - 1])] } : d)));
  }
  function removeSlot(index: number) {
    setDays(days.map((d, i) => (i === dayIdx ? { slots: d.slots.filter((_, j) => j !== index) } : d)));
  }
  function selectProduct(id: string) {
    setProduct(id);
    setDayIdx(0);
    setStatus(null);
  }

  async function save() {
    const emptyManual = days.findIndex((d) => d.slots.some((s) => s.mode === 'manual' && !s.text.trim()));
    if (emptyManual >= 0) {
      setDayIdx(emptyManual);
      setStatus({ text: t('fu.plan.manualEmpty', { day: emptyManual + 1 }), tone: 'error' });
      return;
    }
    setBusy('save');
    try {
      const result = await api<{ days: Day[] }>('/v1/follow-up/plans', {
        method: 'PUT',
        body: { productId: product || null, days },
      });
      setSaved((current) => ({ ...current, [product]: result.days }));
      setDrafts((current) => ({ ...current, [product]: result.days }));
      setDayIdx((current) => Math.min(current, Math.max(0, result.days.length - 1)));
      setStatus({ text: t('fu.plan.saved'), tone: 'muted' });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : String(error), tone: 'error' });
    } finally {
      setBusy('');
    }
  }

  async function aiFill() {
    if (days.length) {
      const ok = await confirm.confirm({
        title: t('fu.plan.aiReplaceTitle', { name: productName }),
        message: t('fu.plan.aiReplaceCopy'),
        confirmLabel: t('fu.plan.aiReplaceYes'),
      });
      if (!ok) return;
    }
    setBusy('ai');
    setStatus(null);
    try {
      const result = await api<{ days: Day[] }>('/v1/follow-up/plans/ai-fill', {
        method: 'POST',
        body: { productId: product || null, dayCount: aiDays, perDay: aiPerDay },
      });
      setDays(result.days);
      setDayIdx(0);
      setStatus({ text: t('fu.plan.aiFilled'), tone: 'muted' });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : String(error), tone: 'error' });
    } finally {
      setBusy('');
    }
  }

  if (!data) {
    if (status?.tone === 'error') return <StatusLine tone="error">{status.text}</StatusLine>;
    // Kerangka seukuran editor, supaya kartu tidak melompat saat data datang.
    return (
      <div aria-busy="true" className="grid animate-pulse gap-4 motion-reduce:animate-none">
        <div className="h-3 w-3/4 rounded bg-ink/[.06]" />
        <div className={cn('flex gap-5 border-b pb-2', LINE)}>
          {[56, 72, 96].map((w) => <div key={w} className="h-3.5 rounded bg-ink/[.06]" style={{ width: w }} />)}
        </div>
        <div className={cn('grid gap-3 rounded-[12px] border bg-[#FBFBFA] p-4 md:grid-cols-3', LINE)}>
          {[0, 1].map((i) => <div key={i} className={cn('h-40 rounded-[8px] border bg-white', LINE)} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <p className="m-0 max-w-prose text-[12px] leading-relaxed text-muted">{t('fu.plan.intro')}</p>

      <div role="tablist" aria-label={t('fu.plan.productsLabel')} className={cn('flex gap-5 overflow-x-auto border-b [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', LINE)}>
        {tabs.map((tab) => (
          <button key={tab.id || 'general'} type="button" role="tab" aria-selected={product === tab.id} onClick={() => selectProduct(tab.id)} className={productTab(product === tab.id)}>
            {tab.name}
            {(drafts[tab.id]?.length ?? 0) > 0 ? <span className="font-mono text-[11px] font-normal text-muted">{drafts[tab.id].length}h</span> : null}
            {dirty(tab.id) ? <span title={t('fu.plan.unsaved')} className="size-1.5 rounded-full bg-[#956400]" /> : null}
          </button>
        ))}
      </div>

      <div className={cn('rounded-[12px] border bg-[#FBFBFA] p-4', LINE)}>
        {days.length ? (
        <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label={t('fu.plan.daysLabel')}>
          {days.map((d, i) => (
            <button key={i} type="button" role="tab" aria-selected={dayIdx === i} onClick={() => setDayIdx(i)} className={dayTab(dayIdx === i)}>
              H+{i + 1}
              <span className={cn('text-[10px]', dayIdx === i ? 'text-white/60' : 'text-muted')}>{d.slots.length}x</span>
            </button>
          ))}
          {days.length < maxDays ? (
            <button type="button" onClick={addDay} className={cn('shrink-0 cursor-pointer rounded-[6px] border border-dashed bg-transparent px-2.5 py-1 text-[12px] text-muted hover:text-ink', LINE)}>
              {t('fu.plan.addDay')}
            </button>
          ) : null}
          {dirty(product) ? <span className={cn(unsavedBadge, 'ml-auto shrink-0')}>{t('fu.plan.unsaved')}</span> : null}
        </div>
        ) : null}

        {!day ? (
          <div className="grid justify-items-start gap-3 py-2 animate-rise motion-reduce:animate-none">
            {/* Tiga titik di satu garis waktu: H+1, H+2, H+3 yang belum diisi. */}
            <svg viewBox="0 0 120 20" aria-hidden className="h-5 w-[120px] text-ink/25" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M6 10h108" strokeDasharray="3 4" />
              <circle cx="10" cy="10" r="4" fill="#FBFBFA" />
              <circle cx="60" cy="10" r="4" fill="#FBFBFA" />
              <circle cx="110" cy="10" r="4" fill="#FBFBFA" />
            </svg>
            <p className="m-0 max-w-[52ch] text-[13px] leading-relaxed text-muted">{t('fu.plan.empty', { name: productName })}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={addDay} className={cn('h-9 cursor-pointer rounded-[6px] border bg-white px-3 text-[13px] font-semibold text-ink transition-colors hover:border-ink/30 active:scale-[0.98] max-md:h-11', LINE)}>
                {t('fu.plan.addDay')}
              </button>
              <button type="button" onClick={() => void aiFill()} disabled={busy !== ''} className="h-9 cursor-pointer rounded-[6px] bg-ink px-3 text-[13px] font-semibold text-white transition-colors hover:bg-ink-soft active:scale-[0.98] disabled:opacity-40 max-md:h-11">
                {busy === 'ai' ? t('fu.plan.aiFilling') : t('fu.plan.aiFill')}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {day.slots.map((slot, index) => (
              <div
                // Kunci ikut produk dan hari: ganti hari = kartu masuk ulang berurutan.
                key={`${product}-${dayIdx}-${index}`}
                style={{ animationDelay: `${index * 70}ms` }}
                className={cn('grid min-w-0 animate-rise content-start gap-2.5 rounded-[8px] border bg-white p-3 transition-shadow hover:shadow-[0_2px_8px_rgba(0,0,0,0.04)] motion-reduce:animate-none', LINE)}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <input
                    type="time"
                    aria-label={t('fu.plan.time')}
                    value={`${pad(slot.hour)}:${pad(slot.minute)}`}
                    onChange={(event) => {
                      const [h, m] = event.target.value.split(':').map(Number);
                      if (Number.isFinite(h)) updateSlot(index, { hour: h, minute: m || 0 });
                    }}
                    className="w-[5.5rem] border-0 bg-transparent p-0 font-mono text-[15px] font-semibold text-ink outline-none"
                  />
                  <button type="button" onClick={() => removeSlot(index)} aria-label={t('fu.plan.removeSlot')} className="ml-auto cursor-pointer rounded-[4px] p-1 text-muted hover:bg-[#F7F6F3] hover:text-ink">
                    <CrossIcon />
                  </button>
                </div>
                <div className={cn('grid grid-cols-2 rounded-[6px] border p-0.5 text-[11px]', LINE)}>
                  {(['ai', 'manual'] as Mode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={slot.mode === mode}
                      // Arahan untuk AI bukan pesan untuk customer: kalau
                      // dibawa ke mode tulis sendiri, ia terkirim apa adanya.
                      onClick={() => slot.mode !== mode && updateSlot(index, { mode, text: '' })}
                      className={cn('cursor-pointer rounded-[4px] px-2 py-1 font-medium whitespace-nowrap transition-colors', slot.mode === mode ? 'bg-[#F7F6F3] text-ink' : 'text-muted hover:text-ink')}
                    >
                      {t(mode === 'ai' ? 'fu.plan.modeAi' : 'fu.plan.modeManual')}
                    </button>
                  ))}
                </div>
                {slot.mode === 'ai' ? (
                  <>
                    <select
                      aria-label={t('fu.plan.goal')}
                      value={slot.goal}
                      onChange={(event) => updateSlot(index, { goal: event.target.value })}
                      className={cn(compactSelect, 'w-full py-1.5 text-[13px]')}
                    >
                      {data.goals.map((goal) => (
                        <option key={goal} value={goal}>{t(`fu.goal.${goal}`)}</option>
                      ))}
                    </select>
                    <Textarea
                      aria-label={t('fu.plan.note')}
                      placeholder={t('fu.plan.notePlaceholder')}
                      maxLength={600}
                      value={slot.text}
                      onChange={(event) => updateSlot(index, { text: event.target.value })}
                      className={cn('min-h-14 rounded-[6px] bg-white px-2 py-1.5 text-[12px] leading-relaxed focus:ring-0', LINE)}
                    />
                  </>
                ) : (
                  <>
                    <Textarea
                      aria-label={t('fu.plan.text')}
                      maxLength={600}
                      value={slot.text}
                      onChange={(event) => updateSlot(index, { text: event.target.value })}
                      className={cn('min-h-[5.5rem] rounded-[6px] bg-white px-2 py-1.5 text-[12px] leading-relaxed focus:ring-0', LINE)}
                    />
                    <small className="text-[11px] text-muted">{t('fu.plan.textHint')}</small>
                  </>
                )}
              </div>
            ))}
            {day.slots.length === 0 ? <p className="m-0 self-center text-[13px] text-muted">{t('fu.plan.noSlots')}</p> : null}
            {day.slots.length < maxSlots ? (
              <button type="button" onClick={addSlot} className={cn('min-h-16 cursor-pointer rounded-[8px] border border-dashed bg-transparent text-[12px] text-muted transition-colors hover:border-ink/30 hover:text-ink', LINE)}>
                {t('fu.plan.addSlot')}
              </button>
            ) : null}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button size="sm" className="rounded-[6px] hover:translate-y-0 active:scale-[0.98]" onClick={() => void save()} disabled={busy !== '' || !dirty(product)}>
          {t('fu.plan.save')}
        </Button>
        {day ? (
          <button type="button" onClick={removeDay} disabled={busy !== ''} className="cursor-pointer bg-transparent text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-40">
            {t('fu.plan.removeDay')}
          </button>
        ) : null}
        <span className={cn('hidden h-4 w-px border-l sm:block', LINE)} aria-hidden />
        <label className="flex items-center gap-1.5 text-[12px] text-muted">
          {t('fu.plan.aiDays')}
          <select value={aiDays} onChange={(event) => setAiDays(Number(event.target.value))} className={compactSelect}>
            {[1, 2, 3, 5, 7, 10, 14].filter((n) => n <= maxDays).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[12px] text-muted">
          {t('fu.plan.aiPerDay')}
          <select value={aiPerDay} onChange={(event) => setAiPerDay(Number(event.target.value))} className={compactSelect}>
            {Array.from({ length: maxSlots }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {days.length ? (
          <button type="button" onClick={() => void aiFill()} disabled={busy !== ''} className={cn('h-9 cursor-pointer rounded-[6px] border bg-white px-3 text-[13px] font-semibold text-ink transition-colors hover:border-ink/30 active:scale-[0.98] disabled:opacity-40 max-md:h-11', LINE)}>
            {busy === 'ai' ? t('fu.plan.aiFilling') : t('fu.plan.aiFill')}
          </button>
        ) : null}
        <StatusLine tone={status?.tone}>{status?.text}</StatusLine>
      </div>
    </div>
  );
}
