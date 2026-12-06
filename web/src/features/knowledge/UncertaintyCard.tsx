import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useConfirm } from '@/components/ui/confirm';

type Mode = 'off' | 'on' | 'handoff';
type UncertaintyEvent = {
  id: number;
  chatId: string | null;
  topic: string;
  topicLabel: string;
  reasons: { code: string; label?: string }[];
  action: string;
  department: string | null;
  customerText: string | null;
  createdAt: string;
};

const MODES: Mode[] = ['on', 'handoff', 'off'];

type Behavior = {
  searchFirst: boolean;
  webGeneral: boolean;
  promiseGuard: boolean;
  waitUpdates: number[] | null;
  humanSilenceMinutes: number | null;
  webAvailable: boolean;
};
type BehaviorStats = { aiReplies: number; deflect: number; searchFound: number; waitUpdates: number };

/** Satu baris saklar: checkbox + label (+ isian di kanan). */
function Row({ checked, onChange, label, disabled = false, hint, children }: {
  checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; hint?: string; children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
      <label className={`flex items-center gap-2 ${disabled ? 'opacity-60' : ''}`}>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        <span>{label}</span>
      </label>
      {children}
      {hint ? <span className="text-[12px] text-muted">{hint}</span> : null}
    </div>
  );
}

function MinutesInput({ value, onCommit, label }: { value: number; onCommit: (next: number) => void; label: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  return (
    <input
      type="number" inputMode="numeric" aria-label={label} value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => { const n = Number(draft); if (Number.isInteger(n) && n !== value) onCommit(n); else setDraft(String(value)); }}
      className="w-16 rounded-lg border border-border bg-white px-2 py-1 text-[13px]"
    />
  );
}

