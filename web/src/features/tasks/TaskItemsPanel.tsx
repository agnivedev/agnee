import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, messageFromError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { subscribeLiveEvent } from '@/lib/live-events';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { inputClass } from '@/components/ui/input';
import { SuggestInput } from '@/components/ui/suggest-input';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { customerLabel } from '@/lib/customer-label';

export type ItemFilter = 'mine' | 'ai' | 'from_ai' | 'department';

type Item = {
  id: string;
  source: 'task' | 'department_question';
  title: string;
  body: string;
  assigneeKind: 'user' | 'department' | 'ai';
  assigneeId: string | null;
  assigneeName: string | null;
  chatId: string | null;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  dueAt: string | null;
  status: 'open' | 'done' | 'cancelled';
  createdByKind: 'user' | 'ai';
  createdByName: string | null;
  result: string | null;
  execStatus: 'queued' | 'running' | 'sent' | 'needs_human' | 'failed' | null;
  overdue: boolean;
};

type Department = { id: string; name: string };
type Member = { id: string; displayName: string; role: string; status: string };
type Chat = { id: string; name?: string | null };
type Settings = { aiTaskCreate: boolean; aiTaskRun: boolean; aiTaskDailyLimit: number | null; dailyLimitEffective: number };

const PRIORITIES: Item['priority'][] = ['urgent', 'high', 'normal', 'low'];

const selectClass = 'min-h-[34px] rounded-[10px] border border-border bg-white px-2 py-1 font-mono text-xs font-semibold text-[#285248]';

/**
 * Task bebas dua arah (P4): untuk saya, untuk AI, dari AI, per departemen. Pertanyaan departemen dari AI ikut
 * tampil di sini sebagai baca-saja; jawabannya tetap lewat jalur departemen.
 */
