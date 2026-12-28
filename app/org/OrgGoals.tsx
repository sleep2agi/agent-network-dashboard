'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import useSWR, { SWRConfig, useSWRConfig } from 'swr';
import { useIsZh } from '../lib/ui-lang';
import CommentMarkdown from '../components/CommentMarkdown';

type Summary = { scope_id: string; goal: string | null; has_doc: boolean; viewer_can: { edit: boolean } };
type Detail = Summary & {
  doc: string | null;
  ancestors: { scope_id: string; name: string; goal: string | null }[];
};
type Index = { root: Summary; departments: Record<string, Summary> };
const Goals = createContext<{ network: string; index: Index } | null>(null);
const button = 'min-h-11 rounded-lg px-2 text-xs font-medium hover:bg-[var(--hover-tint)] disabled:opacity-50 sm:min-h-8';
const field = 'mt-1 block w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-sm text-[var(--fg)] focus:outline-[var(--accent)]';

function url(network: string, scope?: string) {
  return `/api/hub/org-goals${scope ? `/${encodeURIComponent(scope)}` : ''}?network_id=${encodeURIComponent(network)}`;
}

async function request(path: string, init?: RequestInit) {
  const res = await fetch(path, { cache: 'no-store', ...init });
  const data = await res.json();
  if (!res.ok || !data?.ok) throw new Error(String(res.status));
  if (data.supported === false) return null;
  if (data.network_id !== new URL(path, location.origin).searchParams.get('network_id')) throw new Error('network');
  return data;
}

export function OrgGoals({ network, children }: { network: string; children: ReactNode }) {
  // Keep this page's private data out of the shared cache across sessions and networks.
  return <SWRConfig key={network} value={{ provider: () => new Map() }}>
    <GoalIndex network={network}>{children}</GoalIndex>
  </SWRConfig>;
}

function GoalIndex({ network, children }: { network: string; children: ReactNode }) {
  const { data, error } = useSWR<Index | null>(network ? url(network) : null, request, { shouldRetryOnError: false });
  return <Goals.Provider value={data && !error ? { network, index: data } : null}>{children}</Goals.Provider>;
}

export function DepartmentGoal({ id, name }: { id: string; name: string }) {
  const context = useContext(Goals);
  const zh = useIsZh();
  const [open, setOpen] = useState(false);
  const summary = context?.index.departments?.[id];
  if (!summary || summary.scope_id !== id) return null;
  const label = zh ? '近期大目标' : 'Current goal';
  return <>
    <button type="button" aria-label={`${name} · ${label}`} aria-expanded={open} onClick={() => setOpen(!open)}
      className={`${button} bg-[var(--accent)]/10`}>{label} {open ? '▴' : '▾'}</button>
    {open && <div className="min-w-0 basis-full"><GoalCard scope={id} name={name} /></div>}
  </>;
}

type Change = {
  id: string; action: 'create' | 'update' | 'clear'; actor_user_id: string; created_at: string;
  before_goal: string | null; after_goal: string | null; before_doc_len: number; after_doc_len: number;
};

