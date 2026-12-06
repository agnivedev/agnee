import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, messageFromError } from '@/lib/api';
import { isSupervisorRole, useSession } from '@/lib/session';
import { useI18n } from '@/lib/i18n';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { WhatsappConnectionState, WhatsappStatus } from './types';
import {
  describeView,
  localQrExpiry,
  needsQrPolling,
  viewFromQrNotReady,
  viewFromStatus,
  type PairingView,
  type Progress,
} from './connection-status';

type QrResponse = { qrDataUrl?: string; qrExpiresAt?: string | null; qrExpiresInMs?: number | null; restarting?: boolean };
type QrNotReadyBody = { code?: string; phase?: string; disconnectReason?: string | null; qrExpired?: boolean };
type BusyBody = { retryAfterSec?: number; holderConnectionId?: string | null };

/** Bar progress tanpa inline style (CSP): <progress> untuk yang terukur, animasi CSS untuk yang tidak. */
function ProgressBar({ progress, label }: { progress: Progress; label: string }) {
  if (!progress) return null;
  if (progress.mode === 'indeterminate') {
    return (
      <div role="progressbar" aria-label={label} aria-busy="true" className="wa-progress-track">
        <span className="wa-progress-indeterminate" />
      </div>
    );
  }
  return <progress className="wa-progress" aria-label={label} value={progress.value} max={progress.max} />;
}

/**
 * WhatsApp pairing. One company can hold several numbers, so `connectionId`
 * decides which one is being paired; without it, the primary number.
 *
 * What the dialog shows comes from `viewFromStatus` (connection-status.ts):
 * the server phase, plus the QR image that arrives over SSE or from
 * qr-refresh. A 404 from qr-refresh carries the server phase and is shown as
 * that phase, never as an error text.
 */
