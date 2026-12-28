'use client';

import { useEffect, useState } from 'react';
import CommentMarkdown from '../components/CommentMarkdown';
import { useIsZh } from '../lib/ui-lang';
import { orderedGoals, readGoals, readLegacyGoals, type BoardGoal, type GoalCatalog } from '../lib/board-org-goals';
import type { RequirementProject } from '../lib/requirement-projects';
import type { Catalog } from './ProjectFilter';

// Organization visibility is independent of project grants. A project error
// must not hide a valid goal, and a mismatched catalog must never be rendered.
export function BoardOrgGoals({ networkId, catalog, projectId }: {
  networkId: string; catalog: Catalog; projectId: string;
}) {
  if (!networkId || catalog.status === 'loading' || catalog.status === 'mismatch' ||
      (catalog.status === 'failed' && catalog.code === 401)) return null;
  const project = catalog.status === 'ready' ? catalog.projects.find(p => p.id === projectId) : undefined;
  if (catalog.status === 'ready' && catalog.goals) {
    return <GoalBar key={projectId} network={networkId} data={catalog.goals} project={project} />;
  }
  return <LegacyGoals network={networkId} project={project} />;
}

const retryStyle = 'inline-flex min-h-11 items-center text-sm text-[var(--hl)] underline';

function LegacyGoals({ network, project }: { network: string; project?: RequirementProject }) {
  const zh = useIsZh();
  const [result, setResult] = useState<GoalCatalog | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readLegacyGoals(network, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(() => {
      if (!controller.signal.aborted) setResult(null);
    });
    return () => controller.abort();
  }, [network, attempt]);

  if (result === undefined) return null;
  if (!result) return <button type="button" className={retryStyle} onClick={() => { setResult(undefined); setAttempt(n => n + 1); }}>
    {zh ? '近期目标读取失败，重试' : 'Could not load goals. Retry'}
  </button>;
  return <GoalBar key={project?.id} network={network} data={result} project={project} />;
}

function GoalBar({ network, data, project }: { network: string; data: GoalCatalog; project?: RequirementProject }) {
  const zh = useIsZh();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState('');
  const { rows, primary } = orderedGoals(data, project);
  if (!rows.length) return null;
  const selected = rows.find(g => g.scope_id === scope) ?? primary ?? rows[0];
  const label = (g: BoardGoal) => g.scope_id === 'root' ? (zh ? '全网组织' : 'Organization') : g.path.join(' / ') || g.name;
  const summary = primary
    ? [primary.scope_id !== 'root' && primary.name, primary.goal || (zh ? '近期重点方向' : 'Priorities')].filter(Boolean).join(' · ')
    : rows.slice(0, 3).map(label).join(' · ');
  const title = zh ? '组织近期大目标' : 'Organization goals';
  return (
    <section aria-label={title} data-testid="board-org-goals"
      className="mb-3 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--fg)]">
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
        className="flex min-h-11 w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-[var(--hover-tint)] focus-visible:outline-2 focus-visible:outline-[var(--hl)]">
        <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <span className="shrink-0 text-xs font-medium text-[var(--hl)]">{title}</span>
          {!open && <span className="truncate text-sm">{summary}</span>}
        </span>
        {rows.length > 1 && <span className="shrink-0 text-xs text-[var(--fg-muted)]">{zh ? '共 ' + rows.length + ' 项' : rows.length + ' goals'}</span>}
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" className={open ? 'rotate-180' : ''}>
          <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && <div className="min-w-0 border-t border-[var(--border)] px-3 py-3">
        {rows.length > 1 ? (
          <select value={selected.scope_id} aria-label={zh ? '查看组织或团队目标' : 'Choose organization or team'} onChange={e => setScope(e.target.value)}
            className="min-h-11 max-w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-sm sm:min-h-9">
            {rows.map(g => <option key={g.scope_id} value={g.scope_id}>{label(g)}</option>)}
          </select>
        ) : <div className="break-words text-xs text-[var(--fg-muted)]">{label(selected)}</div>}
        <GoalText key={selected.scope_id} network={network} scope={selected.scope_id} />
      </div>}
    </section>
  );
}

function GoalText({ network, scope }: { network: string; scope: string }) {
  const zh = useIsZh();
  const [result, setResult] = useState<{ goal: string | null; doc: string | null } | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readGoals<{ goal: string | null; doc: string | null }>(network, scope, controller.signal).then(detail => {
      if (!controller.signal.aborted) setResult(detail);
    }).catch(() => {
      if (!controller.signal.aborted) setResult(null);
    });
    return () => controller.abort();
  }, [network, scope, attempt]);
  if (result === undefined) return <p role="status" className="mt-3 text-sm">{zh ? '正在读取目标…' : 'Loading goal…'}</p>;
  if (!result) return <div><button type="button" className={retryStyle} onClick={() => { setResult(undefined); setAttempt(n => n + 1); }}>
    {zh ? '目标读取失败，重试' : 'Could not load this goal. Retry'}
  </button></div>;
  return <div data-testid="board-org-goal-detail" className="mt-3 max-h-80 overflow-auto [overflow-wrap:anywhere]">
    {result.goal && <h2 className="text-base font-semibold">{result.goal}</h2>}
    {result.doc && <CommentMarkdown text={result.doc} />}
    {!result.goal && !result.doc && <p className="text-sm">{zh ? '当前目标已清空' : 'This goal has been cleared'}</p>}
  </div>;
}
