import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, messageFromError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Switch } from '@/components/ui/switch';
import { SecretField, SettingCard, StatusLine, TextField } from './parts';

type Text2 = { id: string; en: string } | null;

type InstallField = {
  key: string;
  type: 'string' | 'secret' | 'host';
  label: Text2;
  required: boolean;
  secret: boolean;
  filled: boolean;
  value: string;
};

type Install = {
  id: string;
  integrationId: string;
  version: string;
  name: string;
  label: Text2;
  description: Text2;
  vendor: string | null;
  hosts: string[];
  tools: { name: string; effect: string; description: string }[];
  data: { key: string; type: string; currency: string | null; label: Text2 }[];
  fields: InstallField[];
  status: 'pending' | 'connected' | 'error';
  enabled: boolean;
  lastCheckedAt: string | null;
  lastErrorCode: string | null;
  lastErrorAt: string | null;
  digest: string;
  hasIcon: boolean;
  inUse: boolean;
};

type Listing = {
  contract: { mode: 'off' | 'shadow' | 'on'; active: boolean };
  canInstall: boolean;
  installs: Install[];
};

type CheckResult = {
  ok: boolean;
  package?: { integrationId: string; name: string; version: string; digest: string; hosts: string[]; tools: string[]; fixtures: number };
  errors?: string[];
  warnings?: string[];
};

const ERROR_CODES = new Set([
  'timeout', 'network', 'dns', 'host_blocked', 'redirect', 'too_large', 'bad_response', 'rate_limited',
  'auth_failed', 'no_context', 'unexpected_response', 'no_test',
]);

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error || new Error('read'));
    reader.readAsDataURL(file);
  });
}

/**
 * Pasang integrasi: paket zip deklaratif (docs/KONTRAK-INTEGRASI.md) per company.
 * Tim Agnive mengunggah paket setelah review; supervisor mengisi kredensial,
 * menguji koneksi, menyalakan, dan mencabut. Nilai rahasia tidak pernah
 * dikirim balik oleh server, jadi kolomnya hanya menandai "tersimpan".
 */
