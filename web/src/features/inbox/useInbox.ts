import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import type { Chat, InboxNumber, Message, WhatsappStatus } from './types';
import { withLocalQrExpiry } from './connection-status';
import { HISTORY_SLOW_MS, HISTORY_TIMEOUT_MS, IDLE_HISTORY, historyErrorKey, mergeHistory, type HistoryState } from './history-status';

export type InboxTab = 'inbox' | 'archived';
export type InboxFilter = 'all' | 'unread' | 'qualified';

const CHAT_PAGE_SIZE = 12;
const MESSAGE_PAGE = 30;
const MESSAGE_CEILING = 600;

// Server sendiri menyerah pada nomor yang lambat setelah ±20 dtk; klien menunggu
// lebih lama dari itu, tapi tidak selamanya — kunci `loadingChats` tidak boleh
// tertahan oleh satu permintaan yang menggantung.
const CHAT_REQUEST_TIMEOUT_MS = 45_000;
const CHAT_SYNC_RETRY_MS = 8_000;

type ChatsResponse = { chats: Chat[]; hasMore: boolean; phase?: string | null; syncing?: boolean; storedOnly?: boolean };
type MessagesResponse = { messages: Message[]; hasMore: boolean };
/** `seen: false` = server sengaja tidak menandainya (agent mengintip chat yang belum diambil). */
type MarkReadResponse = { success: boolean; seen?: boolean; reason?: string };

/**
 * Owns everything the three panes read: the chat list, the open conversation's
 * messages, and the WhatsApp connection phase. Kept in one hook because the
 * server-sent events refresh all three together and splitting them would mean
 * three subscriptions racing each other.
 */
