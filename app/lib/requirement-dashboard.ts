export const periods = { today: '今天', week: '本周', month: '本月', all: '全部' } as const;
export type Period = keyof typeof periods;

export function periodStart(period: Period, now: Date) {
  if (period === 'all') return null;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === 'month') start.setDate(1);
  if (period === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  return start;
}

export function localDate(d: Date) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

export type Day = { date: string; n: number };
type Person = { kind: 'node' | 'user'; id: string };
type Completion = {
  id: string; name: string; seq?: number; archived?: boolean;
  completed_at: string; completed_at_approx?: boolean; completed_by?: Person | null;
};
export const states = ['pool', 'doing', 'done', 'abandoned'] as const;
type State = typeof states[number];
type TagRow = { tag: string | null } & Record<State, number>;
type Stats = {
  totals: { done: number; done_approx: number; created: number; created_done: number; doing: number };
  daily: Day[];
  recent: Completion[];
  by_project: { project_id: string | null; n: number }[];
  by_completer: (Person & { n: number })[];
  tag_status?: {
    complete: boolean; basis: string; includes_archived: boolean; project_filter: string | null;
    by_tag: TagRow[];
  };
};
export type DashboardData = {
  totals: Stats['totals']; daily: Day[]; recent: Completion[]; tags: TagRow[];
  projects: Stats['by_project']; leaders: Stats['by_completer']; loaded?: number;
};

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
export function normalizeStats(stats: Stats, project: string, now: Date): DashboardData | null {
  const t = stats?.totals;
  if (!t || ![t.done, t.created, t.created_done, t.doing].every(count) || t.created_done > t.created
    || !Array.isArray(stats.daily) || !stats.daily.every(d => d && typeof d.date === 'string' && count(d.n))) {
    throw new Error('统计数据不完整，请重新读取。');
  }
  const snapshot = stats.tag_status;
  const scoped = snapshot?.complete === true && snapshot.basis === 'current' && snapshot.includes_archived === false
    && snapshot.project_filter === (project || null);
  // Older Hubs can ignore project_id. Never label network totals as one project's results.
  if (project && !scoped) return null;
  const byDate = new Map(stats.daily.map(d => [d.date, d.n]));
  const daily = Array.from({ length: 371 }, (_, index) => {
    const day = new Date(now);
    day.setDate(day.getDate() - 370 + index);
    const date = localDate(day);
    return { date, n: byDate.get(date) ?? 0 };
  });
  const tags = scoped && Array.isArray(snapshot.by_tag)
    ? snapshot.by_tag.filter(row => row && (row.tag === null || typeof row.tag === 'string') && states.every(key => count(row[key])))
    : [];
  return {
    totals: t, daily,
    recent: (stats.recent ?? []).filter(r => r && typeof r.id === 'string' && typeof r.name === 'string' && Number.isFinite(Date.parse(r.completed_at))).slice(0, 20),
    projects: (stats.by_project ?? []).filter(p => p && count(p.n) && (p.project_id === null || typeof p.project_id === 'string')),
    leaders: (stats.by_completer ?? []).filter(p => p && count(p.n) && typeof p.id === 'string' && (p.kind === 'node' || p.kind === 'user')),
    tags: tags.sort((a, b) => (b.pool + b.doing) - (a.pool + a.doing) || b.done - a.done),
  };
}

