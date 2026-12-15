import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, messageFromError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { SettingCard, StatusLine } from './parts';

type Recipient = {
  value: string;
  kind: 'person' | 'group';
  valid: boolean;
  warning: string | null;
  member?: boolean | null;
  connection?: { id: string; label: string | null } | null;
};
type TeamState = { recipients: Recipient[]; max: number };
type TestResult = { results: { recipient: string; kind: string; ok: boolean; code?: string }[]; sent: number; failed: number };

/**
 * Penerima pemberitahuan serah-terima: nomor orang atau grup WhatsApp yang
 * diberi tahu saat AI meneruskan chat customer ke tim. Server mengirim `code`;
 * kalimatnya diterjemahkan di sini supaya bahasa layar tidak tercampur.
 */
export function HandoffTeamSection() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [state, setState] = useState<TeamState>({ recipients: [], max: 10 });
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const codeText = useCallback((err: unknown) => {
    const code = err instanceof ApiError ? (err.body as { code?: string } | undefined)?.code : undefined;
    const key = code ? `handoffTeam.err.${code}` : '';
    const text = key ? t(key) : '';
    return text && text !== key ? text : messageFromError(err, t('handoffTeam.err.generic'));
  }, [t]);

  const load = useCallback(async (check = false) => {
    try {
      setState(await api<TeamState>(`/v1/handoff-team${check ? '?check=true' : ''}`));
      setError('');
    } catch (err) {
      setError(codeText(err));
    } finally {
      setLoaded(true);
    }
  }, [codeText]);

  useEffect(() => { void load(); }, [load]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const recipient = String(new FormData(form).get('recipient') || '').trim();
    if (!recipient) return;
    setBusy(true); setError(''); setStatus(''); setTestResult(null);
    try {
      setState(await api<TeamState>('/v1/handoff-team', { method: 'POST', body: { recipient } }));
      form.reset();
      setStatus(t('handoffTeam.added'));
    } catch (err) {
      setError(codeText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: Recipient) {
    const ok = await confirm.confirm({
      title: t('handoffTeam.removeTitle', { value: item.value }),
      message: t('handoffTeam.removeCopy'),
      confirmLabel: t('handoffTeam.remove'),
      danger: true,
    });
    if (!ok) return;
    setError(''); setStatus(''); setTestResult(null);
    try {
      setState(await api<TeamState>(`/v1/handoff-team?recipient=${encodeURIComponent(item.value)}`, { method: 'DELETE' }));
      setStatus(t('handoffTeam.removed'));
    } catch (err) {
      setError(codeText(err));
    }
  }

  async function sendTest(recipient?: string) {
    setBusy(true); setError(''); setStatus(''); setTestResult(null);
    try {
      const result = await api<TestResult>('/v1/handoff-team/test', { method: 'POST', body: recipient ? { recipient } : {} });
      setTestResult(result);
    } catch (err) {
      setError(codeText(err));
    } finally {
      setBusy(false);
    }
  }

  async function checkGroups() {
    setChecking(true);
    await load(true);
    setChecking(false);
  }

  const hasGroup = state.recipients.some((r) => r.kind === 'group');
  const warningText = (item: Recipient) => {
    if (!item.warning) return '';
    const key = `handoffTeam.warn.${item.warning}`;
    const text = t(key, { sender: item.connection?.label || '' });
    return text === key ? '' : text;
  };

  return (
    <SettingCard
      eyebrow={t('handoffTeam.eyebrow')}
      title={t('handoffTeam.title')}
      badge={`${state.recipients.length}/${state.max}`}
      description={t('handoffTeam.intro')}
    >
      {!loaded ? <StatusLine>{t('common.loading')}</StatusLine> : null}
      {loaded && !state.recipients.length ? <StatusLine>{t('handoffTeam.empty')}</StatusLine> : null}

      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {state.recipients.map((item) => (
          <li key={item.value} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
            <div className="min-w-0">
              <p className="m-0 font-mono text-[13px] break-all">{item.value}</p>
              <p className="m-0 text-[12px] text-muted">
                {item.kind === 'group' ? t('handoffTeam.kindGroup') : t('handoffTeam.kindPerson')}
                {item.kind === 'group' && item.connection?.label ? ` · ${t('handoffTeam.sender', { sender: item.connection.label })}` : ''}
              </p>
              {warningText(item) ? <p role="alert" className="m-0 mt-1 text-[12px] text-danger">{warningText(item)}</p> : null}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={busy || !item.valid} onClick={() => void sendTest(item.value)}>{t('handoffTeam.testOne')}</Button>
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void remove(item)}>{t('handoffTeam.remove')}</Button>
            </div>
          </li>
        ))}
      </ul>

      <form onSubmit={(event) => void add(event)} className="mt-4 flex flex-wrap items-end gap-2">
        <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-[12px] text-muted">
          {t('handoffTeam.addLabel')}
          <input
            name="recipient"
            maxLength={64}
            autoComplete="off"
            placeholder={t('handoffTeam.placeholder')}
            className="rounded-xl border border-border bg-transparent px-3 py-2 text-[14px] text-ink"
          />
        </label>
        <Button type="submit" disabled={busy || state.recipients.length >= state.max}>{t('handoffTeam.add')}</Button>
      </form>
      <p className="mt-2 mb-0 text-[12px] text-muted">{t('handoffTeam.formatHelp')}</p>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy || !state.recipients.length} onClick={() => void sendTest()}>{t('handoffTeam.testAll')}</Button>
        {hasGroup ? <Button type="button" variant="outline" disabled={checking} onClick={() => void checkGroups()}>{checking ? t('handoffTeam.checking') : t('handoffTeam.check')}</Button> : null}
      </div>

      {testResult ? (
        <div className="mt-3" role="status">
          <p className="m-0 text-[13px]">{t('handoffTeam.testDone', { sent: testResult.sent, failed: testResult.failed })}</p>
          <ul className="m-0 mt-1 list-none p-0 text-[12px] text-muted">
            {testResult.results.filter((r) => !r.ok).map((r) => (
              <li key={r.recipient}>{r.recipient}: {t(`handoffTeam.err.${r.code || 'send_failed'}`)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <StatusLine>{status}</StatusLine>
      <StatusLine tone="error">{error}</StatusLine>
    </SettingCard>
  );
}