export function InstalledIntegrationsSection() {
  const { t, locale, dateLocale } = useI18n();
  const confirm = useConfirm();
  const [state, setState] = useState<Listing | null>(null);
  const [loadError, setLoadError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setState(await api<Listing>('/v1/integrations/installed'));
      setLoadError('');
    } catch (error) {
      setLoadError(messageFromError(error, t('installs.loadFailed')));
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const text = (value: Text2, fallback = '') => (value ? (locale === 'en' ? value.en || value.id : value.id) : fallback);
  const errorLabel = (code: string | null) => {
    if (!code) return '';
    if (ERROR_CODES.has(code)) return t(`installs.err.${code}`);
    if (code === 'http_401' || code === 'http_403') return t('installs.err.auth_failed');
    if (/^http_\d{3}$/.test(code)) return t('installs.err.http', { status: code.slice(5) });
    return t('installs.err.other', { code });
  };
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(dateLocale) : '');

  async function upload(onlyCheck: boolean) {
    if (!file) return;
    setUploading(true);
    setUploadStatus(onlyCheck ? t('installs.checking') : t('installs.installing'));
    setCheck(null);
    try {
      const zipBase64 = await readBase64(file);
      const out = await api<CheckResult & { install?: Install; replaced?: boolean }>('/v1/integrations/installed', {
        method: 'POST',
        body: { zipBase64, check: onlyCheck },
      });
      setCheck(out);
      if (onlyCheck) {
        setUploadStatus(t('installs.checkPassed'));
      } else {
        setUploadStatus(out.replaced ? t('installs.updated') : t('installs.installed'));
        setFile(null);
        if (fileInput.current) fileInput.current.value = '';
        await load();
      }
    } catch (error) {
      const data = error instanceof ApiError ? (error.body as CheckResult | undefined) : undefined;
      setCheck(data?.errors ? { ok: false, errors: data.errors, warnings: data.warnings } : null);
      setUploadStatus(messageFromError(error, t('installs.uploadFailed')));
    } finally {
      setUploading(false);
    }
  }

  const contract = state?.contract;
  const contractNote = !contract ? '' : !contract.active
    ? t('installs.contractOff')
    : contract.mode === 'shadow' ? t('installs.contractShadow') : t('installs.contractOn');

  return (
    <SettingCard id="installedIntegrations" eyebrow={t('installs.eyebrow')} title={t('installs.title')} description={t('installs.copy')}>
      {loadError ? <StatusLine tone="error">{loadError}</StatusLine> : null}
      {contractNote ? (
        <p className="mt-0 mb-4 rounded-xl border border-border bg-white/40 px-3 py-2 text-[12px] leading-[1.5] text-muted">{contractNote}</p>
      ) : null}

      {state?.canInstall ? (
        <div className="mb-4 rounded-xl border border-dashed border-ink/20 bg-white/40 p-4">
          <h3 className="m-0 mb-1 text-[15px]">{t('installs.uploadTitle')}</h3>
          <p className="m-0 mb-3 text-[12px] leading-[1.5] text-muted">{t('installs.uploadCopy')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInput}
              type="file"
              accept=".zip,application/zip"
              aria-label={t('installs.chooseZip')}
              className="max-w-full text-[13px]"
              onChange={(event) => { setFile(event.target.files?.[0] ?? null); setCheck(null); setUploadStatus(''); }}
            />
            <Button size="sm" variant="outline" disabled={!file || uploading} onClick={() => void upload(true)}>
              {t('installs.check')}
            </Button>
            <Button size="sm" disabled={!file || uploading} onClick={() => void upload(false)}>
              {t('installs.install')}
            </Button>
          </div>
          <div className="mt-2">
            <StatusLine tone={check && !check.ok ? 'error' : 'muted'}>{uploadStatus}</StatusLine>
          </div>
          {check?.package ? (
            <p className="m-0 mt-2 font-mono text-[11px] leading-[1.6] text-muted">
              {check.package.name} v{check.package.version} · sha256 {check.package.digest} · {check.package.hosts.join(', ')} ·{' '}
              {t('installs.toolCount', { count: check.package.tools.length })} · {t('installs.fixtureCount', { count: check.package.fixtures })}
            </p>
          ) : null}
          {check?.errors?.length ? (
            <ul className="m-0 mt-2 grid gap-1 pl-4 text-[12px] leading-[1.5] text-danger">
              {check.errors.map((line) => <li key={line}>{line}</li>)}
            </ul>
          ) : null}
          {check?.warnings?.length ? (
            <ul className="m-0 mt-2 grid gap-1 pl-4 text-[12px] leading-[1.5] text-muted">
              {check.warnings.map((line) => <li key={line}>{line}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}

      {state && !state.installs.length ? (
        <p className="m-0 text-[13px] leading-[1.6] text-muted">
          {state.canInstall ? t('installs.emptyAdmin') : t('installs.empty')}
        </p>
      ) : null}

      <div className="grid gap-4">
        {state?.installs.map((install) => (
          <InstallCard
            key={install.id}
            install={install}
            text={text}
            errorLabel={errorLabel}
            when={when}
            onChanged={(next) => setState((current) => current && {
              ...current,
              installs: next ? current.installs.map((row) => (row.id === next.id ? next : row)) : current.installs.filter((row) => row.id !== install.id),
            })}
            confirm={confirm}
          />
        ))}
      </div>
    </SettingCard>
  );
}

function InstallCard({
  install,
  text,
  errorLabel,
  when,
  onChanged,
  confirm,
}: {
  install: Install;
  text: (value: Text2, fallback?: string) => string;
  errorLabel: (code: string | null) => string;
  when: (iso: string | null) => string;
  onChanged: (next: Install | null) => void;
  confirm: ReturnType<typeof useConfirm>;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [statusTone, setStatusTone] = useState<'muted' | 'error'>('muted');

  const statusLabel = install.status === 'connected'
    ? t('installs.status.connected')
    : install.status === 'error' ? t('installs.status.error') : t('installs.status.pending');

  async function saveCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const credentials: Record<string, string> = {};
    for (const field of install.fields) {
      const value = String(form.get(field.key) ?? '').trim();
      // Rahasia kosong = tetap pakai yang tersimpan; server yang memutuskan.
      if (field.secret && !value) continue;
      credentials[field.key] = value;
    }
    setBusy(true);
    setStatusTone('muted');
    setStatus(t('installs.testing'));
    try {
      const out = await api<{ ok: boolean; kode: string | null; install: Install }>(`/v1/integrations/installed/${install.id}/credentials`, {
        method: 'PUT',
        body: { credentials },
      });
      onChanged(out.install);
      setStatusTone(out.ok ? 'muted' : 'error');
      setStatus(out.ok ? t('installs.testPassed') : t('installs.testFailed', { reason: errorLabel(out.kode) }));
      // Rahasia yang baru diketik tidak dibiarkan di layar; server sudah menyimpannya.
      for (const field of install.fields) {
        const input = element.elements.namedItem(field.key);
        if (field.secret && input instanceof HTMLInputElement) input.value = '';
      }
    } catch (error) {
      setStatusTone('error');
      setStatus(messageFromError(error, t('installs.saveFailed')));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(next: boolean) {
    try {
      const out = await api<{ install: Install }>(`/v1/integrations/installed/${install.id}/enabled`, { method: 'PUT', body: { enabled: next } });
      onChanged(out.install);
    } catch (error) {
      await confirm.error(error);
    }
  }

  async function remove() {
    const ok = await confirm.confirm({
      title: t('installs.removeTitle', { name: text(install.label, install.name) }),
      message: t('installs.removeCopy'),
      confirmLabel: t('installs.remove'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/v1/integrations/installed/${install.id}`, { method: 'DELETE' });
      onChanged(null);
    } catch (error) {
      await confirm.error(error);
    }
  }

  return (
    <article className="rounded-xl border border-border bg-white/40 p-4">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {install.hasIcon ? (
            <img src={`/v1/integrations/installed/${install.id}/icon`} alt="" className="size-9 shrink-0 rounded-[10px] border border-border bg-white" />
          ) : null}
          <div className="min-w-0">
            <h3 className="m-0 truncate text-[15px]">{text(install.label, install.name)}</h3>
            <small className="font-mono text-[11px] text-muted">
              {[install.vendor, `v${install.version}`, `sha256 ${install.digest}`].filter(Boolean).join(' · ')}
            </small>
          </div>
        </div>
        <span className="flex flex-wrap gap-1.5">
          {install.inUse ? (
            <span className="rounded-full bg-green/14 px-2.5 py-1 font-mono text-[10px] font-semibold text-green-dark">{t('installs.inUse')}</span>
          ) : null}
          <span className={install.status === 'error'
            ? 'rounded-full bg-danger/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-danger'
            : 'rounded-full bg-ink/8 px-2.5 py-1 font-mono text-[10px] font-semibold'}
          >
            {statusLabel}
          </span>
        </span>
      </div>

      {install.description ? <p className="m-0 mb-3 text-[12px] leading-[1.5] text-muted">{text(install.description)}</p> : null}

      {install.data.length ? (
        <div className="mb-3 flex flex-wrap gap-1.5" aria-label={t('installs.dataLabel')}>
          {install.data.map((item) => (
            <span key={item.key} className="rounded-full border border-border bg-white/70 px-2.5 py-1 text-[11px]">
              {text(item.label, item.key)}{item.currency ? ` (${item.currency})` : ''}
            </span>
          ))}
        </div>
      ) : null}
      <p className="m-0 mb-3 text-[11px] leading-[1.5] text-muted">
        {t('installs.hosts', { hosts: install.hosts.join(', ') })}
      </p>

      <form onSubmit={saveCredentials} autoComplete="off">
        <div className="grid gap-4 md:grid-cols-2">
          {install.fields.map((field) => {
            const label = text(field.label, field.key);
            return field.secret ? (
              <SecretField
                key={field.key}
                label={label}
                name={field.key}
                maxLength={2000}
                required={field.required && !field.filled}
                placeholder={field.filled ? t('installs.secretKept') : ''}
                hint={field.filled ? t('installs.secretHint') : undefined}
              />
            ) : (
              <TextField
                key={field.key}
                label={label}
                name={field.key}
                maxLength={2000}
                required={field.required}
                defaultValue={field.value}
                placeholder={field.type === 'host' ? 'api.vendor.co.id' : ''}
              />
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={busy}>
            {install.fields.length ? t('installs.saveAndTest') : t('installs.test')}
          </Button>
          <StatusLine tone={statusTone}>{status}</StatusLine>
        </div>
      </form>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <span className="grid gap-0.5 text-[11px] leading-[1.5] text-muted">
          <span>{install.lastCheckedAt ? t('installs.lastCheck', { when: when(install.lastCheckedAt) }) : t('installs.neverChecked')}</span>
          {install.lastErrorCode ? (
            <span className="text-danger">
              {t('installs.lastError', { when: when(install.lastErrorAt), reason: errorLabel(install.lastErrorCode) })}
            </span>
          ) : null}
        </span>
        <span className="flex items-center gap-3">
          {install.status === 'connected' ? (
            <label className="flex items-center gap-2 text-[13px] font-semibold">
              <Switch checked={install.enabled} onChange={(next) => void toggle(next)} label={t('installs.enabled')} />
              {install.enabled ? t('installs.enabledOn') : t('installs.enabledOff')}
            </label>
          ) : (
            <span className="text-[12px] text-muted">{t('installs.testFirst')}</span>
          )}
          <Button size="sm" variant="ghost" onClick={() => void remove()}>
            {t('installs.remove')}
          </Button>
        </span>
      </div>
    </article>
  );
}
