import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { SourceTabs } from '@/components/express/SourceTabs';
import { useNavigate } from 'react-router-dom';
import { api, messageFromError } from '@/lib/api';
import { useI18n, usePageTitle } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { NAV_ENTRIES } from '@/components/nav-entries';
import { CompanySwitcher } from '@/components/CompanyAccess';
import { quotaPercent, quotaTone } from '@/lib/plan';
import { OnboardingDialog } from '@/features/onboarding/OnboardingDialog';
import { ChatList } from './ChatList';
import { ConnectionDialog } from './ConnectionDialog';
import { ContextPanel } from './ContextPanel';
import { ConversationPane } from './ConversationPane';
import { MediaViewer } from './MediaViewer';
import { NumberTabs } from './NumberTabs';
import { Rail, type RailAction } from './Rail';
import { DialogShell, UtilityDialog, type UtilityState } from './UtilityDialog';
import { messagePreview } from './format';
import type { Chat, MediaTarget, Message, WhatsappStatus } from './types';
import { localQrExpiry, withLocalQrExpiry } from './connection-status';
import { SuggestInput } from '@/components/ui/suggest-input';
import { useInbox, type InboxFilter, type InboxTab } from './useInbox';
import { useLiveEvents } from './useLiveEvents';

export function InboxPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { isSupervisor, signOut } = useSession();
  usePageTitle('login.title');

  const inbox = useInbox();
  const [utility, setUtility] = useState<UtilityState>(null);
  const [media, setMedia] = useState<MediaTarget | null>(null);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [connectionId, setConnectionId] = useState<string | null>(null);
  // Keadaan nomor yang sedang dipasangkan lewat ?connect=<id>, terpisah dari
  // `inbox.whatsapp` yang selalu nomor utama.
  const [dialogWhatsapp, setDialogWhatsapp] = useState<WhatsappStatus | null>(null);
  const [qrFromEvent, setQrFromEvent] = useState<string | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(true);
  const [mobileView, setMobileView] = useState<'list' | 'conversation'>('list');
  const [pinned, setPinned] = useState<Message[]>([]);
  const [routingToken, setRoutingToken] = useState(0);
  const [usageWarning, setUsageWarning] = useState<{ text: string; danger: boolean } | null>(null);
  const [suspended, setSuspended] = useState(false);

  const activeChatId = inbox.activeChat?.id ?? null;

  // ── Pinned messages for the open conversation ──────────────────────────────
  const loadPinned = useCallback(async (chatId: string) => {
    try {
      const data = await api<{ messages: Message[] }>(`/v1/chats/${encodeURIComponent(chatId)}/pinned`);
      setPinned([...(data.messages || [])].sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0)));
    } catch {
      setPinned([]);
    }
  }, []);

  useEffect(() => {
    if (!activeChatId) {
      setPinned([]);
      return;
    }
    void loadPinned(activeChatId);
  }, [activeChatId, loadPinned]);

  // ── Plan and quota banner ──────────────────────────────────────────────────
  const checkUsage = useCallback(async () => {
    if (!isSupervisor) return;
    try {
      const data = await api<{
        planStatus?: string;
        trialEndsAt?: string;
        aiMessageLimit?: number;
        aiMessageCount?: number;
      }>('/v1/admin/company');

      if (data.planStatus === 'suspended') {
        setSuspended(true);
        return;
      }
      if (data.planStatus === 'trial' && data.trialEndsAt) {
        const daysLeft = Math.ceil((new Date(data.trialEndsAt).getTime() - Date.now()) / 86_400_000);
        if (daysLeft <= 3) {
          setUsageWarning({
            text: daysLeft <= 0 ? t('plan.trialEndsToday') : t('plan.trialEndsIn', { days: daysLeft }),
            danger: daysLeft <= 1,
          });
          return;
        }
      }
      const limit = data.aiMessageLimit ?? 0;
      const count = data.aiMessageCount ?? 0;
      if (limit <= 0) {
        setUsageWarning(null);
        return;
      }
      const pct = quotaPercent(count, limit) ?? 0;
      const tone = quotaTone(pct);
      setUsageWarning(
        tone !== 'ok'
          ? {
              text: t('plan.aiUsage', { count: count.toLocaleString(), limit: limit.toLocaleString(), pct }),
              danger: tone === 'danger',
            }
          : null,
      );
    } catch {
      /* the banner is advisory; a failed check must not block the inbox */
    }
  }, [isSupervisor, t]);

  useEffect(() => {
    void checkUsage();
    const timer = setInterval(() => void checkUsage(), 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [checkUsage]);

  // ── Live updates ───────────────────────────────────────────────────────────
  const inboxRef = useRef(inbox);
  inboxRef.current = inbox;

  useLiveEvents({
    onActivity: (payload, type) => {
      const current = inboxRef.current;
      const openId = current.activeChat?.id;
      void current.loadChats(true);
      if (openId && (!payload.chatId || payload.chatId === openId || type === 'ack')) {
        void current.loadMessages(openId);
        void loadPinned(openId);
      }
      if (payload.chatId && !payload.fromMe) current.locallyRead.current.delete(payload.chatId);
    },
    onRouting: () => setRoutingToken((token) => token + 1),
    onTeam: () => setRoutingToken((token) => token + 1),
    onWhatsappPhase: (payload) => {
      const phase = String(payload.phase || '');
      const source = payload.connectionId ? String(payload.connectionId) : null;
      const reason = payload.reason ?? payload.disconnectReason;
      const settled = phase === 'ready' || phase === 'authenticated' || phase === 'syncing';
      const receivedAt = Date.now();
      const apply = (current: WhatsappStatus | null): WhatsappStatus => ({
        ...(current || { phase }),
        phase,
        ...(payload.account !== undefined ? { account: payload.account as string } : {}),
        ...(payload.percent !== undefined ? { syncPercent: Number(payload.percent) } : {}),
        ...(payload.error !== undefined ? { lastError: String(payload.error) } : {}),
        // Dialog pairing menjelaskan alasan putus dan menghitung mundur QR;
        // keduanya harus ikut berubah per event, bukan menunggu /status.
        disconnectReason: reason !== undefined ? (reason ? String(reason) : null) : settled ? null : current?.disconnectReason ?? null,
        qrExpired: Boolean(payload.qrExpired),
        lowMemory: Boolean(payload.lowMemory),
        qrExpiresAt: payload.qrExpiresAt !== undefined || payload.qrExpiresInMs !== undefined
          ? localQrExpiry({
            qrExpiresAt: payload.qrExpiresAt ? String(payload.qrExpiresAt) : null,
            qrExpiresInMs: typeof payload.qrExpiresInMs === 'number' ? payload.qrExpiresInMs : null,
          }, receivedAt)
          : phase === 'waiting_for_qr' ? current?.qrExpiresAt ?? null : null,
      });
      // Setiap nomor punya keadaannya sendiri. Header inbox hanya mengikuti
      // nomor utama; dialog pairing nomor tertentu hanya mengikuti nomor itu.
      // Dulu semua event menimpa satu keadaan, jadi nomor kedua yang sedang
      // menunggu QR bisa membuat header bilang nomor utama terputus.
      const primaryId = inbox.whatsapp?.connectionId;
      const forHeader = !source || !primaryId || source === primaryId;
      const forDialog = Boolean(connectionId) && source === connectionId;
      if (forHeader) inbox.setWhatsapp(apply);
      // Header menampilkan status per nomor: perbarui entri nomor yang
      // mengirim event, terlepas dari apakah itu nomor utama.
      if (source) {
        inbox.setWhatsapp((current) => {
          if (!current?.connections?.some((item) => item.connectionId === source)) return current;
          return {
            ...current,
            connections: current.connections.map((item) =>
              item.connectionId === source
                ? { ...item, phase, ...(payload.account !== undefined ? { account: payload.account as string } : {}) }
                : item,
            ),
          };
        });
      }
      if (forDialog) setDialogWhatsapp(apply);
      if (phase === 'waiting_for_qr' && payload.qrDataUrl && (connectionId ? forDialog : forHeader)) {
        setQrFromEvent(String(payload.qrDataUrl));
      }
      void inbox.refreshNumbers();
      if (phase === 'ready') void inbox.loadChats(true);
    },
  });

  // Buka dialog untuk nomor tertentu (null = nomor utama). Dipakai header dan
  // pemilih nomor di dalam dialog; keadaan nomornya diambil dulu supaya dialog
  // tidak meminta QR untuk nomor yang sebenarnya tersambung.
  function openConnection(id: string | null) {
    setQrFromEvent(null);
    setConnectionId(id);
    setDialogWhatsapp(null);
    setConnectionOpen(true);
    if (!id) return;
    api<WhatsappStatus>(`/v1/whatsapp/status?connectionId=${encodeURIComponent(id)}`)
      .then((status) => setDialogWhatsapp(withLocalQrExpiry(status)))
      .catch((error) => setDialogWhatsapp({ phase: 'error', lastError: messageFromError(error, '') }));
  }

  // Settings links here with ?connect=<id> so a supervisor can pair a specific
  // number. The parameter is cleared so a refresh does not reopen the dialog.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('connect');
    if (!requested) return;
    window.history.replaceState({}, '', window.location.pathname);
    setConnectionId(requested);
    setConnectionOpen(true);
    api<WhatsappStatus>(`/v1/whatsapp/status?connectionId=${encodeURIComponent(requested)}`)
      .then((status) => setDialogWhatsapp(withLocalQrExpiry(status)))
      .catch((error) => setDialogWhatsapp({ phase: 'error', lastError: messageFromError(error, '') }));
  }, []);


  // The Pipeline board links here with ?chat=<id>&title=<name> to open a lead's
  // conversation directly — that lead may not be on the inbox's first loaded
  // page, so a synthetic stub is opened straight away rather than waiting for
  // it to show up in `inbox.chats`. `openChat` only needs the id to fetch
  // messages; the rest is cosmetic until the real chat data arrives.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedChatId = params.get('chat');
    if (!requestedChatId) return;
    const title = params.get('title');
    const phone = params.get('phone');
    window.history.replaceState({}, '', window.location.pathname);
    void inbox.openChat({
      id: requestedChatId,
      name: title || phone || 'WhatsApp',
      phone: phone || null,
      preview: '',
      timestamp: 0,
      unreadCount: 0,
      isGroup: false,
      pinned: false,
      archived: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Rail actions ───────────────────────────────────────────────────────────
  async function onRailAction(action: RailAction) {
    switch (action) {
      case 'inbox':
        inbox.setTab('inbox');
        inbox.setFilter('all');
        inbox.setSearch('');
        setMobileView('list');
        break;
      case 'logout':
        await signOut();
        break;
      default: {
        // Setiap entri `route` lain pindah ke halamannya, langsung dari daftar
        // nav bersama. Dulu tiap rute ditulis ulang di sini satu per satu, dan
        // Tugas serta Pipeline tertinggal: tombolnya ada di rail (dan di bar
        // bawah ponsel) tapi tidak melakukan apa pun.
        const entry = NAV_ENTRIES.find((item) => item.id === action);
        if (entry?.kind === 'route') navigate(entry.to);
      }
    }
  }

  async function openChat(chat: Chat) {
    await inbox.openChat(chat);
    setMobileView('conversation');
  }

  function openConversationMenu() {
    const chat = inbox.activeChat;
    if (!chat) return;
    setUtility({
      eyebrow: t('utility.thisChat'),
      title: t('utility.conversationActions'),
      items: [
        {
          title: chat.archived ? t('utility.backInbox') : t('utility.archive'),
          detail: chat.archived ? t('utility.backInboxDetail') : t('utility.archiveDetail'),
          onSelect: async () => {
            await api(`/v1/chats/${encodeURIComponent(chat.id)}/archive`, {
              method: 'POST',
              body: { archived: !chat.archived },
            });
            setUtility(null);
            inbox.setActiveChat(null);
            await inbox.loadChats(true);
          },
        },
        {
          title: t('utility.refreshConversation'),
          detail: t('utility.refreshConversationDetail'),
          onSelect: async () => {
            setUtility(null);
            await inbox.loadMessages(chat.id);
          },
        },
        {
          title: t('utility.leadContext'),
          detail: t('utility.leadContextDetail'),
          onSelect: () => {
            setUtility(null);
            setContextOpen(true);
          },
        },
        {
          title: t('utility.copyReference'),
          detail: t('utility.copyReferenceDetail'),
          onSelect: async () => {
            try {
              await navigator.clipboard.writeText(chat.id);
              setUtility({ eyebrow: t('utility.thisChat'), title: t('common.copied'), message: chat.id });
            } catch {
              setUtility({ eyebrow: t('utility.thisChat'), title: t('utility.copyReference'), message: chat.id });
            }
          },
        },
      ],
    });
  }

  if (suspended) return <UpgradeWall onSignOut={() => void signOut()} />;

  return (
    <div className="grid h-dvh w-full grid-cols-1 overflow-hidden bg-background pb-16 md:grid-cols-[88px_minmax(280px,340px)_minmax(440px,1fr)] md:pb-0 xl:grid-cols-[88px_minmax(280px,340px)_minmax(440px,1fr)_290px]">
      <Rail active="inbox" onAction={(action) => void onRailAction(action)} />

      <section
        className={cn(
          'grid min-h-0 min-w-0 grid-rows-[auto_auto_auto_auto_auto_auto_auto_minmax(0,1fr)_auto] overflow-hidden border-r border-border bg-white/38 px-4 pt-[22px] pb-3.5',
          mobileView === 'conversation' && 'hidden md:grid',
        )}
      >
        {usageWarning ? (
          <div
            className={cn(
              'mb-2.5 flex items-center gap-2 rounded-[10px] border px-3 py-2 text-[12.5px]',
              usageWarning.danger
                ? 'border-danger/30 bg-danger/10'
                : 'border-[rgba(255,180,0,.35)] bg-[rgba(255,180,0,.12)]',
            )}
          >
            <span className="flex-1">{usageWarning.text}</span>
            <a href="/settings" className="text-xs font-semibold text-inherit no-underline opacity-75 hover:opacity-100">
              {t('plan.seePlan')}
            </a>
          </div>
        ) : (
          <div />
        )}

        {/* Every row below is always rendered (an empty <div /> when hidden) so each
            child keeps its grid track and the chat list stays in the 1fr row.
            A missing placeholder pushes the list into an implicit row, and the
            filter chips then land on top of the first conversations. */}
        {/* The ID/EN pill is hidden on phones inside the app (LanguageSwitch), so no clearance is needed here. */}
        <header className="flex items-center justify-between">
          <div>
            <p className="eyebrow">{t('inbox.eyebrow')}</p>
            <h1 className="m-0 text-3xl tracking-[-.04em]">
              {inbox.tab === 'archived' ? t('inbox.tabArchived') : t('inbox.title')}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setNewChatOpen(true)}
            aria-label={t('inbox.new')}
            className="grid size-9 cursor-pointer place-items-center rounded-xl border-0 bg-ink/6 text-[17px] transition hover:rotate-3 hover:bg-ink/10"
          >
            ＋
          </button>
        </header>

        <SourceTabs active="whatsapp" className="mt-2" />

        <label className="my-2.5 flex items-center gap-2.5 rounded-[13px] border border-border bg-white/55 px-3 py-2.5">
          <span aria-hidden className="text-muted">
            ⌕
          </span>
          <SuggestInput
            type="search"
            value={inbox.search}
            placeholder={t('inbox.search')}
            onChange={inbox.setSearch}
            suggestions={inbox.nameHints}
            className="w-full border-0 bg-transparent text-ink outline-none"
          />
        </label>

        {inbox.numbers.length > 1 ? (
          <NumberTabs numbers={inbox.numbers} value={inbox.numberId} onChange={inbox.setNumberId} />
        ) : (
          <div />
        )}

        <div className="mb-2.5 flex border-b border-border" aria-label={t('inbox.tabs')}>
          {(['inbox', 'archived'] as InboxTab[]).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => inbox.setTab(tab)}
              className={cn(
                'cursor-pointer border-0 border-b-2 bg-transparent px-4 py-3 text-[13px] font-medium transition-colors',
                inbox.tab === tab ? 'border-b-green text-ink' : 'border-b-transparent text-muted hover:text-ink',
              )}
            >
              {tab === 'inbox' ? t('inbox.tabInbox') : t('inbox.tabArchived')}
            </button>
          ))}
        </div>

        {inbox.tab === 'archived' ? (
          <div />
        ) : (
          <div className="mb-2.5 flex gap-1.5">
            {(['all', 'unread', 'qualified'] as InboxFilter[]).map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => inbox.setFilter(filter)}
                className={cn(
                  'cursor-pointer rounded-[9px] border-0 px-[11px] py-[7px] text-xs',
                  inbox.filter === filter ? 'bg-ink text-white' : 'bg-transparent text-muted hover:text-ink',
                )}
              >
                {filter === 'all' ? t('inbox.all') : filter === 'unread' ? t('inbox.unread') : t('inbox.qualified')}
              </button>
            ))}
          </div>
        )}

        <ChatList inbox={{ ...inbox, openChat }} demoMode={Boolean(inbox.whatsapp?.demoMode)} />
      </section>

      <div className={cn('h-full min-h-0 min-w-0', mobileView === 'list' && 'hidden md:block')}>
        <ConversationPane
          inbox={inbox}
          pinnedCount={pinned.length}
          pinnedPreview={pinned[0] ? messagePreview(pinned[0], t) : ''}
          onBack={() => setMobileView('list')}
          onOpenConnection={(id) => openConnection(id ?? null)}
          onOpenMenu={openConversationMenu}
          onToggleContext={() => setContextOpen((open) => !open)}
          onOpenMedia={setMedia}
          onOpenPinned={() =>
            setUtility({
              eyebrow: t('utility.thisChat'),
              title: t('conversation.pinned'),
              items: pinned.map((message) => ({
                title: messagePreview(message, t),
                detail: message.fromMe ? t('group.you') : message.senderName || inbox.activeChat?.name || '',
                onSelect: () => setUtility(null),
              })),
            })
          }
        />
      </div>

      <div className={cn('hidden h-full min-h-0 min-w-0 xl:block', contextOpen ? 'xl:block' : 'xl:hidden')}>
        <ContextPanel
          chat={inbox.activeChat}
          historyLoading={inbox.history.phase === 'loading'}
          reloadToken={routingToken}
          onClose={() => setContextOpen(false)}
          onRoutingSaved={async () => {
            if (inbox.activeChat) await inbox.loadMessages(inbox.activeChat.id);
          }}
        />
      </div>

      <UtilityDialog state={utility} onClose={() => setUtility(null)} />
      <OnboardingDialog whatsappReady={inbox.whatsapp?.phase === 'ready' || inbox.whatsapp?.phase === 'demo'} />
      <MediaViewer target={media} onClose={() => setMedia(null)} />
      <ConnectionDialog
        key={connectionId || 'primary'}
        numbers={inbox.whatsapp?.connections?.filter((item) => item.isActive !== false)}
        onSelectNumber={openConnection}
        open={connectionOpen}
        connectionId={connectionId}
        whatsapp={connectionId ? dialogWhatsapp : inbox.whatsapp}
        qrFromEvent={qrFromEvent}
        onClose={() => {
          setConnectionOpen(false);
          setQrFromEvent(null);
          setConnectionId(null);
          setDialogWhatsapp(null);
        }}
        onReady={() => void inbox.loadChats(true)}
      />
      <NewConversationDialog
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        onCreated={() => void inbox.loadChats(true)}
      />
    </div>
  );
}

