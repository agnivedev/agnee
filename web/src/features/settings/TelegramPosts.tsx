import { createElement, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Input, Textarea } from '@/components/ui/input';
import { Field, SettingCard, StatusLine } from './parts';

type Problem = { code: string; detail?: string };
type MediaRef = { mediaId?: string; url?: string };
type Post = {
  id: string; kind: string; title: string | null; body: string; parseMode: 'html' | null; media: MediaRef[];
  status: string; scheduledAt: string; approvalSource: 'manual' | 'template' | null; dryRun: boolean;
  lastError: string | null; problems: Problem[];
};
type Template = { key: string; kind: string; title: string; body: string; approved: boolean; problems: Problem[] };
type PostsResponse = { timezone: string; postMode: 'dry_run' | 'live'; items: Post[] };

const ERROR_CODES = new Set(['approve_content', 'approve_expired', 'approve_no_schedule', 'approve_status', 'approve_user', 'post_locked', 'template_setup', 'template_content', 'not_connected', 'post_channel_missing', 'forbidden']);
const PROBLEM_CODES = new Set(['placeholder', 'banned_term', 'setup_entry', 'setup_sl', 'setup_tp', 'setup_disclaimer', 'body_short', 'body_long', 'caption_long', 'album_size', 'media_ref', 'media_https', 'kind']);

function errorKey(error: unknown): string {
  const body = (error instanceof ApiError ? error.body : null) as { code?: string } | null;
  if (body?.code && ERROR_CODES.has(body.code)) return `tgp.err.${body.code}`;
  if (body?.code?.startsWith('html_')) return 'tgp.err.html';
  return 'tg.err.generic';
}

// Tag HTML Telegram -> elemen React. Teks lain dibiarkan sebagai teks; tidak ada innerHTML (CSP + aman).
const TAGS: Record<string, string> = { b: 'b', strong: 'strong', i: 'i', em: 'em', u: 'u', ins: 'u', s: 's', strike: 's', del: 's', code: 'code', pre: 'pre', blockquote: 'blockquote' };

function renderNodes(nodes: NodeListOf<ChildNode> | ChildNode[], keyPrefix = 'n'): ReactNode[] {
  return Array.from(nodes).map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const name = el.tagName.toLowerCase();
    const children = renderNodes(el.childNodes, key);
    if (name === 'a') {
      const href = el.getAttribute('href') || '';
      return /^https?:\/\//i.test(href)
        ? <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="text-green-dark underline">{children}</a>
        : <span key={key}>{children}</span>;
    }
    if (name === 'tg-spoiler' || (name === 'span' && el.getAttribute('class') === 'tg-spoiler')) return <span key={key} className="rounded bg-ink/15 px-0.5">{children}</span>;
    const tag = TAGS[name];
    if (!tag) return <span key={key}>{children}</span>;
    const className = tag === 'code' ? 'rounded bg-ink/[.07] px-1 font-mono text-[12px]' : tag === 'blockquote' ? 'border-l-2 border-ink/20 pl-2' : undefined;
    return createElement(tag, { key, className }, children);
  });
}

/** Pratinjau seperti di Telegram: HTML subset, baris baru dipertahankan. */
export function TelegramPreview({ body, parseMode }: { body: string; parseMode: 'html' | null }) {
  const nodes = useMemo(() => {
    if (parseMode !== 'html' || typeof DOMParser === 'undefined') return [body];
    const doc = new DOMParser().parseFromString(`<body>${body}</body>`, 'text/html');
    return renderNodes(doc.body.childNodes);
  }, [body, parseMode]);
  return <div className="whitespace-pre-wrap break-words rounded-xl bg-[#effdde] p-3 text-[13px] leading-relaxed text-ink shadow-sm">{nodes}</div>;
}

const todayIn = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const STATUS_TONE: Record<string, string> = {
  draft: 'bg-amber-100 text-amber-900', queued: 'bg-sky-100 text-sky-900', posting: 'bg-sky-100 text-sky-900',
  posted: 'bg-green/15 text-green-dark', failed: 'bg-danger/15 text-danger', cancelled: 'bg-ink/10 text-muted', expired: 'bg-ink/10 text-muted',
};

