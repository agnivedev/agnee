import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { AtSign, Check, Clock, Megaphone, RefreshCw, KeyRound, Link2, Mail, MessageCircle, Repeat, Shuffle, ShieldCheck, Tag, UserCheck, Users, UserRound, type LucideIcon } from 'lucide-react';
import { TelegramPosts } from './TelegramPosts';
import { Field, FieldGrid, Row, SavedBadge, SecretField, SelectField, SettingCard, StatusLine, TextField, useSavedFlag } from './parts';

type Kind = 'tips' | 'ebook' | 'affiliate';
type Mix = Record<Kind, number>;

type Telegram = {
  connected: boolean;
  botUsername?: string;
  enabled?: boolean;
  dmEnabled?: boolean;
  groupEnabled?: boolean;
  vipChannelId?: string | null;
  vipInviteTtlHours?: number;
  mayarProductMatch?: string[];
  postEnabled?: boolean;
  postChannelId?: string | null;
  postHours?: number[];
  postTimezone?: string;
  mix?: Mix;
  greeting?: string | null;
  status?: string;
  lastError?: string | null;
  mayarWebhookUrl?: string;
  queue?: Partial<Record<Kind, number>>;
  chats?: TgChat[];
};

type TgChat = { id: string; type: string; title: string | null; username: string | null; canPost: boolean; canInvite: boolean };

type QueueItem = { id: string; kind: Kind; body: string; linkUrl: string | null; photoUrl: string | null; status: string; lastError: string | null; postedAt: string | null };

/** Form setelan: angka dan daftar disimpan sebagai teks supaya bisa diketik bebas, diubah saat simpan. */
type Draft = {
  vipChannelId: string; vipInviteTtlHours: string; mayarProductMatch: string; greeting: string;
  postEnabled: boolean; postChannelId: string; postHours: string; postTimezone: string;
  mixTips: string; mixEbook: string; mixAffiliate: string;
};

const KINDS: Kind[] = ['tips', 'ebook', 'affiliate'];
// Sama dengan pola di POST /v1/telegram/connect, supaya salah ketik tidak dijawab pesan skema mentah.
const TOKEN_PATTERN = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/;

function toDraft(s: Telegram): Draft {
  return {
    vipChannelId: s.vipChannelId || '',
    vipInviteTtlHours: String(s.vipInviteTtlHours ?? 24),
    mayarProductMatch: (s.mayarProductMatch || []).join(', '),
    greeting: s.greeting || '',
    postEnabled: Boolean(s.postEnabled),
    postChannelId: s.postChannelId || '',
    postHours: (s.postHours || [9, 19]).join(', '),
    postTimezone: s.postTimezone || 'Asia/Jakarta',
    mixTips: String(s.mix?.tips ?? 60),
    mixEbook: String(s.mix?.ebook ?? 25),
    mixAffiliate: String(s.mix?.affiliate ?? 15),
  };
}

type Point = { Icon: LucideIcon; text: string };

/** Poin berikon pengganti paragraf; `numbered` dipakai untuk langkah yang harus berurutan. */
function PointList({ points, numbered = false }: { points: Point[]; numbered?: boolean }) {
  const List = numbered ? 'ol' : 'ul';
  return (
    <List className="m-0 mb-4 grid list-none gap-2 p-0">
      {points.map(({ Icon, text }, index) => (
        <li key={text} className="flex items-start gap-3 text-[13px] leading-[1.5]">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink/5 text-ink" aria-hidden="true">
            <Icon size={16} strokeWidth={2} />
          </span>
          <span className="min-w-0 pt-1.5">
            {numbered ? <span className="mr-1.5 font-mono text-[11px] font-semibold text-green-dark">{index + 1}.</span> : null}
            {text}
          </span>
        </li>
      ))}
    </List>
  );
}

const ERROR_CODES = new Set(['forbidden', 'unavailable', 'bot_taken', 'not_connected', 'channel_format', 'timezone', 'mix', 'post_channel_missing', 'not_found', 'item_busy', 'connect_failed', 'channel_check']);
const QUEUE_CODES = new Set(['kind', 'body_short', 'body_long', 'link_https', 'photo_https', 'link_required', 'photo_caption_long']);