/**
 * Kolom tujuan untuk percakapan baru: ketik nomor bebas, atau pilih dari
 * percakapan yang sudah ada.
 *
 * Nomor telepon TIDAK tersimpan di sisi kita — id chat WhatsApp berbentuk
 * `@lid`, bukan nomor. Jadi daftar ini bukan buku kontak ponsel; ini daftar
 * percakapan yang sudah pernah masuk, dan yang dikirim ke server adalah id
 * chat-nya, bukan nomornya. Untuk orang yang belum pernah menghubungi, nomor
 * yang diketik tetap satu-satunya jalan.
 */
function ContactPicker({
  query,
  picked,
  onQuery,
  onPick,
}: {
  query: string;
  picked: { id: string; name: string } | null;
  onQuery: (value: string) => void;
  onPick: (chat: { id: string; name: string }) => void;
}) {
  const { t } = useI18n();
  const [results, setResults] = useState<Chat[]>([]);
  const [open, setOpen] = useState(false);

  // Daftar awal dimuat begitu kolomnya disentuh, jadi memilih orang yang baru
  // saja chat tidak menuntut mengetik apa pun dulu.
  useEffect(() => {
    if (picked) { setResults([]); return; }
    // `dibatalkan` menjaga hasil permintaan lama tidak menimpa yang baru.
    // Membersihkan timer saja tidak cukup: permintaan yang SUDAH terbang tidak
    // ikut dibatalkan, dan yang dikirim untuk kolom kosong bisa mendarat
    // sesudah yang dikirim untuk "Nad" — daftarnya lalu tampak tidak menyaring.
    let dibatalkan = false;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: '6', offset: '0', q: query.trim(), filter: 'all' });
      void api<{ chats?: Chat[] }>(`/v1/chats?${params}`)
        .then((data) => { if (!dibatalkan) setResults(data.chats || []); })
        .catch(() => { if (!dibatalkan) setResults([]); });
    }, 220);
    return () => { dibatalkan = true; clearTimeout(timer); };
  }, [query, picked]);

  const terlihat = open && !picked && results.length > 0;

  return (
    <div className="grid gap-2 text-[13px] font-semibold">
      <span>{t('new.number')}</span>
      <div className="relative">
        <Input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onFocus={() => setOpen(true)}
          // Ditunda supaya klik pada daftar sempat terdaftar sebelum ditutup.
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          inputMode="tel"
          autoComplete="off"
          placeholder={t('new.numberPlaceholder')}
          aria-expanded={terlihat}
        />
        {terlihat ? (
          <ul className="absolute left-0 right-0 top-full z-10 mt-1 max-h-56 list-none overflow-y-auto rounded-app border border-border bg-white p-1 shadow-lg">
            {results.map((chat) => (
              <li key={chat.id}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => { onPick({ id: chat.id, name: chat.name }); setOpen(false); }}
                  className="w-full cursor-pointer rounded-[8px] border-0 bg-transparent px-2 py-1.5 text-left text-xs font-normal hover:bg-warm"
                >
                  <span className="block truncate font-semibold">{chat.name}</span>
                  <span className="block truncate text-[10px] text-muted">{chat.preview}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <small className="text-[10px] font-normal text-muted">
        {picked ? t('new.picked', { name: picked.name }) : t('new.numberHint')}
      </small>
    </div>
  );
}

function NewConversationDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  // Apa yang diketik, dan percakapan yang dipilih dari daftar — kalau ada.
  // Keduanya dipisah karena yang dikirim ke server berbeda: percakapan yang
  // dipilih dikirim lewat id chat-nya, ketikan bebas dikirim apa adanya.
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);

  // Dialog dipakai berulang kali dalam satu sesi; tanpa ini pilihan terakhir
  // masih tertinggal saat dibuka lagi untuk orang yang berbeda.
  useEffect(() => {
    if (!open) { setQuery(''); setPicked(null); setError(''); }
  }, [open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const tujuan = picked?.id || query.trim();
    if (!tujuan) { setError(t('new.numberRequired')); return; }
    setSending(true);
    setError(t('composer.sending'));
    try {
      await api('/v1/messages/send', {
        method: 'POST',
        body: {
          to: tujuan,
          text: String(form.get('text') || '').trim(),
          clientRequestId: crypto.randomUUID(),
        },
      });
      onClose();
      onCreated();
      setError('');
    } catch (caught) {
      setError(messageFromError(caught, ''));
    } finally {
      setSending(false);
    }
  }

  return (
    <DialogShell open={open} onClose={onClose} eyebrow={t('new.eyebrow')} title={t('new.title')}>
      <form onSubmit={submit} className="grid gap-4">
        <ContactPicker
          query={query}
          picked={picked}
          onQuery={(value) => { setQuery(value); setPicked(null); }}
          onPick={(chat) => { setPicked(chat); setQuery(chat.name); }}
        />
        <label className="grid gap-2 text-[13px] font-semibold">
          <span>{t('new.firstMessage')}</span>
          <textarea
            name="text"
            rows={4}
            maxLength={4096}
            required
            placeholder={t('new.placeholder')}
            className="w-full rounded-app border border-input bg-white/60 p-3 text-sm outline-none focus:border-green"
          />
        </label>
        <p role="alert" className="m-0 min-h-[18px] text-[13px] text-danger">
          {error}
        </p>
        <Button type="submit" size="lg" disabled={sending} className="justify-between">
          <span>{t('common.send')}</span>
          <span aria-hidden>→</span>
        </Button>
      </form>
    </DialogShell>
  );
}

function UpgradeWall({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useI18n();
  return (
    <div className="grid min-h-dvh place-items-center bg-ink px-6 text-center text-white">
      <div className="max-w-md">
        <img src="/brand/agnee-mark.svg" alt="" className="mx-auto w-12" />
        <h1 className="mt-6 text-3xl tracking-[-.03em]">{t('upgrade.title').split('<br>').map((line, i) => (
          <span key={i}>
            {i > 0 && <br />}
            {line}
          </span>
        ))}</h1>
        <p className="mt-3 text-white/70">{t('upgrade.copy')}</p>
        <a
          href="https://wa.me/6281218700276?text=Halo%2C%20saya%20mau%20langganan%20Agnee"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-6 inline-block rounded-app bg-lime px-5 py-3 font-semibold text-ink no-underline"
        >
          {t('upgrade.activateBtn')}
        </a>
        {/* Satu email bisa anggota beberapa company. Tanpa ini, company lain yang
            masih aktif tak terjangkau dari layar blokir: satu-satunya jalan keluar
            hanya Sign out, dan login berikutnya bisa jatuh ke company yang sama. */}
        <div className="mt-6 rounded-xl bg-white text-left empty:hidden">
          <CompanySwitcher variant="list" />
        </div>
        <button type="button" onClick={onSignOut} className="mt-4 block w-full cursor-pointer border-0 bg-transparent text-sm text-white/60 underline">
          {t('nav.logout')}
        </button>
      </div>
    </div>
  );
}