function PostCard({ post, timezone, onChanged }: { post: Post; timezone: string; onChanged: () => void }) {
  const { t, dateLocale } = useI18n();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(post.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const time = new Intl.DateTimeFormat(dateLocale, { timeZone: timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(post.scheduledAt));
  const editable = ['draft', 'queued', 'failed', 'expired'].includes(post.status);
  const statusLabel = post.status === 'posted' && post.dryRun ? t('tgp.status.dry') : t(`tgp.status.${post.status}`);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="grid gap-2 rounded-xl border border-border bg-white/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[14px] font-semibold text-ink">{time}</span>
        <span className="font-mono text-[10px] font-semibold uppercase text-muted">{t(`tgp.kind.${post.kind}`)}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[post.status] || ''}`}>{statusLabel}</span>
        {post.approvalSource === 'template' ? <span className="text-[11px] text-muted">{t('tgp.byTemplate')}</span> : null}
        {post.kind === 'setup' ? <span className="text-[11px] text-muted">{t('tgp.setupNeedsHuman')}</span> : null}
        {post.title ? <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{post.title}</span> : null}
      </div>
      {post.media.length ? (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {post.media.map((m, i) => (
            <img key={i} src={m.mediaId ? `/v1/telegram/media/${m.mediaId}/file` : m.url} alt="" className="h-28 w-auto shrink-0 rounded-lg border border-border object-cover" loading="lazy" />
          ))}
        </div>
      ) : null}
      {editing ? (
        <Field label={t('tgp.editLabel')} hint={t('tgp.editHint')}>
          <Textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} className="font-mono text-[12px]" />
        </Field>
      ) : (
        <TelegramPreview body={post.body} parseMode={post.parseMode} />
      )}
      {post.problems.length && editable ? (
        <ul className="m-0 grid list-disc gap-0.5 pl-5 text-[12px] text-amber-900">
          {post.problems.map((p, i) => (
            <li key={i}>{PROBLEM_CODES.has(p.code) ? t(`tgp.problem.${p.code}`, { detail: p.detail || '' }) : t('tgp.problem.other', { code: p.code })}</li>
          ))}
        </ul>
      ) : null}
      {post.status === 'failed' && post.lastError ? <StatusLine tone="error">{t('tgp.failed')}</StatusLine> : null}
      {editable ? (
        <div className="flex flex-wrap items-center gap-2">
          {editing ? (
            <>
              <Button size="sm" disabled={busy} onClick={() => void run(() => api(`/v1/telegram/posts/${post.id}`, { method: 'PATCH', body: { body } }))}>{t('tgp.saveEdit')}</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setBody(post.body); setEditing(false); }}>{t('tgp.cancelEdit')}</Button>
            </>
          ) : (
            <>
              {post.status !== 'queued' ? (
                <Button size="sm" variant="lime" disabled={busy || post.problems.length > 0} onClick={() => void run(() => api(`/v1/telegram/posts/${post.id}/approve`, { method: 'POST' }))}>{t('tgp.approve')}</Button>
              ) : null}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>{t('tgp.edit')}</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => api(`/v1/telegram/posts/${post.id}/cancel`, { method: 'POST' }))}>{t('tgp.cancel')}</Button>
            </>
          )}
          <StatusLine tone="error">{error}</StatusLine>
        </div>
      ) : null}
    </li>
  );
}

/** Antrean posting grup berjadwal: per hari, pratinjau HTML, setujui/ubah/batal, templat, mode uji/live. */
export function TelegramPosts() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [data, setData] = useState<PostsResponse | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [date, setDate] = useState('');
  const [status, setStatus] = useState('');

  const load = useCallback(async (day: string) => {
    try {
      const query = day ? `?date=${day}` : '';
      const next = await api<PostsResponse>(`/v1/telegram/posts${query}`);
      setData(next);
      if (!day) setDate(todayIn(next.timezone));
      setTemplates((await api<{ templates: Template[] }>('/v1/telegram/templates')).templates);
      setStatus('');
    } catch (error) {
      setStatus(t(errorKey(error)));
    }
  }, [t]);

  useEffect(() => { void load(''); }, [load]);
  useEffect(() => { if (date) void load(date); }, [date, load]);

  async function setMode(next: 'dry_run' | 'live') {
    if (next === 'live') {
      const ok = await confirm.confirm({ title: t('tgp.liveTitle'), message: t('tgp.liveCopy'), confirmLabel: t('tgp.liveConfirm'), danger: true });
      if (!ok) return;
    }
    try {
      await api('/v1/telegram', { method: 'PATCH', body: { postMode: next } });
      await load(date);
    } catch (error) {
      setStatus(t(errorKey(error)));
    }
  }

  async function templateAction(key: string, action: 'approve' | 'revoke') {
    try {
      await api(`/v1/telegram/templates/${key}/${action}`, { method: 'POST' });
      await load(date);
    } catch (error) {
      setStatus(t(errorKey(error)));
    }
  }

  if (!data) return status ? <StatusLine tone="error">{status}</StatusLine> : null;
  const live = data.postMode === 'live';
  const items = data.items;
  const drafts = items.filter((i) => i.status === 'draft').length;

  return (
    <>
      <SettingCard id="telegramSchedule" eyebrow={t('tgp.eyebrow')} title={t('tgp.title')} description={t('tgp.copy')}>
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-white/40 p-3">
          <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${live ? 'bg-danger/15 text-danger' : 'bg-amber-100 text-amber-900'}`}>{live ? t('tgp.modeLive') : t('tgp.modeDry')}</span>
          <span className="min-w-0 flex-1 text-[12px] text-muted">{live ? t('tgp.modeLiveCopy') : t('tgp.modeDryCopy')}</span>
          <Button size="sm" variant={live ? 'outline' : 'danger'} onClick={() => void setMode(live ? 'dry_run' : 'live')}>{live ? t('tgp.toDry') : t('tgp.toLive')}</Button>
        </div>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Field label={t('tgp.date')} hint={t('tgp.timezone', { tz: data.timezone })}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="py-2" />
          </Field>
          <span className="pb-2 text-[12px] text-muted">{t('tgp.summary', { total: items.length, drafts })}</span>
        </div>
        <StatusLine tone="error">{status}</StatusLine>
        {items.length ? (
          <ul className="m-0 grid list-none gap-3 p-0">
            {items.map((post) => <PostCard key={`${post.id}-${post.status}-${post.body.length}`} post={post} timezone={data.timezone} onChanged={() => void load(date)} />)}
          </ul>
        ) : (
          <StatusLine>{t('tgp.empty')}</StatusLine>
        )}
      </SettingCard>

      <SettingCard id="telegramTemplates" eyebrow={t('tgp.tplEyebrow')} title={t('tgp.tplTitle')} description={t('tgp.tplCopy')}>
        {templates.length ? (
          <ul className="m-0 grid list-none gap-3 p-0">
            {templates.map((tpl) => (
              <li key={tpl.key} className="grid gap-2 rounded-xl border border-border bg-white/40 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12px] font-semibold">{tpl.key}</span>
                  <span className="font-mono text-[10px] font-semibold uppercase text-muted">{t(`tgp.kind.${tpl.kind}`)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tpl.approved ? 'bg-green/15 text-green-dark' : 'bg-amber-100 text-amber-900'}`}>
                    {tpl.kind === 'setup' ? t('tgp.tplSetup') : tpl.approved ? t('tgp.tplApproved') : t('tgp.tplPending')}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{tpl.title}</span>
                  {tpl.kind !== 'setup' ? (
                    tpl.approved
                      ? <Button size="sm" variant="ghost" onClick={() => void templateAction(tpl.key, 'revoke')}>{t('tgp.tplRevoke')}</Button>
                      : <Button size="sm" variant="lime" disabled={tpl.problems.length > 0} onClick={() => void templateAction(tpl.key, 'approve')}>{t('tgp.tplApprove')}</Button>
                  ) : null}
                </div>
                <TelegramPreview body={tpl.body} parseMode="html" />
              </li>
            ))}
          </ul>
        ) : (
          <StatusLine>{t('tgp.tplEmpty')}</StatusLine>
        )}
      </SettingCard>
    </>
  );
}