/** Setelan "sebelum menyerahkan ke tim": cari dulu, web umum, penjaga janji, kabar tunggu, kabar staf diam. */
function BehaviorSection() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [behavior, setBehavior] = useState<Behavior | null>(null);
  const [stats, setStats] = useState<BehaviorStats | null>(null);

  const load = useCallback(async () => {
    const [settings, numbers] = await Promise.all([
      api<Behavior>('/v1/ai-behavior/settings'),
      api<BehaviorStats>('/v1/ai-behavior/stats?days=30').catch(() => null),
    ]);
    setBehavior(settings);
    setStats(numbers);
  }, []);
  useEffect(() => { void load().catch(() => {}); }, [load]);

  async function save(patch: Partial<Omit<Behavior, 'webAvailable'>>) {
    try {
      setBehavior(await api<Behavior>('/v1/ai-behavior/settings', { method: 'PUT', body: patch }));
    } catch (caught) {
      await confirm.error(caught);
    }
  }

  if (!behavior) return null;
  const wait = behavior.waitUpdates;
  return (
    <div className="mt-4 grid gap-2 border-t border-border pt-3">
      <h5 className="m-0 text-[13px] font-semibold">{t('unsure.behavior.title')}</h5>
      <Row checked={behavior.searchFirst} onChange={(next) => void save({ searchFirst: next })} label={t('unsure.behavior.searchFirst')} />
      <Row
        checked={behavior.webGeneral} onChange={(next) => void save({ webGeneral: next })} label={t('unsure.behavior.webGeneral')}
        disabled={!behavior.webAvailable} hint={behavior.webAvailable ? undefined : t('unsure.behavior.webUnavailable')}
      />
      <Row checked={behavior.promiseGuard} onChange={(next) => void save({ promiseGuard: next })} label={t('unsure.behavior.promiseGuard')} />
      <Row
        checked={wait !== null}
        onChange={(next) => void save({ waitUpdates: next ? [5, 60] : null })}
        label={t('unsure.behavior.waitUpdates')}
      >
        {wait ? (
          <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <MinutesInput value={wait[0]} label={t('unsure.behavior.waitFirst')} onCommit={(n) => void save({ waitUpdates: wait.length > 1 ? [n, wait[1]] : [n] })} />
            {wait.length > 1 ? (
              <MinutesInput value={wait[1]} label={t('unsure.behavior.waitSecond')} onCommit={(n) => void save({ waitUpdates: [wait[0], n] })} />
            ) : null}
            {t('unsure.behavior.minutes')}
          </span>
        ) : null}
      </Row>
      <Row
        checked={behavior.humanSilenceMinutes !== null}
        onChange={(next) => void save({ humanSilenceMinutes: next ? 30 : null })}
        label={t('unsure.behavior.silence')}
      >
        {behavior.humanSilenceMinutes !== null ? (
          <span className="flex items-center gap-2 text-[12px] text-muted">
            <MinutesInput value={behavior.humanSilenceMinutes} label={t('unsure.behavior.silence')} onCommit={(n) => void save({ humanSilenceMinutes: n })} />
            {t('unsure.behavior.silenceMinutes')}
          </span>
        ) : null}
      </Row>
      {stats ? (
        <p className="m-0 text-[12px] text-muted">
          {t('unsure.behavior.stats', { deflect: stats.deflect, replies: stats.aiReplies, found: stats.searchFound, waits: stats.waitUpdates })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Saklar "AI tidak menebak" + daftar kapan AI memilih tidak menebak, supaya
 * supervisor bisa melihat topik, sinyal, dan tindakannya.
 */
export function UncertaintyCard() {
  const { t, dateLocale } = useI18n();
  const confirm = useConfirm();
  const [mode, setMode] = useState<Mode | null>(null);
  const [events, setEvents] = useState<UncertaintyEvent[]>([]);

  const load = useCallback(async () => {
    const [settings, list] = await Promise.all([
      api<{ mode: Mode }>('/v1/ai-uncertainty/settings'),
      api<{ events: UncertaintyEvent[] }>('/v1/ai-uncertainty/events?limit=15').catch(() => ({ events: [] })),
    ]);
    setMode(settings.mode);
    setEvents(list.events);
  }, []);

  useEffect(() => { void load().catch(() => {}); }, [load]);

  async function change(next: Mode) {
    try {
      const data = await api<{ mode: Mode }>('/v1/ai-uncertainty/settings', { method: 'PUT', body: { mode: next } });
      setMode(data.mode);
    } catch (caught) {
      await confirm.error(caught);
    }
  }

  if (mode === null) return null;
  return (
    <div className="mb-4 rounded-panel border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h4 className="m-0 text-sm font-semibold">{t('unsure.title')}</h4>
          <p className="m-0 mt-1 text-[12px] leading-[1.55] text-muted">{t('unsure.help')}</p>
        </div>
        <select
          aria-label={t('unsure.title')}
          value={mode}
          onChange={(event) => void change(event.target.value as Mode)}
          className="rounded-lg border border-border bg-white px-3 py-2 text-[13px]"
        >
          {MODES.map((entry) => <option key={entry} value={entry}>{t(`unsure.mode.${entry}`)}</option>)}
        </select>
      </div>
      <BehaviorSection />
      {events.length ? (
        <ul className="m-0 mt-3 grid list-none gap-1.5 p-0">
          {events.map((entry) => (
            <li key={entry.id} className="rounded-lg bg-ink/[0.03] px-3 py-2 text-[12px] leading-[1.5]">
              <span className="font-semibold">{entry.topicLabel}</span>
              {' · '}{t(`unsure.action.${entry.action}`, { department: entry.department || '' })}
              {' · '}<span className="text-muted">{new Date(entry.createdAt).toLocaleString(dateLocale)}</span>
              {entry.customerText ? <div className="truncate text-muted">“{entry.customerText}”</div> : null}
            </li>
          ))}
        </ul>
      ) : <p className="m-0 mt-3 text-[12px] text-muted">{t('unsure.empty')}</p>}
    </div>
  );
}