function GoalHistory({ network, scope }: { network: string; scope: string }) {
  const zh = useIsZh();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Change[]>([]);
  const [next, setNext] = useState<number | null>(0);
  const [status, setStatus] = useState<'idle' | 'loading' | 'unsupported' | 'error'>('idle');
  const actions = zh ? { create: '新建', update: '更新', clear: '清空' } : { create: 'Created', update: 'Updated', clear: 'Cleared' };
  const empty = zh ? '未设置' : 'Not set';

  async function load() {
    if (next === null || status === 'loading') return;
    setStatus('loading');
    try {
      const query = new URLSearchParams({ network_id: network, limit: '10', offset: String(next) });
      const page = await request(`/api/hub/org-goals/${encodeURIComponent(scope)}/history?${query}`);
      if (!page) { setStatus('unsupported'); return; }
      if (page.scope_id !== scope || page.offset !== next || !Array.isArray(page.history) ||
          (page.next_offset !== null && (!Number.isSafeInteger(page.next_offset) || page.next_offset <= next))) {
        throw new Error('invalid_history');
      }
      // A new event can shift the offset between pages.
      setRows(prev => Array.from(new Map([...prev, ...page.history].map(row => [row.id, row])).values()));
      setNext(page.next_offset);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  return <div className="mt-1 text-xs">
    <button type="button" className={`${button} text-[var(--fg-muted)]`} aria-expanded={open} onClick={() => {
      setOpen(!open);
      if (!open && next === 0 && status === 'idle') void load();
    }}>{zh ? '变更记录' : 'Change history'} {open ? '▴' : '▾'}</button>
    {open && <div className="max-h-80 overflow-y-auto border-t border-[var(--border)] px-2" aria-busy={status === 'loading'}>
      <ol className="divide-y divide-[var(--border)]">
        {rows.map(row => {
          const stamp = row.created_at.replace(' ', 'T').replace(/(T\d\d:\d\d:\d\d)$/, '$1Z');
          return <li key={row.id} className="space-y-1 py-3 leading-relaxed">
            <div className="flex flex-wrap items-baseline gap-x-2 text-[var(--fg-muted)]">
              <strong className="text-[var(--fg)]">{actions[row.action]}</strong>
              <span>{row.actor_user_id}</span>
              <time dateTime={stamp} className="ml-auto tabular-nums">{new Date(stamp).toLocaleString(zh ? 'zh-CN' : 'en-US')}</time>
            </div>
            {row.before_goal !== row.after_goal && <p>
              <span className="text-[var(--fg-muted)]">{row.before_goal || empty}</span> → {row.after_goal || empty}
            </p>}
            <p className="text-[var(--fg-muted)]">{zh ? '文档字数' : 'Document characters'} · {row.before_doc_len} → {row.after_doc_len}</p>
          </li>;
        })}
      </ol>
      <div role="status" className="py-2 text-[var(--fg-muted)]">
        {status === 'unsupported' ? (zh ? 'Hub 升级至 0.9.21+ 后可查看变更记录' : 'Upgrade Hub to 0.9.21+ to view change history.')
          : status === 'loading' ? (zh ? '加载中…' : 'Loading…')
          : status === 'error' ? <button type="button" className={button} onClick={load}>{zh ? '加载失败，点击重试' : 'Could not load. Retry'}</button>
          : next !== null ? <button type="button" className={button} onClick={load}>{zh ? '加载更多' : 'Load more'}</button>
          : !rows.length && (zh ? '暂无变更记录' : 'No changes yet')}
      </div>
    </div>}
  </div>;
}

export function GoalCard({ scope = 'root', name }: { scope?: string; name?: string }) {
  const context = useContext(Goals);
  const zh = useIsZh();
  const { mutate } = useSWRConfig();
  const path = context && url(context.network, scope);
  const { data, error, mutate: update } = useSWR<Detail | null>(path, request, { shouldRetryOnError: false });
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<{ goal: string; doc: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  if (!context || !path || data === null) return null;
  if (error) return <button className={button} onClick={() => update()}>{zh ? '重新加载目标' : 'Retry loading goal'}</button>;
  if (!data || data.scope_id !== scope) return null;
  const parents = data.ancestors.filter(a => a.goal);
  const editable = data.viewer_can?.edit === true;
  const count = [...(draft?.goal.trim() ?? '')].length;
  const length = [...(draft?.doc ?? '')].length;
  const invalid = count > 200 || length > 20000;
  const template = zh ? '## 阶段重点\n- \n\n## 关键里程碑\n- \n\n## 验收标准\n- ' : '## Priorities\n- \n\n## Milestones\n- \n\n## Success criteria\n- ';

  async function save() {
    if (!editable || !draft || !path || invalid || saving) return;
    setSaving(true);
    setMessage('');
    try {
      const result = await request(path, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal: draft.goal.trim() || null, doc: draft.doc.trim() ? draft.doc : null }),
      });
      if (result?.scope_id !== scope) throw new Error('scope');
      await update(result, false);
      setDraft(null);
      // Refresh the summaries and any open descendants showing this goal.
      void mutate(key => typeof key === 'string' && key.startsWith('/api/hub/org-goals') && key !== path);
    } catch (e) {
      setMessage(e instanceof Error && e.message === '403'
        ? (zh ? '没有编辑权限，请联系管理员。' : 'You no longer have permission to edit this goal.')
        : (zh ? '保存失败，请稍后重试。' : 'Could not save. Please try again.'));
    } finally {
      setSaving(false);
    }
  }

  return <section data-org-goal={scope} className="mb-4 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent)]/5 px-4 py-3 text-sm [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-xs font-semibold text-[var(--fg-muted)]">{name || (zh ? '全网' : 'Network')} · {zh ? '近期大目标' : 'Current goal'}</h2>
      {editable && !draft && <button className={`${button} bg-[var(--accent)]/10`} onClick={() => {
        setDraft({ goal: data.goal ?? '', doc: data.doc ?? '' }); setMessage('');
      }}>{data.goal || data.doc ? (zh ? '编辑' : 'Edit') : (zh ? '写近期大目标' : 'Set goal')}</button>}
    </div>
    {parents.map(a => <p key={a.scope_id} className="mt-1 text-xs text-[var(--fg-muted)]">
      {zh ? `上级目标（${a.name}）：` : `Parent goal (${a.name}): `}{a.goal}
    </p>)}
    {draft && editable ? <fieldset disabled={saving} className="mt-3 min-w-0 space-y-3 text-xs">
      <label className="block">{zh ? '一句话核心目标' : 'Goal in one sentence'} · {count}/200
        <input className={field} aria-invalid={count > 200} value={draft.goal} onChange={e => setDraft({ ...draft, goal: e.target.value })} />
      </label>
      <label className="block">{zh ? '阶段重点' : 'Priorities'} · Markdown · {length}/20000
        <textarea rows={6} className={field} aria-invalid={length > 20000} value={draft.doc} onChange={e => setDraft({ ...draft, doc: e.target.value })} />
      </label>
      <p className="text-[var(--fg-muted)]">{zh
        ? '保存后，本网络所有成员都能在「需求」页查看目标和重点方向。'
        : 'Everyone in this network can read the goal and priorities in Requirements after you save.'}</p>
      {invalid && <p role="alert">{zh ? '字数超出限制，请精简后保存。' : 'Shorten the text before saving.'}</p>}
      {message && <p role="alert">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button className={`${button} mr-auto`} disabled={!!draft.doc.trim()} onClick={() => setDraft({ ...draft, doc: template })}>{zh ? '填入方向模板' : 'Use template'}</button>
        <button className={button} onClick={() => setDraft(null)}>{zh ? '取消' : 'Cancel'}</button>
        <button className={`${button} bg-[var(--accent)]/20`} disabled={invalid} onClick={save}>{zh ? '保存' : 'Save'}</button>
      </div>
    </fieldset> : <>
      <p className="mt-1 font-medium leading-relaxed">{data.goal || (!data.doc && editable && (zh ? '写下一句话，让团队明确下一阶段的重点。' : 'Set a clear priority for your team.'))}</p>
      {data.doc && <>
        <button className={button} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? (zh ? '收起' : 'Collapse') : (zh ? '展开详情' : 'Show details')}</button>
        {expanded && <div className="max-h-96 overflow-auto border-t border-[var(--border)] pt-2"><CommentMarkdown text={data.doc} /></div>}
      </>}
      <GoalHistory key={path} network={context.network} scope={scope} />
    </>}
  </section>;
}