/** Server mengirim `code` di tiap galat; teksnya diambil dari kamus bahasa aktif, bukan dari server. */
function errorKey(error: unknown): string {
  const body = (error instanceof ApiError ? error.body : null) as { code?: string; details?: { code?: string }[] } | null;
  const queue = body?.details?.[0]?.code;
  if (queue && QUEUE_CODES.has(queue)) return `tg.q.${queue}`;
  if (body?.code && ERROR_CODES.has(body.code)) return `tg.err.${body.code}`;
  return 'tg.err.generic';
}

/**
 * Channel yang dilaporkan Telegram saat bot dijadikan admin. Klik = isi ID; channel tanpa izin yang
 * dibutuhkan tetap tampil supaya supervisor tahu kenapa tidak bisa dipilih.
 */
function ChannelPicker({ chats, need, value, onPick, onRefresh, refreshing }: {
  chats: TgChat[]; need: 'canInvite' | 'canPost'; value: string; onPick: (id: string) => void; onRefresh: () => void; refreshing: boolean;
}) {
  const { t } = useI18n();
  const current = value.trim().toLowerCase();
  return (
    <div className="mb-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[12px] font-semibold text-ink">{t('tg.pick.title')}</p>
        <Button type="button" size="sm" variant="ghost" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw size={14} aria-hidden="true" className={refreshing ? 'animate-spin' : undefined} />
          {t('tg.pick.refresh')}
        </Button>
      </div>
      {chats.length ? (
        <ul className="m-0 grid list-none gap-2 p-0">
          {chats.map((chat) => {
            const allowed = chat[need];
            const selected = current === chat.id || (chat.username ? current === `@${chat.username.toLowerCase()}` : false);
            const Icon = chat.type === 'channel' ? Megaphone : Users;
            return (
              <li key={chat.id}>
                <button
                  type="button"
                  disabled={!allowed}
                  aria-pressed={selected}
                  onClick={() => onPick(chat.id)}
                  className={`flex w-full min-h-11 items-center gap-3 rounded-app border bg-white/40 px-3 py-2 text-left outline-none transition-colors focus-visible:ring-4 focus-visible:ring-green/25 disabled:cursor-not-allowed disabled:bg-transparent ${selected ? 'border-green-dark' : 'border-border hover:border-ink/30'}`}
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink/5 text-ink" aria-hidden="true"><Icon size={16} /></span>
                  <span className="grid min-w-0 flex-1">
                    <span className={`truncate text-[13px] font-semibold ${allowed ? '' : 'text-muted'}`}>{chat.title || t('tg.pick.untitled')}</span>
                    <span className="truncate font-mono text-[11px] text-muted">
                      {chat.username ? `@${chat.username} · ` : ''}{chat.id}
                    </span>
                    {!allowed ? <span className="text-[11px] text-danger">{t(need === 'canInvite' ? 'tg.pick.noInvite' : 'tg.pick.noPost')}</span> : null}
                  </span>
                  {selected ? <Check size={18} className="shrink-0 text-green-dark" aria-label={t('tg.pick.selected')} /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="m-0 rounded-app border border-dashed border-border px-3 py-3 text-[12px] leading-[1.5] text-muted">{t('tg.pick.empty')}</p>
      )}
    </div>
  );
}

const parseHours = (text: string) => [...new Set(text.split(/[\s,]+/).filter(Boolean).map(Number))].sort((a, b) => a - b);

export function TelegramSection() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [state, setState] = useState<Telegram>({ connected: false });
  const [draft, setDraft] = useState<Draft>(toDraft({ connected: false }));
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const { saved, flash: flashSaved } = useSavedFlag();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [queueStatus, setQueueStatus] = useState('');
  const [botStatus, setBotStatus] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // Hanya daftar channel yang dimuat ulang, supaya isian yang belum disimpan tidak hilang.
  async function refreshChats() {
    setRefreshing(true);
    try {
      const { chats } = await api<{ chats: TgChat[] }>('/v1/telegram/chats');
      setState((s) => ({ ...s, chats }));
    } catch (error) {
      setStatus(t(errorKey(error)));
    } finally {
      setRefreshing(false);
    }
  }

  const loadQueue = useCallback(async () => {
    try {
      setItems((await api<{ items: QueueItem[] }>('/v1/telegram/queue')).items);
    } catch {
      setItems([]);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const next = await api<Telegram>('/v1/telegram');
      setState(next);
      setDraft(toDraft(next));
      if (next.connected) await loadQueue();
    } catch {
      setState({ connected: false });
    }
  }, [loadQueue]);

  useEffect(() => { void load(); }, [load]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function patch(body: Record<string, unknown>) {
    const next = await api<Telegram>('/v1/telegram', { method: 'PATCH', body });
    setState(next);
    return next;
  }

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const token = String(new FormData(element).get('botToken') || '').trim();
    if (!TOKEN_PATTERN.test(token)) {
      setStatus(t('tg.tokenInvalid'));
      return;
    }
    setStatus(t('tg.checking'));
    setBusy(true);
    try {
      await api('/v1/telegram/connect', { method: 'POST', body: { botToken: token } });
      setStatus('');
      element.reset();
      await load();
    } catch (error) {
      setStatus(t(errorKey(error)));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(key: 'enabled' | 'dmEnabled' | 'groupEnabled', next: boolean) {
    try {
      await patch({ [key]: next });
    } catch (error) {
      setBotStatus(t(errorKey(error)));
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mix = { tips: Number(draft.mixTips), ebook: Number(draft.mixEbook), affiliate: Number(draft.mixAffiliate) };
    if (mix.tips + mix.ebook + mix.affiliate !== 100) {
      setStatus(t('tg.mixSum'));
      return;
    }
    const hours = parseHours(draft.postHours);
    if (!hours.length || hours.some((h) => !Number.isInteger(h) || h < 0 || h > 23)) {
      setStatus(t('tg.hoursInvalid'));
      return;
    }
    setBusy(true);
    setStatus('');
    try {
      const next = await patch({
        vipChannelId: draft.vipChannelId.trim() || null,
        vipInviteTtlHours: Number(draft.vipInviteTtlHours) || 24,
        mayarProductMatch: draft.mayarProductMatch.split(',').map((s) => s.trim()).filter(Boolean),
        greeting: draft.greeting.trim() || null,
        postEnabled: draft.postEnabled,
        postChannelId: draft.postChannelId.trim() || null,
        postHours: hours,
        postTimezone: draft.postTimezone.trim() || 'Asia/Jakarta',
        mix,
      });
      setDraft(toDraft(next));
      flashSaved();
    } catch (error) {
      setStatus(t(errorKey(error)));
    } finally {
      setBusy(false);
    }
  }

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const linkUrl = String(form.get('linkUrl') || '').trim();
    const photoUrl = String(form.get('photoUrl') || '').trim();
    setQueueStatus('');
    try {
      await api('/v1/telegram/queue', {
        method: 'POST',
        body: { items: [{ kind: String(form.get('kind')), body: String(form.get('body') || '').trim(), linkUrl: linkUrl || null, photoUrl: photoUrl || null }] },
      });
      element.reset();
      await load();
    } catch (error) {
      setQueueStatus(t(errorKey(error)));
    }
  }

  async function removeItem(id: string) {
    try {
      await api(`/v1/telegram/queue/${id}`, { method: 'DELETE' });
      await load();
    } catch (error) {
      setQueueStatus(t(errorKey(error)));
    }
  }

  async function disconnect() {
    const ok = await confirm.confirm({ title: t('tg.disconnectTitle'), message: t('tg.disconnectCopy'), confirmLabel: t('export.disconnect'), danger: true });
    if (!ok) return;
    try {
      await api('/v1/telegram', { method: 'DELETE' });
      await load();
    } catch (error) {
      setBotStatus(t(errorKey(error)));
    }
  }

  if (!state.connected) {
    return (
      <SettingCard id="telegramSection" eyebrow={t('tg.eyebrow')} title={t('tg.title')} description={t('tg.copy')}>
        <PointList points={[{ Icon: MessageCircle, text: t('tg.point.dm') }, { Icon: Users, text: t('tg.point.group') }, { Icon: UserRound, text: t('tg.point.handoff') }]} />
        <p className="m-0 mb-2 text-[12px] font-semibold text-ink">{t('tg.stepsTitle')}</p>
        <PointList numbered points={[{ Icon: AtSign, text: t('tg.step1') }, { Icon: KeyRound, text: t('tg.step2') }, { Icon: ShieldCheck, text: t('tg.step3') }]} />
        <form onSubmit={connect} autoComplete="off">
          <SecretField label={t('tg.token')} name="botToken" required maxLength={80} placeholder="123456789:AA..." />
          <div className="mt-4 flex items-center gap-3">
            <Button type="submit" size="sm" disabled={busy}>{t('export.connect')}</Button>
            <StatusLine tone={status && status !== t('tg.checking') ? 'error' : 'muted'}>{status}</StatusLine>
          </div>
        </form>
      </SettingCard>
    );
  }

  const stock = state.queue || {};
  return (
    <>
      <SettingCard id="telegramSection" eyebrow={t('tg.eyebrow')} title={t('tg.title')} description={t('tg.copy')}>
        <PointList points={[{ Icon: MessageCircle, text: t('tg.point.dm') }, { Icon: Users, text: t('tg.point.group') }, { Icon: UserRound, text: t('tg.point.handoff') }]} />
        <div className="rounded-xl border border-border bg-white/40 p-4">
          <a className="mb-3 inline-block font-semibold text-[15px]" href={`https://t.me/${state.botUsername}`} target="_blank" rel="noreferrer">@{state.botUsername}</a>
          {state.lastError ? <StatusLine tone="error">{t('tg.lastError')}</StatusLine> : null}
          <ul className="m-0 grid list-none gap-3 p-0">
            {([['enabled', 'tg.enabled'], ['dmEnabled', 'tg.dm'], ['groupEnabled', 'tg.group']] as const).map(([key, label]) => (
              <li key={key}>
                <Row>
                  <span className="min-w-0 flex-1 text-[13px]">{t(label)}</span>
                  <Switch checked={Boolean(state[key])} onChange={(next) => void toggle(key, next)} label={t(label)} />
                </Row>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button size="sm" variant="ghost" onClick={() => void disconnect()}>{t('export.disconnect')}</Button>
            <StatusLine tone="error">{botStatus}</StatusLine>
          </div>
        </div>
      </SettingCard>

      <form onSubmit={save}>
        <SettingCard id="telegramVip" eyebrow={t('tg.vipEyebrow')} title={t('tg.vipTitle')} description={t('tg.vipCopy')}>
          <PointList numbered points={[{ Icon: Mail, text: t('tg.vip.p1') }, { Icon: Link2, text: t('tg.vip.p2') }, { Icon: UserCheck, text: t('tg.vip.p3') }]} />
          <ChannelPicker chats={state.chats || []} need="canInvite" value={draft.vipChannelId} onPick={(id) => set('vipChannelId', id)} onRefresh={() => void refreshChats()} refreshing={refreshing} />
          <FieldGrid>
            <TextField label={t('tg.vipChannel')} hint={t('tg.channelHint')} value={draft.vipChannelId} onChange={(e) => set('vipChannelId', e.target.value)} placeholder="-1001234567890" maxLength={40} />
            <TextField label={t('tg.ttl')} type="number" min={1} max={168} value={draft.vipInviteTtlHours} onChange={(e) => set('vipInviteTtlHours', e.target.value)} />
            <TextField label={t('tg.productMatch')} hint={t('tg.productMatchHint')} value={draft.mayarProductMatch} onChange={(e) => set('mayarProductMatch', e.target.value)} placeholder={t('tg.productPlaceholder')} />
            <Field label={t('tg.mayarUrl')} hint={t('tg.mayarUrlHint')}>
              <Input readOnly value={state.mayarWebhookUrl || ''} onFocus={(e) => e.currentTarget.select()} className="py-2.5 font-mono text-[12px]" />
            </Field>
            <Field label={t('tg.greeting')} hint={t('tg.greetingHint')} className="md:col-span-2">
              <Textarea rows={3} maxLength={600} value={draft.greeting} onChange={(e) => set('greeting', e.target.value)} />
            </Field>
          </FieldGrid>
        </SettingCard>

        <SettingCard id="telegramPosting" eyebrow={t('tg.postEyebrow')} title={t('tg.postTitle')} description={t('tg.postCopy')}>
          <PointList points={[{ Icon: Clock, text: t('tg.post.p1') }, { Icon: Shuffle, text: t('tg.post.p2') }, { Icon: Repeat, text: t('tg.post.p3') }, { Icon: Tag, text: t('tg.post.p4') }]} />
          <ChannelPicker chats={state.chats || []} need="canPost" value={draft.postChannelId} onPick={(id) => set('postChannelId', id)} onRefresh={() => void refreshChats()} refreshing={refreshing} />
          <Row className="mb-4">
            <span className="min-w-0 flex-1 text-[13px]">{t('tg.postEnabled')}</span>
            <Switch checked={draft.postEnabled} onChange={(next) => set('postEnabled', next)} label={t('tg.postEnabled')} />
          </Row>
          <FieldGrid>
            <TextField label={t('tg.postChannel')} hint={t('tg.channelHint')} value={draft.postChannelId} onChange={(e) => set('postChannelId', e.target.value)} placeholder={t('tg.channelPlaceholder')} maxLength={40} />
            <TextField label={t('tg.hours')} hint={t('tg.hoursHint')} value={draft.postHours} onChange={(e) => set('postHours', e.target.value)} placeholder="9, 19" />
            <TextField label={t('tg.timezone')} value={draft.postTimezone} onChange={(e) => set('postTimezone', e.target.value)} placeholder="Asia/Jakarta" />
            <Field label={t('tg.mix')} hint={t('tg.mixHint')}>
              <span className="grid grid-cols-3 gap-2">
                {([['mixTips', 'tips'], ['mixEbook', 'ebook'], ['mixAffiliate', 'affiliate']] as const).map(([key, kind]) => (
                  <span key={key} className="grid gap-1 text-[11px] font-normal text-muted">
                    {t(`tg.kind.${kind}`)}
                    <Input type="number" min={0} max={100} value={draft[key]} onChange={(e) => set(key, e.target.value)} className="py-2" aria-label={t(`tg.kind.${kind}`)} />
                  </span>
                ))}
              </span>
            </Field>
          </FieldGrid>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" disabled={busy}>{t('tg.save')}</Button>
            <SavedBadge shown={saved} />
            <StatusLine tone="error">{status}</StatusLine>
          </div>
        </SettingCard>
      </form>

      <SettingCard id="telegramQueue" eyebrow={t('tg.queueEyebrow')} title={t('tg.queueTitle')} description={t('tg.queueStock', { tips: stock.tips ?? 0, ebook: stock.ebook ?? 0, affiliate: stock.affiliate ?? 0 })}>
        <form onSubmit={addItem} className="mb-5 grid gap-3">
          <FieldGrid>
            <SelectField label={t('tg.kindLabel')} name="kind" defaultValue="tips">
              {KINDS.map((kind) => <option key={kind} value={kind}>{t(`tg.kind.${kind}`)}</option>)}
            </SelectField>
            <TextField label={t('tg.link')} hint={t('tg.linkHint')} name="linkUrl" type="url" placeholder="https://" maxLength={500} />
            <Field label={t('tg.body')} className="md:col-span-2">
              <Textarea name="body" rows={3} required minLength={5} maxLength={3500} />
            </Field>
            <TextField label={t('tg.photo')} name="photoUrl" type="url" placeholder="https://" maxLength={500} />
          </FieldGrid>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm">{t('tg.addItem')}</Button>
            <StatusLine tone="error">{queueStatus}</StatusLine>
          </div>
        </form>

        {items.length ? (
          <ul className="m-0 grid list-none gap-2 p-0">
            {items.map((item) => (
              <li key={item.id} className="flex items-start gap-3 rounded-xl border border-border bg-white/40 p-3">
                <span className="grid min-w-0 flex-1 gap-1">
                  <small className="font-mono text-[10px] font-semibold uppercase text-muted">
                    {t(`tg.kind.${item.kind}`)} · {t(`tg.status.${item.status}`)}
                    {item.postedAt ? ` · ${new Date(item.postedAt).toLocaleString('id-ID')}` : ''}
                  </small>
                  <span className="whitespace-pre-wrap break-words text-[13px]">{item.body}</span>
                  {item.linkUrl ? <small className="truncate font-mono text-[11px] text-muted">{item.linkUrl}</small> : null}
                  {item.lastError && item.status === 'failed' ? <StatusLine tone="error">{t('tg.itemFailed')}</StatusLine> : null}
                </span>
                {item.status !== 'posting' ? (
                  <Button size="sm" variant="ghost" onClick={() => void removeItem(item.id)}>{t('tg.remove')}</Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <StatusLine>{t('tg.queueEmpty')}</StatusLine>
        )}
      </SettingCard>

      <TelegramPosts />
    </>
  );
}