export function TaskItemsPanel({ filter, members }: { filter: ItemFilter; members: Member[] }) {
  const { t, dateLocale } = useI18n();
  const { isSupervisor } = useSession();
  const navigate = useNavigate();
  const [items, setItems] = useState<Item[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [departmentId, setDepartmentId] = useState('');
  const [includeClosed, setIncludeClosed] = useState(false);
  const [status, setStatus] = useState(t('common.loading'));
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ filter, includeClosed: String(includeClosed) });
      if (filter === 'department' && departmentId) query.set('departmentId', departmentId);
      const data = await api<{ tasks: Item[]; departments: Department[] }>(`/v1/tasks/items?${query.toString()}`);
      setItems(data.tasks || []);
      setDepartments(data.departments || []);
      setStatus('');
    } catch (error) {
      setStatus(messageFromError(error, ''));
    }
  }, [filter, includeClosed, departmentId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => subscribeLiveEvent('task', () => { void load(); }), [load]);
  useEffect(() => subscribeLiveEvent('department_question', () => { void load(); }), [load]);

  async function change(item: Item, next: Item['status']) {
    setBusy(item.id);
    try {
      await api(`/v1/tasks/items/${item.id}`, { method: 'PATCH', body: { status: next } });
      await load();
    } catch (error) {
      setStatus(messageFromError(error, ''));
    } finally {
      setBusy(null);
    }
  }

  function openChat(chatId: string) {
    const title = customerLabel({ chatId, name: null }, t).title;
    navigate(`/?chat=${encodeURIComponent(chatId)}&title=${encodeURIComponent(title)}`);
  }

  return (
    <section className="mt-6 md:mt-8 md:rounded-panel md:border md:border-border md:bg-card md:p-5">
      <div className="flex flex-wrap items-center gap-3">
        {filter === 'department' ? (
          <select
            value={departmentId}
            onChange={(event) => setDepartmentId(event.target.value)}
            className={selectClass}
            aria-label={t('tasks.items.allDepartments')}
          >
            <option value="">{t('tasks.items.allDepartments')}</option>
            {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
          </select>
        ) : null}
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={includeClosed} onChange={(event) => setIncludeClosed(event.target.checked)} />
          {t('tasks.items.showClosed')}
        </label>
        <span className="font-mono text-xs font-semibold text-muted">{t('tasks.count', { count: items.length })}</span>
        <span className="flex-1" />
        <Button size="sm" onClick={() => setCreating(true)}>{t('tasks.items.new')}</Button>
      </div>

      {filter === 'ai' && isSupervisor ? <AiSettingsCard /> : null}

      {status ? <p className="mt-3 mb-0 text-[13px] text-muted">{status}</p> : null}

      {items.length ? (
        <div className="mt-4 grid gap-2">
          {items.map((item) => {
            const readOnly = item.source === 'department_question';
            const closed = item.status !== 'open';
            return (
              <div
                key={`${item.source}:${item.id}`}
                className={cn(
                  'grid gap-1.5 rounded-xl border border-border bg-white p-3',
                  closed && 'opacity-60',
                  item.overdue && 'border-[#c0392b]/60',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="min-w-0 flex-1 text-sm">{item.title}</strong>
                  {item.overdue ? <Badge tone="danger">{t('tasks.items.overdue')}</Badge> : null}
                  {readOnly ? <Badge>{t('tasks.items.question')}</Badge> : null}
                  {item.createdByKind === 'ai' && !readOnly ? <Badge>{t('tasks.items.fromAi')}</Badge> : null}
                  {item.priority !== 'normal' ? <Badge>{t(`tasks.priority.${item.priority}`)}</Badge> : null}
                  {item.execStatus ? <Badge tone={item.execStatus === 'needs_human' || item.execStatus === 'failed' ? 'danger' : undefined}>{t(`tasks.exec.${item.execStatus}`)}</Badge> : null}
                  {closed ? <Badge>{t(`tasks.itemStatus.${item.status}`)}</Badge> : null}
                </div>
                {item.body ? <p className="m-0 text-xs text-muted">{item.body}</p> : null}
                {item.result ? <p className="m-0 text-xs"><span className="font-semibold">{t('tasks.items.result')}:</span> {item.result}</p> : null}
                <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-muted">
                  <span>{item.assigneeName || t('tasks.items.unknown')}</span>
                  <span>{item.dueAt ? new Date(item.dueAt).toLocaleString(dateLocale) : t('tasks.items.noDue')}</span>
                  {item.chatId ? (
                    <button type="button" onClick={() => openChat(item.chatId as string)} className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[10px] font-semibold text-green-dark underline">
                      {t('tasks.items.openChat')}
                    </button>
                  ) : null}
                  <span className="flex-1" />
                  {!readOnly ? (
                    <span className="flex gap-2">
                      {item.status === 'open' ? (
                        <>
                          <Button size="sm" disabled={busy === item.id || item.execStatus === 'running'} onClick={() => void change(item, 'done')}>{t('tasks.items.done')}</Button>
                          <Button size="sm" variant="outline" disabled={busy === item.id || item.execStatus === 'running'} onClick={() => void change(item, 'cancelled')}>{t('tasks.items.cancel')}</Button>
                        </>
                      ) : (
                        <Button size="sm" variant="outline" disabled={busy === item.id} onClick={() => void change(item, 'open')}>{t('tasks.items.reopen')}</Button>
                      )}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-4 mb-0 text-[13px] text-muted">{t('tasks.items.empty')}</p>
      )}

      <CreateDialog
        open={creating}
        members={members}
        departments={departments}
        defaultKind={filter === 'ai' ? 'ai' : filter === 'department' ? 'department' : 'user'}
        onClose={() => setCreating(false)}
        onCreated={(warning) => { setCreating(false); void load().then(() => { if (warning) setStatus(warning); }); }}
      />
    </section>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone?: 'danger' }) {
  return (
    <span className={cn(
      'rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold',
      tone === 'danger' ? 'border-[#c0392b]/50 text-[#c0392b]' : 'border-border text-[#285248]',
    )}
    >
      {children}
    </span>
  );
}

/** Saklar eksekusi AI per company: hanya supervisor melihatnya; semua mati bawaan. */
function AiSettingsCard() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void api<Settings>('/v1/tasks/settings').then(setSettings).catch((e) => setError(messageFromError(e, '')));
  }, []);

  async function save(patch: Partial<Pick<Settings, 'aiTaskCreate' | 'aiTaskRun' | 'aiTaskDailyLimit'>>) {
    try {
      setSettings(await api<Settings>('/v1/tasks/settings', { method: 'PUT', body: patch }));
      setError('');
    } catch (e) {
      setError(messageFromError(e, ''));
    }
  }

  if (!settings) return error ? <p className="mt-3 mb-0 text-[13px] text-muted">{error}</p> : null;
  return (
    <div className="mt-4 grid gap-2 rounded-xl border border-border bg-white p-3">
      <h3 className="m-0 text-sm">{t('tasks.settings.title')}</h3>
      <label className="flex items-center gap-3 text-[13px]">
        <Switch checked={settings.aiTaskCreate} onChange={(next) => void save({ aiTaskCreate: next })} label={t('tasks.settings.create')} />
        {t('tasks.settings.create')}
      </label>
      <label className="flex items-center gap-3 text-[13px]">
        <Switch checked={settings.aiTaskRun} onChange={(next) => void save({ aiTaskRun: next })} label={t('tasks.settings.run')} />
        {t('tasks.settings.run')}
      </label>
      <label className="flex items-center gap-3 text-[13px]">
        <input
          type="number"
          min={1}
          max={100}
          value={settings.aiTaskDailyLimit ?? settings.dailyLimitEffective}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isInteger(value) && value >= 1 && value <= 100) void save({ aiTaskDailyLimit: value });
          }}
          className="w-20 rounded-[10px] border border-border bg-white px-2 py-1 font-mono text-xs"
          aria-label={t('tasks.settings.limit')}
        />
        {t('tasks.settings.limit')}
      </label>
      <p className="m-0 text-xs text-muted">{t('tasks.settings.hint')}</p>
      {error ? <p className="m-0 text-xs text-[#c0392b]">{error}</p> : null}
    </div>
  );
}

function CreateDialog({
  open, members, departments, defaultKind, onClose, onCreated,
}: {
  open: boolean;
  members: Member[];
  departments: Department[];
  defaultKind: 'user' | 'department' | 'ai';
  onClose: () => void;
  onCreated: (warning?: string) => void;
}) {
  const { t } = useI18n();
  const { isSupervisor } = useSession();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<'user' | 'department' | 'ai'>(defaultKind);
  const [assigneeId, setAssigneeId] = useState('');
  const [priority, setPriority] = useState<Item['priority']>('normal');
  const [dueAt, setDueAt] = useState('');
  const [query, setQuery] = useState('');
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setKind(!isSupervisor && defaultKind === 'ai' ? 'user' : defaultKind); setNote(''); } }, [open, defaultKind, isSupervisor]);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      void api<{ chats: Chat[] }>(`/v1/chats?filter=all&limit=25&q=${encodeURIComponent(query.trim())}`)
        .then((data) => setChats(data.chats || []))
        .catch(() => setChats([]));
    }, 220);
    return () => clearTimeout(timer);
  }, [open, query]);

  const ready = Boolean(title.trim()) && (kind === 'ai' ? Boolean(chatId) : Boolean(assigneeId));

  async function submit() {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = { title: title.trim(), assigneeKind: kind, priority };
      if (body.trim()) payload.body = body.trim();
      if (kind !== 'ai') payload.assigneeId = assigneeId;
      if (chatId) payload.chatId = chatId;
      if (dueAt) payload.dueAt = new Date(dueAt).toISOString();
      const result = await api<{ warning?: string }>('/v1/tasks/items', { method: 'POST', body: payload });
      setTitle(''); setBody(''); setAssigneeId(''); setChatId(''); setDueAt('');
      onCreated(result.warning);
    } catch (error) {
      setNote(messageFromError(error, ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} labelledBy="task-new-title">
      <div className="grid gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="task-new-title" className="m-0 text-lg">{t('tasks.items.newTitle')}</h2>
          <DialogClose onClick={onClose} label={t('common.close')} />
        </div>
        <input className={inputClass} value={title} maxLength={140} onChange={(event) => setTitle(event.target.value)} placeholder={t('tasks.items.title')} aria-label={t('tasks.items.title')} />
        <textarea className={cn(inputClass, 'min-h-20 resize-y')} value={body} maxLength={1000} onChange={(event) => setBody(event.target.value)} placeholder={t('tasks.items.body')} aria-label={t('tasks.items.body')} />
        <div className="flex flex-wrap items-center gap-2">
          <select className={selectClass} value={kind} aria-label={t('tasks.items.forWhom')} onChange={(event) => { setKind(event.target.value as typeof kind); setAssigneeId(''); }}>
            <option value="user">{t('tasks.items.kind.user')}</option>
            <option value="department">{t('tasks.items.kind.department')}</option>
            {isSupervisor ? <option value="ai">{t('tasks.items.kind.ai')}</option> : null}
          </select>
          {kind === 'user' ? (
            <select className={selectClass} value={assigneeId} aria-label={t('tasks.items.pickMember')} onChange={(event) => setAssigneeId(event.target.value)}>
              <option value="">{t('tasks.items.pickMember')}</option>
              {members.map((member) => <option key={member.id} value={member.id}>{member.displayName}</option>)}
            </select>
          ) : null}
          {kind === 'department' ? (
            <select className={selectClass} value={assigneeId} aria-label={t('tasks.items.pickDepartment')} onChange={(event) => setAssigneeId(event.target.value)}>
              <option value="">{t('tasks.items.pickDepartment')}</option>
              {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
            </select>
          ) : null}
          <select className={selectClass} value={priority} aria-label={t('tasks.items.priority')} onChange={(event) => setPriority(event.target.value as Item['priority'])}>
            {PRIORITIES.map((option) => <option key={option} value={option}>{t(`tasks.priority.${option}`)}</option>)}
          </select>
          <input type="datetime-local" className={selectClass} value={dueAt} aria-label={t('tasks.items.due')} onChange={(event) => setDueAt(event.target.value)} />
        </div>
        <p className="m-0 text-xs text-muted">{t('tasks.items.chat')}</p>
        <SuggestInput
          type="search"
          value={query}
          onChange={setQuery}
          suggestions={chats.map((chat) => chat.name)}
          placeholder={t('tasks.searchChats')}
          aria-label={t('tasks.searchChats')}
          className={inputClass}
        />
        <div className="max-h-[24vh] overflow-auto rounded-xl border border-border bg-white">
          {chats.length ? (
            <ul className="m-0 grid list-none gap-0 p-0">
              {chats.map((chat) => (
                <li key={chat.id}>
                  <button
                    type="button"
                    onClick={() => setChatId(chatId === chat.id ? '' : chat.id)}
                    className={cn('w-full cursor-pointer border-0 px-3 py-2 text-left text-[13px]', chatId === chat.id ? 'bg-[#eef5ee] font-semibold' : 'bg-transparent')}
                  >
                    {chat.name || chat.id.replace(/@.*$/, '')}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 px-3 py-3 text-[13px] text-muted">{t('tasks.searchEmpty')}</p>
          )}
        </div>
        {note ? <p className="m-0 text-[13px] text-muted">{note}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button disabled={!ready || busy} onClick={() => void submit()}>{t('tasks.items.create')}</Button>
        </div>
      </div>
    </Dialog>
  );
}