// Only used for Hubs without scoped statistics. Keep the size of the sample visible.
type Card = {
  id: string; name: string; seq?: number; column: State; project_id?: string | null; archived?: boolean;
  createdAt: string; updatedAt?: string; completedAt?: string; completedAtApprox?: boolean;
  completedBy?: Person; updatedBy?: Person; agent_owner?: Person; owner?: Person; tags?: string[];
};
export function summarizeCards(cards: Card[], project: string, now: Date, start: Date | null): DashboardData {
  const totals = { done: 0, done_approx: 0, created: 0, created_done: 0, doing: 0 };
  const days = new Map<string, number>();
  const leaders = new Map<string, Person & { n: number }>();
  const projects = new Map<string | null, number>();
  const tags = new Map<string | null, TagRow>();
  const recent: Completion[] = [];
  let loaded = 0;
  const inPeriod = (date: Date) => date <= now && (!start || date >= start);
  for (const card of new Map(cards.map(c => [c.id, c])).values()) {
    if (project && (card.project_id || 'none') !== project) continue;
    loaded++;
    if (!card.archived) {
      if (card.column === 'doing') totals.doing++;
      for (const tag of new Set(card.tags?.length ? card.tags : [null])) {
        const group = tags.get(tag) ?? { tag, pool: 0, doing: 0, done: 0, abandoned: 0 };
        group[card.column]++;
        tags.set(tag, group);
      }
    }
    if (inPeriod(new Date(card.createdAt))) {
      totals.created++;
      if (card.column === 'done') totals.created_done++;
    }
    if (card.column !== 'done') continue;
    const at = new Date(card.completedAt || card.updatedAt || card.createdAt);
    if (!Number.isFinite(at.getTime()) || at > now) continue;
    const date = localDate(at);
    days.set(date, (days.get(date) ?? 0) + 1);
    if (!inPeriod(at)) continue;
    const by = card.completedBy ?? (card.completedAtApprox ? null : card.updatedBy ?? card.agent_owner ?? card.owner);
    const approx = !card.completedAt || !!card.completedAtApprox || (!card.completedBy && !!by);
    totals.done++;
    if (approx) totals.done_approx++;
    recent.push({ id: card.id, name: card.name, seq: card.seq, archived: card.archived,
      completed_at: at.toISOString(), completed_at_approx: approx, completed_by: by });
    if (by) {
      const key = `${by.kind}:${by.id}`;
      leaders.set(key, { ...by, n: (leaders.get(key)?.n ?? 0) + 1 });
    }
    const id = card.project_id || null;
    projects.set(id, (projects.get(id) ?? 0) + 1);
  }
  const stats = normalizeStats({
    totals, daily: Array.from(days, ([date, n]) => ({ date, n })),
    recent: recent.sort((a, b) => b.completed_at.localeCompare(a.completed_at)),
    by_project: Array.from(projects, ([project_id, n]) => ({ project_id, n })).sort((a, b) => b.n - a.n),
    by_completer: [...leaders.values()].sort((a, b) => b.n - a.n),
    tag_status: { complete: true, basis: 'current', includes_archived: false, project_filter: project || null, by_tag: [...tags.values()] },
  }, project, now);
  if (!stats) throw new Error('无法确认统计范围');
  return { ...stats, loaded };
}

async function read(response: Response, network: string) {
  if (!response.ok) throw new Error(response.status === 401 ? '登录已过期，请重新登录。'
    : response.status === 403 ? '没有查看此网络的权限。' : `统计读取失败（${response.status}）`);
  const raw = await response.json();
  if (raw?.ok === false || (raw?.network_id && raw.network_id !== network)) throw new Error('无法确认当前网络的统计数据。');
  return raw;
}

export async function loadDashboard(network: string, project: string, period: Period, signal: AbortSignal) {
  const now = new Date();
  const start = periodStart(period, now);
  const params = new URLSearchParams({ network_id: network, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
  if (start) params.set('from', start.toISOString());
  if (project) params.set('project_id', project);
  const init = { signal, cache: 'no-store' as const };
  const response = await fetch(`/api/hub/requirements/stats?${params}`, init);
  if (response.status !== 404 && response.status !== 501) {
    const result = normalizeStats(await read(response, network), project, now);
    if (result) return result;
  }
  const query = new URLSearchParams({ network_id: network, limit: '100', view: 'summary' });
  if (project) query.set('project_id', project);
  const cards: Card[] = [];
  for (let page = 0; page < 10; page++) {
    const body = await read(await fetch(`/api/hub/requirements?${query}`, init), network);
    if (!Array.isArray(body?.requirements)) throw new Error('无法读取需求列表。');
    cards.push(...body.requirements);
    if (!body.has_more || !body.next_cursor || query.get('cursor') === body.next_cursor) break;
    query.set('cursor', body.next_cursor);
  }
  return summarizeCards(cards, project, now, start);
}