export function useInbox() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [hasMoreChats, setHasMoreChats] = useState(false);
  const [waPhaseForList, setWaPhaseForList] = useState<string | null>(null);
  const [activeChat, setActiveChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  // Status memuat riwayat chat yang terbuka (lihat history-status.ts).
  const [history, setHistory] = useState<HistoryState>(IDLE_HISTORY);
  const historyRun = useRef(0);
  // Riwayat chat yang terbuka dari dua sumber; yang tampil = gabungannya.
  const loaded = useRef<{ chatId: string | null; wa: Message[] | null; waHasMore: boolean; stored: Message[] | null }>({
    chatId: null, wa: null, waHasMore: false, stored: null,
  });
  const [whatsapp, setWhatsapp] = useState<WhatsappStatus | null>(null);
  const [tab, setTab] = useState<InboxTab>('inbox');
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [search, setSearch] = useState('');
  // Tab per nomor: null = semua nomor.
  const [numberId, setNumberId] = useState<string | null>(null);
  const [numbers, setNumbers] = useState<InboxNumber[]>([]);
  // Nama yang pernah tampil di daftar: bahan autosuggest, tetap ada walau daftar sedang tersaring.
  const [nameHints, setNameHints] = useState<string[]>([]);
  const [listError, setListError] = useState<string>();
  // Sebelum balasan pertama tiba, daftar kosong BUKAN berarti tidak ada
  // percakapan — tanpa penanda ini layar menulis "belum ada percakapan".
  const [listLoading, setListLoading] = useState(true);
  // Server sudah menjawab, tapi ada nomor yang belum selesai disinkronkan.
  const [listSyncing, setListSyncing] = useState(false);
  // Daftar berasal dari DB karena nomornya tidak tersambung.
  const [listStoredOnly, setListStoredOnly] = useState(false);
  const loadChatsRef = useRef<(reset?: boolean) => Promise<void>>(async () => {});
  const syncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const messageLimit = useRef(MESSAGE_PAGE);
  const loadingChats = useRef(false);
  const pendingChatReset = useRef(false);
  // Nomor ganti: percakapan yang terbuka milik nomor lain, jadi setelah daftar
  // baru tiba buka percakapan teratasnya (atau kosongkan panel bila tak ada).
  const reselectOnLoad = useRef(false);
  const openChatRef = useRef<(chat: Chat) => Promise<void>>(async () => {});
  const activeChatId = useRef<string | null>(null);
  // Chats the server confirmed it marked read while this tab was open. The
  // unread count comes from WhatsApp and lags behind the read receipt, so a
  // refresh in between would make the badge reappear on a conversation that is
  // plainly open on screen. Not every opened chat lands here: an agent peeking
  // at a conversation nobody has taken leaves it unread on purpose, so masking
  // that one would be a lie.
  const locallyRead = useRef(new Set<string>());

  activeChatId.current = activeChat?.id ?? null;

  const loadChats = useCallback(
    async (reset = false) => {
      if (loadingChats.current) {
        if (reset) pendingChatReset.current = true;
        return;
      }
      loadingChats.current = true;
      if (reset || !chats.length) setListLoading(true);
      // Hasil pemuatan yang dimulai sebelum tab/filter berganti (dan yang
      // sudah dijadwalkan ulang di bawah) tak boleh menimpa daftar terbaru.
      const wantsReset = pendingChatReset.current;
      try {
        const currentCount = reset ? 0 : chats.length;
        const params = new URLSearchParams({
          limit: String(CHAT_PAGE_SIZE),
          offset: String(currentCount),
          q: search.trim(),
          filter: tab === 'archived' ? 'archived' : filter === 'all' ? 'inbox' : filter,
        });
        if (numberId) params.set('connectionId', numberId);
        const data = await api<ChatsResponse>(`/v1/chats?${params}`, {
          signal: AbortSignal.timeout(CHAT_REQUEST_TIMEOUT_MS),
        });
        const received = (data.chats || []).map((chat) =>
          locallyRead.current.has(chat.id) ? { ...chat, unreadCount: 0 } : chat,
        );
        if (pendingChatReset.current && !wantsReset) {
          // Ada permintaan ganti nomor/filter yang menunggu: jawaban ini usang.
          return;
        }
        setChats((current) => (reset ? received : [...current, ...received]));
        if (reset && reselectOnLoad.current) {
          reselectOnLoad.current = false;
          if (received[0]) void openChatRef.current(received[0]);
          else {
            setActiveChat(null);
            setMessages([]);
            setHistory(IDLE_HISTORY);
          }
        }
        setNameHints((current) => {
          const names = new Set(current);
          for (const chat of received) if (chat.name) names.add(chat.name);
          return names.size === current.length ? current : [...names].slice(-500);
        });
        setHasMoreChats(Boolean(data.hasMore));
        // The server returns `phase` instead of an error while WhatsApp is not
        // ready, so an empty list can mean "still connecting" rather than
        // "genuinely no conversations". The empty state needs to tell them apart.
        setWaPhaseForList(data.phase || null);
        setListError(undefined);
        setListSyncing(Boolean(data.syncing));
        if (reset) setListStoredOnly(Boolean(data.storedOnly));
        clearTimeout(syncTimer.current);
        if (data.syncing) {
          syncTimer.current = setTimeout(() => void loadChatsRef.current(true), CHAT_SYNC_RETRY_MS);
        }
      } catch (error) {
        if (reset) setListError(error instanceof Error ? error.message : String(error));
      } finally {
        loadingChats.current = false;
        setListLoading(false);
        if (pendingChatReset.current) {
          pendingChatReset.current = false;
          // Pakai versi terbaru: closure ini masih memegang nomor/filter lama.
          void loadChatsRef.current(true);
        }
      }
    },
    [chats.length, search, tab, filter, numberId],
  );

  loadChatsRef.current = loadChats;
  useEffect(() => () => clearTimeout(syncTimer.current), []);

  /** Tampilkan gabungan riwayat WhatsApp + DB; hasilnya sumber untuk status (stored = ada pesan dari DB). */
  const showLoaded = useCallback((chatId: string) => {
    const l = loaded.current;
    if (l.chatId !== chatId) return null;
    const merged = mergeHistory(l.wa || [], l.stored || [], l.waHasMore);
    setMessages(merged.messages);
    return merged.extraStored > 0 ? ('stored' as const) : ('whatsapp' as const);
  }, []);

  const loadMessages = useCallback(async (chatId: string, options: { run?: number; timeoutMs?: number } = {}) => {
    const data = await api<MessagesResponse>(
      `/v1/chats/${encodeURIComponent(chatId)}/messages?limit=${messageLimit.current}`,
      options.timeoutMs ? { signal: AbortSignal.timeout(options.timeoutMs) } : {},
    );
    if (activeChatId.current !== chatId) return;
    // Jawaban dari pemuatan pertama yang sudah diganti "Coba lagi" diabaikan.
    if (options.run !== undefined && options.run !== historyRun.current) return;
    if (loaded.current.chatId !== chatId) loaded.current = { chatId, wa: null, waHasMore: false, stored: null };
    loaded.current.wa = data.messages || [];
    loaded.current.waHasMore = Boolean(data.hasMore);
    const source = showLoaded(chatId) || 'whatsapp';
    setHistory({ phase: 'done', slow: false, source });
    setHasMoreMessages(Boolean(data.hasMore) && messageLimit.current < MESSAGE_CEILING);
  }, [showLoaded]);

  /**
   * Pemuatan pertama saat chat dibuka: WhatsApp dan DB diminta bersamaan.
   * Riwayat DB tampil lebih dulu bila WhatsApp belum menjawab; status
   * bertahap ("memuat", "masih menghubungi WhatsApp", "riwayat tersimpan")
   * sampai WhatsApp menjawab, gagal, atau lewat batas waktu.
   */
  const openHistory = useCallback(async (chatId: string) => {
    const run = ++historyRun.current;
    const current = () => historyRun.current === run && activeChatId.current === chatId;
    let waAnswered = false;
    loaded.current = { chatId, wa: null, waHasMore: false, stored: null };
    setHistory({ phase: 'loading', slow: false, source: null });
    const slowTimer = setTimeout(() => {
      if (current() && !waAnswered) setHistory((h) => (h.phase === 'loading' ? { ...h, slow: true } : h));
    }, HISTORY_SLOW_MS);
    const stored = api<MessagesResponse>(`/v1/chats/${encodeURIComponent(chatId)}/stored-messages?limit=60`)
      .then((data) => data.messages || [])
      .catch(() => [] as Message[]);
    void stored.then((list) => {
      if (!current() || !list.length || loaded.current.chatId !== chatId) return;
      loaded.current.stored = list;
      const source = showLoaded(chatId);
      if (loaded.current.wa === null) setHasMoreMessages(false);
      setHistory((h) => (h.phase === 'error' ? h : { ...h, source: h.phase === 'loading' ? 'stored' : source }));
    });
    try {
      await loadMessages(chatId, { run, timeoutMs: HISTORY_TIMEOUT_MS });
      waAnswered = true;
    } catch (error) {
      waAnswered = true;
      if (!current()) return;
      const timedOut = error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError');
      const errorKey = historyErrorKey(error instanceof ApiError ? error.status : null, timedOut);
      const fallback = await stored;
      if (!current()) return;
      if (fallback.length) {
        loaded.current.stored = fallback;
        showLoaded(chatId);
        setHasMoreMessages(false);
      }
      setHistory({ phase: 'error', slow: false, source: fallback.length ? 'stored' : null, errorKey });
    } finally {
      clearTimeout(slowTimer);
    }
  }, [loadMessages, showLoaded]);

  const retryHistory = useCallback(async () => {
    if (activeChatId.current) await openHistory(activeChatId.current);
  }, [openHistory]);

  const loadOlderMessages = useCallback(async () => {
    if (!activeChatId.current || !hasMoreMessages) return;
    messageLimit.current = Math.min(messageLimit.current + MESSAGE_PAGE, MESSAGE_CEILING);
    await loadMessages(activeChatId.current);
  }, [hasMoreMessages, loadMessages]);

  /** Pulls the whole history in so a quoted message can be scrolled to. */
  const loadFullHistory = useCallback(async () => {
    if (!activeChatId.current) return;
    messageLimit.current = MESSAGE_CEILING;
    await loadMessages(activeChatId.current);
  }, [loadMessages]);

  const openChat = useCallback(
    async (chat: Chat) => {
      const switching = activeChatId.current !== chat.id;
      if (switching) {
        setMessages([]);
        messageLimit.current = MESSAGE_PAGE;
      }
      setActiveChat(chat);
      activeChatId.current = chat.id;
      sessionStorage.setItem('agnee_active_chat', chat.id);
      // Badge baru diturunkan setelah server memastikan chat ini memang
      // ditandai sudah dibaca. Agent yang mengintip percakapan yang belum
      // diambil siapa pun dijawab `seen: false`: tidak ada centang biru yang
      // dikirim ke customer dan hitungan unread-nya tetap, karena
      // percakapannya masih menunggu seseorang. Menurunkan badge-nya lebih
      // dulu hanya membuat ia melompat balik begitu daftarnya dimuat ulang.
      void api<MarkReadResponse>(`/v1/chats/${encodeURIComponent(chat.id)}/mark-read`, { method: 'POST' })
        .then((result) => {
          if (!result?.seen) return;
          locallyRead.current.add(chat.id);
          setChats((current) =>
            filter === 'unread' && tab === 'inbox'
              ? current.filter((item) => item.id !== chat.id)
              : current.map((item) => (item.id === chat.id ? { ...item, unreadCount: 0 } : item)),
          );
        })
        .catch(() => {});
      if (switching) await openHistory(chat.id);
      else await loadMessages(chat.id).catch(() => {});
    },
    [filter, tab, loadMessages, openHistory],
  );

  openChatRef.current = openChat;

  const changeNumber = useCallback((id: string | null) => {
    setNumberId((current) => {
      if (current !== id) reselectOnLoad.current = true;
      return id;
    });
  }, []);

  const refreshStatus = useCallback(async () => {
    const status = await api<WhatsappStatus>('/v1/whatsapp/status');
    setWhatsapp(withLocalQrExpiry(status));
    return status;
  }, []);

  // Initial workspace load, and the reload after every filter/tab/search change.
  useEffect(() => {
    void loadChats(true);
    // loadChats changes identity with chats.length, which would loop; the inputs
    // that must trigger a reload are listed explicitly instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, filter, search, numberId]);

  useEffect(() => {
    void refreshStatus().catch(() => {});
  }, [refreshStatus]);

  const refreshNumbers = useCallback(async () => {
    try {
      const data = await api<{ numbers: InboxNumber[] }>('/v1/inbox/numbers');
      const list = data.numbers || [];
      setNumbers(list);
      // Nomor yang dihapus tidak boleh meninggalkan tab kosong yang terpilih.
      setNumberId((current) => (current && !list.some((n) => n.id === current) ? null : current));
    } catch {
      /* tab nomor hanya pemanis; inbox tetap jalan tanpanya */
    }
  }, []);

  useEffect(() => {
    void refreshNumbers();
  }, [refreshNumbers]);

  // Restore the conversation that was open before a reload, or fall back to the
  // newest one, once the first page of chats has arrived.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !chats.length || activeChat) return;
    restored.current = true;
    const preferredId = sessionStorage.getItem('agnee_active_chat');
    const preferred = chats.find((chat) => chat.id === preferredId) || chats[0];
    if (preferred) void openChat(preferred);
  }, [chats, activeChat, openChat]);

  return {
    chats,
    hasMoreChats,
    waPhaseForList,
    listError,
    listLoading,
    listSyncing,
    listStoredOnly,
    activeChat,
    setActiveChat,
    messages,
    hasMoreMessages,
    history,
    retryHistory,
    whatsapp,
    setWhatsapp,
    tab,
    setTab,
    filter,
    setFilter,
    search,
    setSearch,
    numberId,
    setNumberId: changeNumber,
    numbers,
    refreshNumbers,
    nameHints,
    loadChats,
    loadMessages,
    loadOlderMessages,
    loadFullHistory,
    openChat,
    refreshStatus,
    locallyRead,
    loadMoreChats: () => loadChats(false),
  };
}

export type InboxApi = ReturnType<typeof useInbox>;
