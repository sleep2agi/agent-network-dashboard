import { expect, test } from 'bun:test';
import { legacyGoalCatalog, orderedGoals, readGoalCatalog, readGoals, readLegacyGoals } from './board-org-goals';

const root = { scope_id: 'root', goal: 'Network goal', name: 'Test', path: [], has_doc: false };
const parent = { scope_id: 'parent', name: 'Factory', path: ['Factory'], goal: 'Ship on time' };
const peer = { scope_id: 'peer', name: 'QA', path: ['QA'], goal: null, has_doc: true };
const index = { root, departments: { parent, peer } };
const tree = [{ id: 'parent', name: 'Factory' }, { id: 'plan', name: 'Planning', parent_id: 'parent' }, { id: 'peer', name: 'QA' }];
const p = { id: 'p', name: 'Planning' };

test('all members can see goals without a selected or visible project, including Markdown-only goals', () => {
  const catalog = readGoalCatalog({ network_id: 'net', org_goals: [peer, root, parent] }, 'net');
  expect(orderedGoals(catalog).rows).toEqual([root, peer, parent]);
  const preferred = orderedGoals(catalog, { ...p, orgGoalScopeIds: ['root', 'parent'] });
  expect(preferred.rows).toEqual([parent, root, peer]);
  expect(preferred.primary).toEqual(parent);
  expect(orderedGoals(catalog, { ...p, orgGoalScopeIds: ['deleted'] }).primary).toEqual(root);
  expect(readGoalCatalog({ network_id: 'net', org_goals: [] }, 'net')).toEqual({ entries: [] });
  expect(readGoalCatalog({ network_id: 'other', org_goals: [root] }, 'net')).toBeUndefined();
  expect(readGoalCatalog({ org_goals: [root] }, 'net')).toBeUndefined();
  expect(readGoalCatalog({ network_id: 'net', org_goals: [null, { ...root, scope_id: '../x' }] }, 'net').entries).toEqual([]);
});

test('legacy paths prefer an ancestor, never guess between names or promote a different department', () => {
  expect(orderedGoals(legacyGoalCatalog(index, tree), p).primary).toEqual(parent);
  expect(orderedGoals(legacyGoalCatalog(index, [...tree, { id: 'twin', name: p.name }]), p).primary).toEqual({ ...root, name: 'root' });
  const edited = { root: { ...root, goal: null }, departments: { ...index.departments, plan: { scope_id: 'plan', goal: 'New' } } };
  const view = legacyGoalCatalog(edited, tree);
  expect(orderedGoals(view, p).primary.path).toEqual(['Factory', 'Planning']);
  expect(orderedGoals(view).primary).toBeNull();
  expect(legacyGoalCatalog({ root: edited.root, departments: {} }, tree).entries).toEqual([]);
});

test('read only the requested network and scope, distinguish unsupported, denied and cross-network responses', async () => {
  const prev = globalThis.fetch;
  const signal = new AbortController().signal;
  const calls = [];
  let result;
  try {
    globalThis.fetch = async (url, init) => {
      calls.push([url, init.method || 'GET', init.cache]);
      return result;
    };
    result = Response.json({ ok: true, supported: false });
    expect(await readLegacyGoals('net', signal)).toEqual({ entries: [] });
    result = Response.json({ ok: true, network_id: 'net', root, departments: {} });
    expect((await readLegacyGoals('net', signal)).entries.length).toBe(1);
    result = Response.json({ ok: true, network_id: 'net', scope_id: 'peer', doc: 'Full document' });
    expect((await readGoals('net', 'peer', signal)).doc).toBe('Full document');
    expect(calls).toEqual([
      ['/api/hub/org-goals?network_id=net', 'GET', 'no-store'],
      ['/api/hub/org-goals?network_id=net', 'GET', 'no-store'],
      ['/api/hub/org-goals/peer?network_id=net', 'GET', 'no-store'],
    ]);
    for (const [network_id, scope_id] of [['other', 'peer'], ['net', 'wrong']]) {
      result = Response.json({ ok: true, network_id, scope_id });
      await expect(readGoals('net', 'peer', signal)).rejects.toThrow('wrong_goal_scope');
    }
    result = Response.json({ ok: false }, { status: 403 });
    await expect(readLegacyGoals('net', signal)).rejects.toThrow('goals_unavailable');
  } finally {
    globalThis.fetch = prev;
  }
});
