import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memberGoals } from '../app/api/hub/member-goals/proxy';
import { goalPatch } from '../app/org/member-goal';

const req = (body?: unknown, query = 'network_id=net_1&ignored=yes') => new Request(`https://example.org/?${query}`,
  body === undefined ? {} : { method: 'PUT', body: JSON.stringify(body) });
const allow = async () => null;
const check = (response: Response, status: number) => {
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.status, status);
};

test('auth precedes forwarding for index, self and member', async () => {
  const deny = async () => Response.json({}, { status: 401 });
  for (const id of [undefined, 'me', 'u_2']) {
    check(await memberGoals(req(), id, deny), 401);
    if (id) check(await memberGoals(req({ goal: 'x' }), id, deny), 401);
  }
});

test('only network and member identifiers reach the upstream path', async () => {
  for (const id of [undefined, 'me', 'u_12-a']) {
    const res = await memberGoals(req(), id, allow, async path => Response.json({ path }));
    check(res, 200);
    assert.equal((await res.json()).path, '/api/networks/net_1/member-goals' + (id ? '/' + id : ''));
  }
  for (const id of ['root', 'u_', 'n_1', '../me', 'u_%2f', 'u_test/other']) check(await memberGoals(req(), id, allow), 400);
  for (const q of ['', 'network_id=..', 'network_id=a&network_id=b']) check(await memberGoals(req(undefined, q), 'me', allow), 400);
});

test('partial update preserves null, KR id and zero progress, strips unrelated data', async () => {
  const body = { goal: null, okrs: [{ text: 'Ship', id: 'kr_1', progress: 0 }] };
  const res = await memberGoals(req({ goal: null, user_id: 'u_2', okrs: [{ ...body.okrs[0], extra: true }, { text: ' ' }] }), 'me', allow,
    async (_, init) => Response.json({ method: init?.method, body: JSON.parse(String(init?.body)) }));
  check(res, 200);
  assert.deepEqual(await res.json(), { method: 'PUT', body });
});

test('Unicode, count and integer boundaries', () => {
  const goal = '🌟'.repeat(200);
  const period = '期'.repeat(32);
  const okrs = Array.from({ length: 8 }, () => ({ text: goal, progress: 100 }));
  assert.ok(goalPatch({ period, goal, okrs }));
  for (const patch of [{}, { goal: goal + 'a' }, { period: period + 'a' }, { okrs: [...okrs, okrs[0]] }, { okrs: [{ text: goal + 'a' }] }]) assert.equal(goalPatch(patch), null);
  for (const progress of [-1, 2.5, 101, '25']) assert.equal(goalPatch({ okrs: [{ text: 'x', progress }] }), null);
  assert.ok(goalPatch({ goal: null, okrs: null }));
});

test('old Hub hides UI; missing member and denied writes retain status', async () => {
  for (const status of [200, 404, 405]) {
    const res = await memberGoals(req(), undefined, allow, async () => new Response('unsupported', { status }));
    check(res, 200);
    assert.deepEqual(await res.json(), { ok: true, supported: false });
  }
  for (const status of [403, 404, 503]) check(await memberGoals(req({ okrs: [] }), 'u_2', allow,
    async () => Response.json({ error: 'member_not_found' }, { status })), status);
});
