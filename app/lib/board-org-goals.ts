import type { RequirementProject } from './requirement-projects';

type Department = { id: string; name: string; parent_id?: string | null };
type Summary = { scope_id: string; goal?: string | null; has_doc?: boolean };
export type BoardGoal = Summary & { name: string; path: string[] };
export type GoalIndex = { root: Summary; departments: Record<string, Summary> };
export type GoalCatalog = { entries: BoardGoal[]; departments?: Department[] };

function usable(row: BoardGoal): boolean {
  return !!row && typeof row.scope_id === 'string' && /^[\w-]{1,64}$/.test(row.scope_id) &&
    typeof row.name === 'string' && !!row.name && Array.isArray(row.path) && row.path.every(p => typeof p === 'string') &&
    (row.goal == null || typeof row.goal === 'string') && (!!row.goal?.trim() || row.has_doc === true);
}

export function readGoalCatalog(data: { network_id?: unknown; org_goals?: unknown }, network: string): GoalCatalog | undefined {
  if (network !== data.network_id || !Array.isArray(data.org_goals)) return undefined;
  return { entries: data.org_goals.filter(usable) };
}

function ancestors(tree: Department[], dept?: Department) {
  const byId = new Map(tree.map(d => [d.id, d]));
  const chain: Department[] = [];
  while (dept && !chain.includes(dept)) {
    chain.push(dept);
    dept = dept.parent_id ? byId.get(dept.parent_id) : undefined;
  }
  return chain;
}

// Older Hubs have separate org-goals and departments reads. Count the whole
// tree, including departments without goals, when testing name uniqueness.
export function legacyGoalCatalog(index: GoalIndex, tree: Department[]): GoalCatalog {
  const entries: BoardGoal[] = [];
  if (index.root?.scope_id === 'root') entries.push({ ...index.root, name: 'root', path: [] });
  for (const d of tree) {
    const item = index.departments?.[d.id];
    if (item?.scope_id === d.id) entries.push({ ...item, name: d.name, path: ancestors(tree, d).reverse().map(a => a.name) });
  }
  return { entries: entries.filter(usable), departments: tree };
}

export function orderedGoals(data: GoalCatalog, project?: RequirementProject) {
  const preferred: string[] = [];
  if (project && data.departments) {
    const matches = data.departments.filter(d => d.name === project.name);
    if (matches.length === 1) preferred.push(...ancestors(data.departments, matches[0]).map(d => d.id));
  } else if (Array.isArray(project?.orgGoalScopeIds)) {
    preferred.push(...[...project.orgGoalScopeIds].reverse());
  }
  preferred.push('root');
  const byId = new Map(data.entries.map(g => [g.scope_id, g]));
  const first = [...new Set(preferred)].map(id => byId.get(id)).filter((g): g is BoardGoal => !!g);
  const rows = first.concat(data.entries.filter(g => !first.includes(g)));
  return { rows, primary: first[0] ?? (rows.length === 1 ? rows[0] : null) };
}

export async function readGoals<T>(network: string, scope: string, signal?: AbortSignal): Promise<T | null> {
  const suffix = scope ? '/' + encodeURIComponent(scope) : '';
  const res = await fetch('/api/hub/org-goals' + suffix + '?network_id=' + encodeURIComponent(network),
    { cache: 'no-store', signal });
  if (res.status === 404 && !scope) return null;
  const data = await res.json();
  if (!res.ok || !data?.ok) throw new Error('goals_unavailable');
  if (data.supported === false && !scope) return null;
  if (data.network_id !== network || (scope && data.scope_id !== scope)) throw new Error('wrong_goal_scope');
  return data;
}

export async function readLegacyGoals(network: string, signal: AbortSignal): Promise<GoalCatalog> {
  const index = await readGoals<GoalIndex>(network, '', signal);
  if (!index) return { entries: [] };
  if (!Object.values(index.departments || {}).some(g => g?.goal || g?.has_doc)) return legacyGoalCatalog(index, []);
  const res = await fetch('/api/hub/departments?network_id=' + encodeURIComponent(network), { cache: 'no-store', signal });
  const data = await res.json();
  if (!res.ok || !data?.ok || data.network_id !== network || !Array.isArray(data.departments)) throw new Error('missing_departments');
  return legacyGoalCatalog(index, data.departments);
}
