import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proxyGoalHistory, proxyGoals } from '../app/api/hub/org-goals/proxy';

const allow = async () => null;
const req = (body?: unknown, query = 'network_id=net_1&ignored=yes') =>
  new Request(`https://example.org/api/hub/org-goals?${query}`, body === undefined ? {} : { method: 'PUT', body: JSON.stringify(body) });
const check = (res: Response, status: number) => {
  assert.equal(res.status, status);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
};

test('history authenticates first, rejects writes, ambiguous targets and invalid pagination', async () => {
  const deny = async () => Response.json({}, { status: 401 });
  check(await proxyGoalHistory(req(), '..', deny), 401);
  check(await proxyGoalHistory(req({ goal: 'x' }), 'root', allow), 405);
  check(await proxyGoalHistory(req(), '../team', allow), 400);
  for (const extra of ['network_id=b', 'offset=-1', 'limit=1.5', 'limit=1&limit=2', 'offset=9007199254740992']) {
    check(await proxyGoalHistory(req(undefined, `network_id=a&${extra}`), 'team', allow), 400);
  }
});

test('history forwards only paging arguments for the exact root or department', async () => {
  for (const scope of ['root', 'team_2']) {
    const page = { ok: true, network_id: 'net_1', scope_id: scope, offset: 10, limit: 10, history: [{ id: '12' }], next_offset: 20 };
    const res = await proxyGoalHistory(req(undefined, 'network_id=net_1&offset=10&limit=10&admin=1'), scope, allow, async (path, init) => {
      assert.equal(path, `/api/networks/net_1/org-goals/${scope}/history?limit=10&offset=10`);
      assert.equal(init?.method, 'GET');
      assert.equal(init?.redirect, 'manual');
      return Response.json(page);
    });
    check(res, 200);
    assert.deepEqual(await res.json(), page);
  }
});

test('history degrades on legacy Hub but preserves permission and service errors', async () => {
  for (const status of [404, 405, 501]) {
    const res = await proxyGoalHistory(req(), 'root', allow, async () => new Response('missing', { status }));
    check(res, 200);
    assert.deepEqual(await res.json(), { ok: true, supported: false });
  }
  for (const status of [401, 403, 503]) {
    check(await proxyGoalHistory(req(), 'root', allow, async () => Response.json({ ok: false }, { status })), status);
  }
});

test('history rejects a mismatched Hub network or scope', async () => {
  for (const [network_id, scope_id] of [['other', 'root'], ['net_1', 'team']]) {
    check(await proxyGoalHistory(req(), 'root', allow, async () => Response.json({ ok: true, network_id, scope_id, history: [] })), 502);
  }
});

test('all routes authenticate before validation or forwarding', async () => {
  const deny = async () => Response.json({}, { status: 401 });
  for (const scope of [undefined, 'root', 'team']) {
    check(await proxyGoals(req(), scope, deny), 401);
    if (scope) check(await proxyGoals(req({ goal: 'x' }), scope, deny), 401);
  }
});

test('list and detail forward only the selected network and scope', async () => {
  for (const scope of [undefined, 'root', 'D_1-test', 'a'.repeat(64)]) {
    const res = await proxyGoals(req(), scope, allow, async path => Response.json({ path }));
    check(res, 200);
    assert.equal((await res.json()).path, '/api/networks/net_1/org-goals' + (scope ? '/' + scope : ''));
  }
});

test('rejects malformed or ambiguous targets and invalid payloads', async () => {
  for (const id of ['', '.', '..', '../root', 'a/b', '%2f', 'a'.repeat(65)]) check(await proxyGoals(req(), id, allow), 400);
  for (const query of ['', 'network_id=..', 'network_id=a&network_id=b']) check(await proxyGoals(req(undefined, query), 'root', allow), 400);
  for (const body of [null, {}, { goal: 1 }, { doc: [] }]) check(await proxyGoals(req(body), 'root', allow), 400);
});

test('PUT strips unrelated fields without changing omission, Unicode or explicit clearing', async () => {
  for (const body of [{ goal: '🌟'.repeat(200) }, { doc: null }, { goal: null, doc: '## 方向' }]) {
    const res = await proxyGoals(req({ ...body, edit: true }), 'sales', allow, async (path, init) =>
      Response.json({ path, method: init?.method, body: JSON.parse(String(init?.body)) }));
    check(res, 200);
    assert.deepEqual(await res.json(), { path: '/api/networks/net_1/org-goals/sales', method: 'PUT', body });
  }
});

test('legacy Hub absence is distinct from missing departments or denied edits', async () => {
  for (const status of [404, 405]) {
    const res = await proxyGoals(req(), 'root', allow, async () => new Response('missing', { status }));
    check(res, 200);
    assert.deepEqual(await res.json(), { ok: true, supported: false });
  }
  for (const status of [400, 403, 404, 503]) {
    const res = await proxyGoals(req({ goal: 'x' }), 'dept', allow, async () =>
      Response.json({ error: status === 404 ? 'department_not_found' : 'failed' }, { status }));
    check(res, status);
  }
});
