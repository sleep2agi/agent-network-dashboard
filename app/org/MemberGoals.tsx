'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import useSWR, { SWRConfig } from 'swr';
import { useIsZh } from '../lib/ui-lang';
import { goalPatch, type KeyResult } from './member-goal';

type Goal = {
  user_id: string; goal: string | null; period: string | null;
  okrs: KeyResult[]; viewer_can: { edit: boolean };
};
type Index = { self_user_id: string | null; self_can_edit: boolean; items: Record<string, Goal> };
type State = { network: string; index: Index; publish: (goal: Goal) => void };
const Context = createContext<State | null>(null);
const button = 'rounded-lg px-2 min-h-11 sm:min-h-8 text-xs font-medium hover:bg-[var(--hover-tint)] disabled:opacity-50';
const input = 'min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-sm focus:outline-[var(--accent)]';

async function request(network: string, target?: string, body?: unknown) {
  const path = `/api/hub/member-goals${target ? `/${encodeURIComponent(target)}` : ''}`;
  const response = await fetch(`${path}?network_id=${encodeURIComponent(network)}`, {
    cache: 'no-store',
    ...(body ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (data?.supported === false) return null;
  if (!response.ok || !data?.ok || data.network_id !== network) throw new Error(String(response.status));
  return data;
}

export function MemberGoals({ network, children }: { network: string; children: ReactNode }) {
  return <SWRConfig key={network} value={{ provider: () => new Map() }}>
    <MemberIndex network={network}>{children}</MemberIndex>
  </SWRConfig>;
}

function MemberIndex({ network, children }: { network: string; children: ReactNode }) {
  const { data, error, mutate } = useSWR<Index | null>(network ? ['member-goals', network] : null,
    () => request(network), { shouldRetryOnError: false });
  function publish(goal: Goal) {
    void mutate(prev => prev && ({ ...prev, items: { ...prev.items, [goal.user_id]: goal } }), false);
  }
  return <Context.Provider value={data && !error ? { network, index: data, publish } : null}>{children}</Context.Provider>;
}

export function MemberGoal({ userId }: { userId?: string }) {
  const ctx = useContext(Context);
  const id = userId ?? ctx?.index.self_user_id;
  if (!ctx || !id || !/^u_[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  return <GoalRow key={id} ctx={ctx} id={id} self={!userId} />;
}

function GoalRow({ ctx, id, self }: { ctx: State; id: string; self: boolean }) {
  const zh = useIsZh();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const target = self ? 'me' : id;
  const summary = ctx.index.items[id];
  // The index can omit unfilled members. Resolve permissions only when opened.
  const { data, error } = useSWR<Goal | null>(!summary && open ? ['member-goal', ctx.network, id] : null,
    () => request(ctx.network, target), { shouldRetryOnError: false });
  const item = summary ?? data;
  if (item === null || (item && item.user_id !== id)) return null;
  const editable = item?.viewer_can?.edit === true && (!self || ctx.index.self_can_edit);
  const label = self ? (zh ? '我的近期目标与 OKR' : 'My goals & OKRs') : (zh ? '近期目标' : 'Goal');
  const krs = item?.okrs ?? [];
  const filled = item?.goal || krs.length;
  return <section data-member-goal={target} className={`min-w-0 text-xs [overflow-wrap:anywhere] ${self ? 'mb-4 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-2' : 'mt-1'}`}>
    <div className="flex flex-wrap items-center gap-1">
      <button className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-2 text-left sm:min-h-8" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="font-semibold text-[var(--fg-muted)]">{label}</span>
        {item?.period && <span className="rounded bg-[var(--accent)]/10 px-2 py-1">{item.period}</span>}
        {item?.goal && <span className={`min-w-0 ${open ? '' : 'line-clamp-2'}`}>{item.goal}</span>}
        <span className="text-[var(--fg-muted)]">{krs.length > 0 && `${krs.length} KR `}{open ? '▴' : '▾'}</span>
      </button>
      {editable && !editing && <button className={`${button} bg-[var(--accent)]/10`} onClick={() => setEditing(true)}>
        {filled ? (zh ? '编辑' : 'Edit') : (zh ? '填写目标' : 'Set goal')}
      </button>}
    </div>
    {editing && editable && item ? <Editor item={item} cancel={() => setEditing(false)} save={async patch => {
      const saved = await request(ctx.network, target, patch);
      if (saved?.user_id !== id) throw new Error('target');
      ctx.publish(saved);
      setEditing(false);
      setOpen(true);
    }} /> : open && <div className="space-y-2 pb-2">
      {!item && <p>{error ? (zh ? '暂时无法读取目标' : 'Could not load goal') : (zh ? '加载中…' : 'Loading…')}</p>}
      {item && !krs.length && <p className="text-[var(--fg-muted)]">{zh ? '还没有填写关键结果' : 'No key results yet'}</p>}
      {krs.map((kr, i) => <div key={kr.id ?? i} className="flex items-center gap-2">
        <span className="text-[var(--fg-muted)]">KR{i + 1}</span><span className="min-w-0 flex-1">{kr.text}</span>
        {kr.progress != null && <span className="w-16 shrink-0 text-right tabular-nums sm:w-24">
          {kr.progress}%
          <span role="progressbar" aria-label={`KR${i + 1} · ${kr.text}`} aria-valuenow={kr.progress}
            className="mt-1 block h-1 overflow-hidden rounded-full bg-[var(--fg-muted)]/30">
            <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${kr.progress}%` }} />
          </span>
        </span>}
      </div>)}
    </div>}
  </section>;
}

function Editor({ item, cancel, save }: { item: Goal; cancel: () => void; save: (patch: NonNullable<ReturnType<typeof goalPatch>>) => Promise<void> }) {
  const zh = useIsZh();
  const [period, setPeriod] = useState(item.period ?? '');
  const [goal, setGoal] = useState(item.goal ?? '');
  const [okrs, setOkrs] = useState(item.okrs);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const patch = goalPatch({ period: period.trim() || null, goal: goal.trim() || null, okrs });
  function change(index: number, update: Partial<KeyResult>) {
    setOkrs(okrs.map((kr, i) => i === index ? { ...kr, ...update } : kr));
  }
  return <form onSubmit={async event => {
    event.preventDefault();
    if (busy || !patch) return;
    setBusy(true);
    setMessage('');
    try { await save(patch); } catch (e) {
      setMessage(e instanceof Error && e.message === '403' ? (zh ? '没有编辑权限' : 'Permission denied') : (zh ? '保存失败，请重试' : 'Could not save. Try again.'));
    } finally { setBusy(false); }
  }}>
    <fieldset disabled={busy} className="min-w-0 space-y-3 py-3">
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
        <label>{zh ? '周期' : 'Period'} · {[...period.trim()].length}/32<input className={input} value={period} onChange={e => setPeriod(e.target.value)} /></label>
        <label>{zh ? '核心目标' : 'Objective'} · {[...goal.trim()].length}/200<input className={input} value={goal} onChange={e => setGoal(e.target.value)} /></label>
      </div>
      {okrs.map((kr, i) => <div className="flex flex-wrap items-end gap-2" key={kr.id ?? i}>
        <label className="min-w-0 basis-full sm:flex-1">KR{i + 1} · {[...kr.text.trim()].length}/200<input className={input} value={kr.text} onChange={e => change(i, { text: e.target.value })} /></label>
        <label className="w-24">{zh ? '进度' : 'Progress'} (%)<input type="number" min={0} max={100} step={1} className={input} value={kr.progress ?? ''} onChange={e => change(i, { progress: e.target.value === '' ? null : e.target.valueAsNumber })} /></label>
        <button type="button" className={button} onClick={() => setOkrs(okrs.filter((_, j) => j !== i))}>{zh ? '移除' : 'Remove'}</button>
      </div>)}
      {!patch && <p role="alert">{zh ? '请检查字数，进度需为 0–100 的整数。' : 'Check lengths and enter whole percentages from 0 to 100.'}</p>}
      {message && <p role="alert">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={`${button} mr-auto`} disabled={okrs.length >= 8} onClick={() => setOkrs([...okrs, { text: '', progress: null }])}>+ {zh ? '关键结果' : 'Add KR'} ({okrs.length}/8)</button>
        <button type="button" className={button} onClick={cancel}>{zh ? '取消' : 'Cancel'}</button>
        <button type="submit" className={`${button} bg-[var(--accent)]/20`} disabled={!patch}>{zh ? '保存' : 'Save'}</button>
      </div>
    </fieldset>
  </form>;
}