export function ConnectionDialog({
  open,
  connectionId,
  whatsapp,
  qrFromEvent,
  numbers,
  onSelectNumber,
  onClose,
  onReady,
}: {
  open: boolean;
  connectionId: string | null;
  whatsapp: WhatsappStatus | null;
  qrFromEvent: string | null;
  /** Semua nomor company; pemilih tampil bila lebih dari satu. */
  numbers?: WhatsappConnectionState[];
  onSelectNumber?: (connectionId: string) => void;
  onClose: () => void;
  onReady: () => void;
}) {
  const { t } = useI18n();
  const { user } = useSession();
  const canPair = isSupervisorRole(user);
  const [view, setView] = useState<PairingView>({ kind: 'checking' });
  const [refreshing, setRefreshing] = useState(false);
  const [changingNumber, setChangingNumber] = useState(false);
  // Tautkan lewat nomor HP: alternatif QR untuk yang memasang dari HP yang sama.
  const [usePhone, setUsePhone] = useState(false);
  const [phone, setPhone] = useState('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState('');
  const [failDetail, setFailDetail] = useState<string | null>(null);

  async function requestCode() {
    setCodeBusy(true);
    setCodeError('');
    try {
      const data = await api<{ code?: string }>('/v1/whatsapp/pairing-code', {
        method: 'POST',
        body: connectionId ? { phoneNumber: phone, connectionId } : { phoneNumber: phone },
      });
      setPairingCode(data?.code || null);
    } catch (error) {
      setCodeError(messageFromError(error, t('wa.waiting')));
    } finally {
      setCodeBusy(false);
    }
  }

  // WhatsApp menerbitkan kode baru tiap ±3 menit; ikuti supaya yang tampil
  // selalu yang berlaku.
  useEffect(() => {
    if (!open || !usePhone || !pairingCode) return;
    const timer = setInterval(() => {
      api<{ code?: string }>(`/v1/whatsapp/pairing-code${connectionId ? `?connectionId=${encodeURIComponent(connectionId)}` : ''}`)
        .then((data) => { if (data?.code) setPairingCode(data.code); })
        .catch(() => {});
    }, 10_000);
    return () => clearInterval(timer);
  }, [open, usePhone, pairingCode, connectionId]);

  /**
   * Satu pintu ke qr-refresh, dipakai tombol, pembukaan dialog, polling, dan
   * antrean. `quiet`: jangan kedipkan "memeriksa" dan jangan ubah tampilan
   * karena galat jaringan sesaat.
   */
  const requestQr = useCallback(async (quiet = false) => {
    if (!quiet) {
      setFailDetail(null);
      setView({ kind: 'checking' });
    }
    try {
      const data = await api<QrResponse>('/v1/whatsapp/qr-refresh', {
        method: 'POST',
        body: connectionId ? { connectionId } : {},
      });
      if (data?.qrDataUrl) {
        const expiry = localQrExpiry(data, Date.now());
        const expiresAt = expiry ? Date.parse(expiry) : NaN;
        setView((current) => ({
          kind: 'qr',
          dataUrl: data.qrDataUrl || null,
          expiresAt: Number.isFinite(expiresAt) ? expiresAt : (current.kind === 'qr' ? current.expiresAt : null),
          notice: current.kind === 'qr' || current.kind === 'starting' ? current.notice : null,
        }));
      } else if (data?.restarting) {
        setView({ kind: 'starting', restoring: false, notice: null });
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const body = (error.body || {}) as BusyBody;
        const waitSec = Math.min(Math.max(Number(body.retryAfterSec) || 60, 15), 10 * 60);
        setView((current) => ({
          kind: 'queued',
          since: current.kind === 'queued' ? current.since : Date.now(),
          retryAt: Date.now() + waitSec * 1000,
          holderId: body.holderConnectionId || null,
        }));
        return;
      }
      if (error instanceof ApiError && error.status === 503 && (error.body as { code?: string } | undefined)?.code === 'low_memory') {
        setView({ kind: 'waitingMemory' });
        return;
      }
      const body = error instanceof ApiError ? (error.body || {}) as QrNotReadyBody : null;
      if (error instanceof ApiError && error.status === 404 && body?.code === 'qr_not_ready') {
        setView((current) => viewFromQrNotReady(body, { canPair, current }));
        return;
      }
      if (quiet) return;
      setFailDetail(messageFromError(error, ''));
      setView({ kind: 'failed', cause: 'other', detail: null });
    }
  }, [connectionId, canPair]);

  // Decide what the dialog shows the moment it opens, from the phase the app
  // already knows — not from a fresh request the operator would have to wait for.
  const opened = useRef(false);
  useEffect(() => {
    if (!open) {
      opened.current = false;
      setUsePhone(false);
      setPairingCode(null);
      setCodeError('');
      setFailDetail(null);
      setView({ kind: 'checking' });
      return;
    }
    if (opened.current) return;
    // Tunggu keadaan nomor ini diketahui. Tanpa itu dialog langsung meminta QR
    // baru — untuk nomor yang sebenarnya tersambung.
    if (!whatsapp) return;
    opened.current = true;
    const next = viewFromStatus(whatsapp, { canPair, qrDataUrl: qrFromEvent });
    setView(next);
    // Membuka dialog = ingin memasangkan nomor: nyalakan atau ambil QR-nya.
    if (canPair && (next.kind === 'checking' || next.kind === 'stopped' || (next.kind === 'qr' && !next.dataUrl))) {
      void requestQr(next.kind === 'qr');
    }
  }, [open, whatsapp, qrFromEvent, requestQr, canPair]);

  // Follow the live phase while the dialog stays open.
  useEffect(() => {
    if (!open || !opened.current || !whatsapp) return;
    setView((current) => {
      const next = viewFromStatus(whatsapp, { canPair, current, qrDataUrl: qrFromEvent });
      // Antrean dan "memeriksa" adalah keadaan dialog, bukan keadaan server:
      // fase lama nomor ini (mis. 'disconnected') tidak boleh menimpanya.
      if ((current.kind === 'queued' || current.kind === 'checking') && (next.kind === 'stopped' || next.kind === 'checking')) return current;
      // Galat dari permintaan dialog sendiri bertahan sampai fase server berubah.
      if (current.kind === 'failed' && next.kind === 'stopped') return current;
      return next;
    });
  }, [open, whatsapp, qrFromEvent, canPair]);

  const isConnected = view.kind === 'connected';
  useEffect(() => {
    if (!open || !opened.current || !isConnected) return;
    onReady();
    // Pairing is done; do not hold the modal hostage to the history load that
    // runs after WhatsApp reports ready.
    const timer = setTimeout(onClose, 900);
    return () => clearTimeout(timer);
  }, [open, isConnected, onClose, onReady]);

  // Cadangan bila event SSE 'whatsapp_phase' terlewat (stream putus/disangga
  // proxy, atau QR terbit sebelum dialog terbuka): selama gambar QR belum ada,
  // tanya server tiap 3 detik. Berhenti di 'stopped': polling itu menyalakan
  // Chromium, jadi dialog yang ditinggal terbuka tidak boleh terus memicunya.
  const polling = open && canPair && !usePhone && needsQrPolling(view);
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => { void requestQr(true); }, 3_000);
    return () => clearInterval(timer);
  }, [polling, requestQr]);

  // Antrean: tanya lagi tiap 15 detik (jawaban 409 tidak menyalakan Chromium).
  const queued = view.kind === 'queued';
  useEffect(() => {
    if (!open || !queued) return;
    const retry = setInterval(() => { void requestQr(true); }, 15_000);
    return () => clearInterval(retry);
  }, [open, queued, requestQr]);

  // Jam untuk hitung mundur QR, antrean, dan waktu berjalan menautkan/sinkron.
  const ticking = open && (queued || view.kind === 'linking' || view.kind === 'syncing'
    || (view.kind === 'qr' && view.expiresAt !== null));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, [ticking]);

  const holder = view.kind === 'queued' && view.holderId
    ? numbers?.find((item) => item.connectionId === view.holderId) || null
    : null;
  const holderLabel = holder ? holder.label || holder.account || holder.connectionId.slice(0, 6) : '';

  async function changeNumber() {
    setChangingNumber(true);
    try {
      // Tanpa connectionId server memutus nomor UTAMA — padahal dialog ini bisa
      // sedang menampilkan nomor kedua.
      await api('/v1/whatsapp/logout', { method: 'POST', body: connectionId ? { connectionId } : {} });
      setView({ kind: 'starting', restoring: false, notice: null });
    } catch (error) {
      setFailDetail(messageFromError(error, ''));
      setView({ kind: 'failed', cause: 'other', detail: null });
    } finally {
      setChangingNumber(false);
    }
  }

  const described = describeView(view, now);
  const detail = view.kind === 'failed' ? (view.detail || failDetail) : null;
  const title = t(described.title);
  const copy = view.kind === 'queued'
    ? holderLabel ? t('wa.queueOwnCopy', { label: holderLabel }) : t('wa.queueOtherCopy')
    : view.kind === 'qr' && usePhone
      ? pairingCode ? t('wa.codeCopy') : t('wa.phoneCopy')
      : t(described.copy, described.copyVars);
  const statusText = described.status ? t(described.status, described.statusVars) : '';
  const canRetry = canPair && (view.kind === 'stopped' || view.kind === 'waitingMemory' || (view.kind === 'failed' && view.cause !== 'blocked'));

  return (
    <Dialog open={open} onClose={onClose} labelledBy="connectionDialogTitle">
      <div className="relative p-[34px] text-center">
        <div className="absolute top-2.5 right-2.5 flex gap-2">
          {view.kind === 'qr' && canPair ? (
            <button
              type="button"
              title={t('wa.refreshQr')}
              aria-label={t('wa.refreshQr')}
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                await requestQr(true);
                setTimeout(() => setRefreshing(false), 400);
              }}
              className={cn(
                'grid size-9 cursor-pointer place-items-center rounded-lg border-0 bg-green/10 text-lg transition hover:bg-green/18',
                refreshing && 'animate-spin',
              )}
            >
              ⟳
            </button>
          ) : null}
          <DialogClose onClick={onClose} label={t('common.close')} />
        </div>

        <img src="/brand/agnee-mark.svg" alt="" className="mx-auto w-10" />
        <p className="eyebrow mt-4">{t('wa.eyebrow')}</p>
        <h2 id="connectionDialogTitle" className="m-0 text-[26px] tracking-[-.03em]">
          {title}
        </h2>
        <p className="mt-2 text-sm text-muted">{copy}</p>

        {numbers && numbers.length > 1 && onSelectNumber ? (
          <div role="tablist" aria-label={t('wa.numbers')} className="mt-4 flex flex-wrap justify-center gap-2">
            {numbers.map((item) => {
              const on = item.phase === 'ready' || item.phase === 'demo';
              const failed = item.phase === 'error' || item.phase === 'auth_failure';
              const current = connectionId ? item.connectionId === connectionId : Boolean(item.isPrimary);
              return (
                <button
                  key={item.connectionId}
                  type="button"
                  role="tab"
                  aria-selected={current}
                  onClick={() => (current ? undefined : onSelectNumber(item.connectionId))}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition',
                    current ? 'border-green bg-green/10 font-semibold' : 'border-border bg-white/60 hover:bg-green/5',
                  )}
                >
                  <span className={cn('size-[7px] rounded-full', on ? 'bg-green' : failed ? 'bg-danger' : 'bg-[#d59b34]')} />
                  {item.label || item.account || item.connectionId.slice(0, 6)}
                </button>
              );
            })}
          </div>
        ) : null}

        {described.notice ? (
          <p role="status" className="mt-4 mb-0 rounded-xl border border-[#d59b34]/35 bg-[#d59b34]/10 px-4 py-3 text-left text-[13px] text-ink">
            {t(described.notice)}
          </p>
        ) : null}

        {view.kind === 'qr' && usePhone ? (
          <div className="mt-5 grid gap-3">
            {pairingCode ? (
              <div className="rounded-2xl border border-border bg-white/70 p-5">
                <div
                  aria-label={pairingCode}
                  className="font-mono text-[34px] font-bold tracking-[.18em] text-ink select-all"
                >
                  {pairingCode.length === 8 ? `${pairingCode.slice(0, 4)}-${pairingCode.slice(4)}` : pairingCode}
                </div>
                <p className="mt-2 mb-0 text-xs text-muted">{t('wa.codeNote')}</p>
              </div>
            ) : null}
            <label className="grid gap-1.5 text-left text-[13px] font-semibold">
              {t('wa.phoneLabel')}
              <Input
                type="tel"
                inputMode="tel"
                autoComplete="off"
                maxLength={32}
                value={phone}
                placeholder={t('wa.phonePlaceholder')}
                onChange={(event) => setPhone(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && phone.trim() && !codeBusy) void requestCode();
                }}
              />
            </label>
            {codeError ? <p role="alert" className="m-0 text-left text-xs text-danger">{codeError}</p> : null}
            <Button disabled={codeBusy || phone.replace(/\D/g, '').length < 8} onClick={() => void requestCode()}>
              {codeBusy ? t('wa.requestingCode') : pairingCode ? t('wa.requestCodeAgain') : t('wa.requestCode')}
            </Button>
          </div>
        ) : null}

        {view.kind === 'qr' && view.dataUrl && !usePhone ? (
          <div className="mx-auto mt-5 w-[min(100%,260px)] rounded-2xl bg-white p-3 shadow-sm">
            <img src={view.dataUrl} alt={t('wa.qrAlt')} className="w-full" />
          </div>
        ) : null}

        {described.progress && !(view.kind === 'qr' && usePhone) ? (
          <div className="mx-auto mt-5 grid w-[min(100%,300px)] gap-2">
            <ProgressBar progress={described.progress} label={statusText || title} />
            {statusText ? <span className="text-xs text-muted" aria-live="polite">{statusText}</span> : null}
          </div>
        ) : null}

        {view.kind === 'failed' ? (
          <div className="mt-5 grid gap-1 rounded-2xl border border-danger/25 bg-danger/6 p-4 text-left">
            <strong className="text-sm text-danger">{t('wa.failedTitle')}</strong>
            {detail ? <span className="font-mono text-[11px] text-muted">{t('wa.failedDetail', { detail })}</span> : null}
          </div>
        ) : null}

        {view.kind === 'queued' ? (
          <div className="mt-4 grid gap-3">
            <span className="text-xs text-muted">{t('wa.queueAuto')}</span>
            <div className="flex flex-wrap justify-center gap-2">
              {holder && onSelectNumber ? (
                <Button onClick={() => onSelectNumber(holder.connectionId)}>
                  {t('wa.queueScanHolder', { label: holderLabel })}
                </Button>
              ) : null}
              <Button
                variant="outline"
                disabled={refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  await requestQr(true);
                  setRefreshing(false);
                }}
              >
                {refreshing ? t('wa.queueChecking') : t('wa.queueTryNow')}
              </Button>
            </div>
          </div>
        ) : null}

        {canRetry ? (
          <Button
            className="mt-5"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              await requestQr();
              setRefreshing(false);
            }}
          >
            {t('wa.newQr')}
          </Button>
        ) : null}

        {view.kind === 'qr' && canPair ? (
          <button
            type="button"
            onClick={() => { setUsePhone((on) => !on); setCodeError(''); }}
            className="mt-4 block w-full cursor-pointer border-0 bg-transparent p-0 text-[13px] font-bold text-green-dark underline underline-offset-2 hover:text-ink"
          >
            {usePhone ? t('wa.useQr') : t('wa.usePhone')}
          </button>
        ) : null}

        {view.kind === 'connected' ? (
          <p className="mt-4 mb-0 font-mono text-[11px] text-muted">{view.account || ''}</p>
        ) : null}

        {view.kind === 'connected' && canPair ? (
          <button
            type="button"
            disabled={changingNumber}
            onClick={() => void changeNumber()}
            className="mt-4 w-full cursor-pointer rounded-app border border-border bg-white/70 px-4 py-3 text-[13px] font-semibold transition hover:border-green"
          >
            {changingNumber ? t('wa.loggingOut') : t('wa.changeNumber')}
          </button>
        ) : null}
      </div>
    </Dialog>
  );
}
