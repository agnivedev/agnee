import { useEffect, useRef } from 'react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { customerLabel } from '@/lib/customer-label';
import { Avatar } from './Avatar';
import { formatTime } from './format';
import type { Chat } from './types';
import type { InboxApi } from './useInbox';

export function ChatList({ inbox, demoMode }: { inbox: InboxApi; demoMode: boolean }) {
  const { t } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);

  // Infinite scroll: the same "near the end" threshold the vanilla inbox used.
  useEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const onScroll = () => {
      const nearEnd = element.scrollHeight - element.clientHeight - element.scrollTop < 100;
      if (nearEnd && inbox.hasMoreChats) void inbox.loadMoreChats();
    };
    element.addEventListener('scroll', onScroll);
    return () => element.removeEventListener('scroll', onScroll);
  }, [inbox]);

  return (
    <>
      <div ref={listRef} aria-live="polite" className="grid min-h-0 content-start gap-[3px] overflow-y-auto pr-[3px] overscroll-contain">
        {inbox.listStoredOnly && inbox.chats.length && !inbox.listError ? (
          <p role="status" className="mx-1 mb-1 rounded-[10px] border border-[#d59b34]/35 bg-[#d59b34]/10 px-3 py-2 text-[11px] leading-snug text-ink">{t('inbox.storedOnly')}</p>
        ) : null}
        {inbox.listError ? (
          <p className="px-3 py-6 text-center text-xs text-danger">{inbox.listError}</p>
        ) : inbox.chats.length ? (
          inbox.chats.map((chat) => (
            <ChatItem
              key={chat.id}
              chat={chat}
              demoMode={demoMode}
              showNumber={inbox.numbers.length > 1 && !inbox.numberId}
              active={inbox.activeChat?.id === chat.id}
              onSelect={() => void inbox.openChat(chat)}
            />
          ))
        ) : inbox.listLoading || inbox.listSyncing ? (
          <ChatListSkeleton syncing={inbox.listSyncing && !inbox.listLoading} />
        ) : (
          <EmptyInbox inbox={inbox} />
        )}
      </div>
      {inbox.hasMoreChats ? (
        <button
          type="button"
          onClick={() => void inbox.loadMoreChats()}
          className="mt-2 w-full cursor-pointer border-0 bg-transparent p-2.5 font-mono text-[11px] font-medium text-green-dark hover:underline"
        >
          {t('inbox.more')}
        </button>
      ) : null}
    </>
  );
}

/**
 * Kerangka daftar saat percakapan belum tiba. Sengaja bukan teks "kosong":
 * WhatsApp yang baru tersambung bisa butuh puluhan detik, dan daftar kosong
 * pada saat itu terbaca sebagai percakapan yang hilang.
 */
function ChatListSkeleton({ syncing }: { syncing: boolean }) {
  const { t } = useI18n();
  return (
    <div role="status" className="grid gap-[3px]">
      <p className="m-0 px-3 pt-2 pb-1 font-mono text-[11px] text-muted">
        {syncing ? t('inbox.syncing') : t('inbox.loading')}
      </p>
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <div
          key={row}
          aria-hidden
          className="grid min-h-[58px] animate-pulse grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-[9px] px-[9px] py-2 motion-reduce:animate-none"
        >
          <span className="size-[38px] rounded-full bg-ink/8" />
          <span className="grid gap-[7px]">
            <span className={cn('h-[11px] rounded bg-ink/8', row % 2 ? 'w-[55%]' : 'w-[72%]')} />
            <span className={cn('h-[9px] rounded bg-ink/6', row % 3 ? 'w-[84%]' : 'w-[62%]')} />
          </span>
          <span className="h-[9px] w-8 rounded bg-ink/6" />
        </div>
      ))}
    </div>
  );
}

function EmptyInbox({ inbox }: { inbox: InboxApi }) {
  const { t } = useI18n();
  const waNotReady = inbox.waPhaseForList && inbox.waPhaseForList !== 'ready';
  const message = waNotReady
    ? t('inbox.emptyConnecting')
    : inbox.search.trim()
      ? t('inbox.emptySearch')
      : inbox.tab === 'archived'
        ? t('inbox.emptyArchived')
        : inbox.filter === 'qualified'
          ? t('inbox.emptyQualified')
          : inbox.filter === 'unread'
            ? t('inbox.emptyUnread')
            : t('inbox.emptyNone');
  return <div className="px-3 py-[26px] text-center text-xs text-muted">{message}</div>;
}

function ChatItem({
  chat,
  active,
  demoMode,
  showNumber,
  onSelect,
}: {
  chat: Chat;
  active: boolean;
  demoMode: boolean;
  showNumber: boolean;
  onSelect: () => void;
}) {
  const { t } = useI18n();
  const label = customerLabel({ chatId: chat.id, name: chat.name, phone: chat.phone, isGroup: chat.isGroup }, t);
  const preview = chat.preview
    || (chat.unreadCount ? t('inbox.unreadNoPreview', { count: chat.unreadCount }) : t('inbox.noMessageYet'));
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'grid min-h-[58px] w-full cursor-pointer grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-[9px] rounded-[13px] border-0 px-[9px] py-2 text-left transition duration-200',
        active ? 'bg-white shadow-[0_12px_30px_rgba(30,53,45,.09)]' : 'bg-transparent hover:translate-x-[3px] hover:bg-white/70',
      )}
    >
      <Avatar
        name={label.title}
        isGroup={chat.isGroup}
        src={demoMode ? null : `/v1/chats/${encodeURIComponent(chat.id)}/avatar`}
      />
      <span className="min-w-0">
        <strong className="block truncate text-[13px]">
          {label.title}
          {showNumber && chat.connectionLabel ? (
            <span className="ml-1.5 rounded-[5px] bg-ink/[.06] px-1.5 py-px align-middle text-[10px] font-medium text-muted">
              {chat.connectionLabel}
            </span>
          ) : null}
        </strong>
        <span className="mt-[3px] block truncate text-[11px] text-muted">
          {chat.isGroup && chat.lastSenderName ? `${chat.lastSenderName} ▸ ${preview}` : preview}
        </span>
      </span>
      <span className="flex h-full flex-col items-end justify-between font-mono text-[10px] text-muted">
        <time>{formatTime(chat.timestamp)}</time>
        <span className="flex min-h-[19px] items-center justify-end gap-[5px]">
          {chat.pinned ? (
            <span className="grid size-[18px] place-items-center text-muted" title={t('chat.pinned')} aria-label={t('chat.pinned')}>
              <svg viewBox="0 0 24 24" aria-hidden className="size-[15px] fill-none stroke-current stroke-[1.8]" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7 3h10l-2 3v5l3 4v2H6v-2l3-4V6L7 3Zm5 14v4" />
              </svg>
            </span>
          ) : null}
          {chat.unreadCount ? (
            <b className="grid h-[19px] min-w-[19px] place-items-center rounded-[9px] bg-green font-semibold text-[#071d13]">
              {chat.unreadCount}
            </b>
          ) : null}
        </span>
      </span>
    </button>
  );
}
