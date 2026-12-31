import { describe, expect, test, afterEach } from 'bun:test';
import { periodStart, localDate, normalizeStats, summarizeCards, loadDashboard } from './requirement-dashboard';

const now = new Date(2026, 2, 1, 15); // Sunday
const totals = { done: 11, created: 3, created_done: 2, doing: 7, done_approx: 0 };
const stats = { totals, daily: [{ date: '2026-03-01', n: 4 }] };
const row = { id: 'req_a', name: 'A', createdAt: now.toISOString(), column: 'done', completedAt: now.toISOString() };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

describe('requirement dashboard', () => {
  test('uses local midnight, Monday and the calendar month', () => {
    expect(localDate(periodStart('week', now))).toBe('2026-02-23');
    expect(localDate(periodStart('month', now))).toBe('2026-03-01');
    expect(periodStart('today', now).getHours()).toBe(0);
    expect(periodStart('all', now)).toBeNull();
  });
  test('retains separate period completions and new-card cohort, pads days and rejects incomplete totals', () => {
    const result = normalizeStats(stats, '', now);
    expect(result.totals).toEqual(totals);
    expect(result.daily).toHaveLength(371);
    expect(result.daily.at(-2).n).toBe(0);
    expect(result.daily.at(-1).n).toBe(4);
    expect(() => normalizeStats({ daily: [], totals: {} }, '', now)).toThrow();
  });
  test('an older Hub cannot label unfiltered totals as a single project', () => {
    const snapshot = { complete: true, basis: 'current', includes_archived: false, project_filter: 'p1', by_tag: [] };
    expect(normalizeStats(stats, 'p1', now)).toBeNull();
    expect(normalizeStats({ ...stats, tag_status: snapshot }, 'p2', now)).toBeNull();
    expect(normalizeStats({ ...stats, tag_status: snapshot }, 'p1', now).totals.done).toBe(11);
  });
  test('legacy cards deduplicate by ID, count archived completions and separate current unarchived work', () => {
    const data = summarizeCards([
      row, row, { ...row, id: 'req_b', createdAt: '2025-01-01', completedAt: null, updatedAt: now.toISOString(), archived: true },
      { ...row, id: 'req_c', column: 'doing', tags: ['ui', 'ui'] },
      { ...row, id: 'req_d', column: 'doing', archived: true },
      { ...row, id: 'req_e', project_id: 'other' },
    ], 'none', now, periodStart('today', now));
    expect(data.loaded).toBe(4);
    expect(data.totals).toEqual({ done: 2, done_approx: 1, created: 3, created_done: 1, doing: 1 });
    expect(data.tags.find(r => r.tag === 'ui').doing).toBe(1);
    expect(data.recent).toHaveLength(2);
  });
  test('omits from for all time and rejects network mismatch without a fallback read', async () => {
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(new URL(url, 'http://localhost'));
      return Response.json({ ...stats, network_id: 'wrong' });
    };
    await expect(loadDashboard('a', 'project', 'all', new AbortController().signal)).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(calls[0].searchParams.get('network_id')).toBe('a');
    expect(calls[0].searchParams.get('project_id')).toBe('project');
    expect(calls[0].searchParams.has('from')).toBe(false);
  });
  test('no fallback on access denial, server failure or malformed statistics', async () => {
    for (const status of [401, 403, 500, 200]) {
      let calls = 0;
      globalThis.fetch = async () => { calls++; return Response.json({}, { status }); };
      await expect(loadDashboard('a', '', 'week', new AbortController().signal)).rejects.toThrow();
      expect(calls).toBe(1);
    }
  });
  test('an unsupported endpoint falls back to scoped pagination with a visible sample size', async () => {
    globalThis.fetch = async url => {
      const { pathname, searchParams } = new URL(url, 'http://localhost');
      expect(searchParams.get('network_id')).toBe('demo');
      if (pathname.endsWith('/stats')) return new Response(null, { status: 404 });
      const next = searchParams.has('cursor');
      return Response.json({ requirements: [next ? { ...row, id: 'req_b' } : row], has_more: !next, next_cursor: 'p2' });
    };
    expect((await loadDashboard('demo', '', 'all', new AbortController().signal)).loaded).toBe(2);
  });
});
