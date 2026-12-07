import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useConfirm } from '@/components/ui/confirm';
import { cn } from '@/lib/utils';
import { AiPausedBar } from './AiPausedBar';
import { PaymentProofBar } from './PaymentProofBar';
import { DeliveryMenu } from './DeliveryMenu';
import { ShareMenu } from './ShareMenu';
import { ReplySuggestionsPanel, useReplySuggestions } from './ReplySuggestions';
import { formatFileSize, messagePreview } from './format';
import type { Attachment, Chat, MediaTarget, Message } from './types';

type Status = { tone: 'idle' | 'sending' | 'success' | 'error'; text: string };

const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024;

function readAttachment(file: File, tooLarge: string, unreadable: string): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      reject(new Error(tooLarge));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(unreadable));
    reader.onload = () =>
      resolve({
        data: String(reader.result).split(',')[1],
        mimetype: file.type || 'application/octet-stream',
        filename: file.name,
        filesize: file.size,
      });
    reader.readAsDataURL(file);
  });
}

export function Composer({
  chat,
  replyingTo,
  onCancelReply,
  onSent,
  onPreviewAttachment,
}: {
  chat: Chat;
  replyingTo: Message | null;
  onCancelReply: () => void;
  onSent: () => Promise<void> | void;
  onPreviewAttachment: (target: MediaTarget) => void;
}) {
  const { t } = useI18n();
  const { user } = useSession();
  const confirm = useConfirm();
  const [text, setText] = useState('');
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [status, setStatus] = useState<Status>({ tone: 'idle', text: '' });
  const [sending, setSending] = useState(false);
  const [routingToken, setRoutingToken] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const suggest = useReplySuggestions(chat.id, chat.timestamp);
  // Kept across retries so a resend of the same text is the same request to the
  // server, not a second message.
  const requestId = useRef<string | null>(null);
  const requestText = useRef<string | null>(null);

  // Opening a conversation leaves the cursor ready to type.
  //
  // Skipped on touch screens: focusing there raises the on-screen keyboard over
  // the messages the person opened the chat to read, and they have to dismiss
  // it before they can see anything.
  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    textarea.current?.focus();
  }, [chat.id]);

  function resetAttachment() {
    setAttachment(null);
    if (fileInput.current) fileInput.current.value = '';
    requestId.current = null;
    requestText.current = null;
  }

  async function pickFile(file: File) {
    try {
      const next = await readAttachment(file, t('composer.tooLarge'), t('composer.unreadable'));
      setAttachment(next);
      requestId.current = null;
      requestText.current = null;
      setStatus({ tone: 'idle', text: '' });
    } catch (error) {
      resetAttachment();
      setStatus({ tone: 'error', text: error instanceof Error ? error.message : String(error) });
    }
  }

  /**
   * Typing a reply by hand while AI still owns the chat used to send
   * silently, leaving routing at 'ai' — the AI could still auto-reply on
   * top, or a later "return to AI" handoff would fire its closing message
   * out of context (found in production: a customer's unanswered question
   * followed a minute later by an unrelated "terima kasih" closing text).
   * Ask once, upfront, instead of sending into that mismatched state.
   */
  async function ensureHumanHandling(): Promise<boolean> {
    const routing = await api<{ routing: { mode: 'ai' | 'human' } }>(
      `/v1/chats/${encodeURIComponent(chat.id)}/routing`,
    ).catch(() => null);
    if (!routing || routing.routing.mode !== 'ai') return true;
    const ok = await confirm.confirm({
      title: t('composer.handoverTitle'),
      message: t('composer.handoverBody', { name: user?.displayName || user?.email || '' }),
      confirmLabel: t('composer.handoverConfirm'),
    });
    if (!ok) return false;
    await api(`/v1/chats/${encodeURIComponent(chat.id)}/routing`, {
      method: 'POST',
      body: { mode: 'human', assigneeUserId: user?.userId || null, autoReturn: true },
    }).catch(() => null);
    return true;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const body = text.trim();
    if ((!body && !attachment) || sending) return;
    if (!(await ensureHumanHandling())) return;
    setSending(true);
    if (requestText.current !== body) {
      requestId.current = crypto.randomUUID();
      requestText.current = body;
    }
    setStatus({ tone: 'sending', text: t('composer.sending') });
    try {
      await api('/v1/messages/send', {
        method: 'POST',
        body: {
          chatId: chat.id,
          text: body,
          clientRequestId: requestId.current,
          quotedMessageId: replyingTo?.id || undefined,
          attachment: attachment || undefined,
        },
      });
      setText('');
      requestId.current = null;
      requestText.current = null;
      onCancelReply();
      resetAttachment();
      suggest.invalidate();
      setStatus({ tone: 'success', text: t('composer.sent') });
      setRoutingToken((token) => token + 1);
      await onSent();
      setTimeout(() => setStatus((current) => (current.tone === 'success' ? { tone: 'idle', text: '' } : current)), 1600);
    } catch {
      // A network or serialization failure can happen after WhatsApp already
      // accepted the message. Reconcile against the history before offering a
      // retry — offering one blindly is how the same message goes out twice.
      let confirmed = false;
      try {
        const recent = await api<{ messages: Message[] }>(
          `/v1/chats/${encodeURIComponent(chat.id)}/messages?limit=30`,
        );
        const now = Date.now() / 1000;
        confirmed = recent.messages.some(
          (message) =>
            message.fromMe &&
            (body ? message.body === body : message.type === attachment?.mimetype.split('/')[0]) &&
            now - Number(message.timestamp || 0) < 90,
        );
      } catch {
        /* keep the original send error */
      }
      if (confirmed) {
        setText('');
        requestId.current = null;
        requestText.current = null;
        onCancelReply();
        resetAttachment();
        setStatus({ tone: 'success', text: t('composer.sent') });
        await onSent();
      } else {
        setStatus({ tone: 'error', text: t('composer.unconfirmed') });
      }
    } finally {
      setSending(false);
    }
  }

  const attachmentKind = attachment?.mimetype.split('/')[0];

  /** Saran dipilih: menggantikan "/" di kotak balasan, belum dikirim. */
  function pickSuggestion(value: string) {
    setText(value.slice(0, 4096));
    requestId.current = null;
    requestText.current = null;
    suggest.close();
    requestAnimationFrame(() => {
      const el = textarea.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  return (
    <div className="min-w-0">
      <PaymentProofBar chatId={chat.id} />
      <AiPausedBar chatId={chat.id} reloadToken={routingToken} />
      <form
        onSubmit={submit}
        className="relative mx-4 mb-[22px] flex min-w-0 flex-wrap items-end gap-2 sm:mx-6 rounded-panel border border-border bg-white/90 px-2.5 py-[9px] shadow-[0_14px_35px_rgba(28,50,42,.08)]"
      >
        <ReplySuggestionsPanel
          state={suggest.state}
          active={suggest.active}
          onHover={suggest.setActive}
          onPick={pickSuggestion}
          onRetry={() => void suggest.load(true)}
          onClose={() => {
            suggest.close();
            textarea.current?.focus();
          }}
        />
        {replyingTo ? (
          <div className="flex w-full min-w-0 items-center justify-between gap-3 border-b border-border px-[9px] pt-[7px] pb-[9px]">
            <div className="grid min-w-0 gap-0.5">
              <strong className="text-[11px] text-green-dark">
                {replyingTo.fromMe ? t('composer.replyingToYou') : t('composer.replyingToCustomer')}
              </strong>
              <span className="truncate text-xs text-muted">{messagePreview(replyingTo, t)}</span>
            </div>
            <button
              type="button"
              onClick={onCancelReply}
              aria-label={t('composer.cancelReply')}
              className="size-7 shrink-0 cursor-pointer rounded-[9px] border-0 bg-ink/6"
            >
              ×
            </button>
          </div>
        ) : null}

        {attachment ? (
          <div className="flex min-h-16 w-full min-w-0 items-center justify-start gap-3 rounded-[13px] bg-ink/[.045] p-2">
            <button
              type="button"
              onClick={() =>
                onPreviewAttachment({
                  kind:
                    attachmentKind === 'image'
                      ? 'image'
                      : attachmentKind === 'video'
                        ? 'video'
                        : attachmentKind === 'audio'
                          ? 'audio'
                          : 'document',
                  src: `data:${attachment.mimetype};base64,${attachment.data}`,
                  title: attachment.filename,
                  filename: attachment.filename,
                })
              }
              aria-label={t('composer.attachmentPreview')}
              className="flex flex-1 cursor-zoom-in items-center gap-[11px] rounded-[10px] border-0 bg-transparent p-0 text-left hover:bg-green/7"
            >
              <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-green/12 text-green-dark">
                {attachmentKind === 'image' ? (
                  <img
                    src={`data:${attachment.mimetype};base64,${attachment.data}`}
                    alt=""
                    className="block size-full object-cover"
                  />
                ) : (
                  <span className="font-mono text-[10px] font-bold">
                    {attachmentKind === 'video' ? '▶' : attachmentKind === 'audio' ? '♫' : 'PDF'}
                  </span>
                )}
              </span>
              <span className="grid min-w-0 flex-1 gap-[3px]">
                <strong className="truncate text-[13px]">{t('composer.attachmentReady')}</strong>
                <span className="truncate text-xs text-muted">
                  {attachment.filename} · {formatFileSize(attachment.filesize)}
                </span>
              </span>
              <span className="pr-1 font-mono text-[9px] font-medium text-green-dark">{t('common.preview')}</span>
            </button>
            <button
              type="button"
              onClick={resetAttachment}
              aria-label={t('composer.removeAttachment')}
              className="size-7 shrink-0 cursor-pointer self-start rounded-[9px] border-0 bg-ink/6"
            >
              ×
            </button>
          </div>
        ) : null}

        <input
          ref={fileInput}
          type="file"
          accept="image/*,video/*,audio/*,application/pdf"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void pickFile(file);
          }}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          aria-label={t('composer.attach')}
          className="size-[38px] shrink-0 cursor-pointer rounded-xl border-0 bg-transparent text-xl text-muted"
        >
          ＋
        </button>
        <DeliveryMenu
          chatId={chat.id}
          onInsert={(snippet) => {
            setText((current) => `${current.trim() ? `${current.trimEnd()}\n\n` : ''}${snippet}`.slice(0, 4096));
            requestId.current = null;
            requestText.current = null;
            textarea.current?.focus();
          }}
        />
        <ShareMenu
          onInsert={(snippet) => {
            setText((current) => `${current.trim() ? `${current.trimEnd()}\n\n` : ''}${snippet}`.slice(0, 4096));
            requestId.current = null;
            requestText.current = null;
            textarea.current?.focus();
          }}
        />
        <textarea
          ref={textarea}
          rows={1}
          maxLength={4096}
          value={text}
          placeholder={t('composer.placeholder')}
          aria-controls={suggest.open ? 'reply-suggestions' : undefined}
          aria-expanded={suggest.open}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            // "/" di kotak kosong membuka saran; teks lain menutupnya.
            if (next === '/' && !attachment) void suggest.load();
            else if (suggest.open && next !== '/') suggest.close();
            if (!sending && event.target.value.trim() !== requestText.current) {
              requestId.current = null;
              requestText.current = null;
              setStatus((current) => (current.tone === 'error' ? { tone: 'idle', text: '' } : current));
            }
          }}
          onKeyDown={(event) => {
            if (suggest.open && !event.nativeEvent.isComposing) {
              const count = suggest.items.length;
              if (event.key === 'Escape') {
                event.preventDefault();
                suggest.close();
                return;
              }
              if (count && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                event.preventDefault();
                suggest.setActive((suggest.active + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
                return;
              }
              if (count && /^[1-3]$/.test(event.key) && Number(event.key) <= count) {
                event.preventDefault();
                pickSuggestion(suggest.items[Number(event.key) - 1].text);
                return;
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault();
                if (count) pickSuggestion(suggest.items[suggest.active].text);
                return;
              }
            }
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit(event);
            }
          }}
          className="max-h-[120px] min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-[9px] leading-[1.4] outline-none"
        />
        <span
          role="status"
          className={cn(
            'max-w-[170px] pb-[11px] font-mono text-[9px] text-muted',
            status.tone === 'error' && 'text-danger',
            status.tone === 'success' && 'text-green-dark',
          )}
        >
          {status.text}
        </span>
        <span className="hidden pb-[11px] font-mono text-[9px] text-[#9aa29e] sm:inline">{t('composer.hint')}</span>
        <button
          type="submit"
          disabled={sending}
          className="h-[38px] min-w-[70px] shrink-0 cursor-pointer rounded-xl border-0 bg-green-dark px-[18px] text-xs font-bold text-white transition hover:-translate-y-px hover:bg-ink"
        >
          {t('common.send')}
        </button>
      </form>
    </div>
  );
}
