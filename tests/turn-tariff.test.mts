import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manualModelId, parseRates, pricingPath } from '../app/lib/turn-tariff';
import { proxyPrice } from '../app/api/hub/token-usage/price';

const origin = 'https://dashboard.example';
const path = origin + pricingPath('demo', 'one', 'acme/text + tool');
const yes = async () => true;
const put = (url: string, headers = {}, body = '{}') => new Request(url, {
  method: 'PUT', headers: { origin, 'Content-Type': 'application/json', ...headers }, body,
});

test('model entry rejects empty IDs and the unknown placeholder but keeps exact model names', () => {
  for (const id of ['', ' ', ' UnKnOwN ', 'x'.repeat(101)]) assert.equal(manualModelId(id), null);
  assert.equal(manualModelId('  My-Model/1  '), 'My-Model/1');
});

test('review needs a complete set of prices for the selected currency, including overnight zeroes', () => {
  const fields = new FormData();
  for (const [k, v] of Object.entries({ billing_mode: 'api', input: '1.5', cache: '0', output: '3',
    '2-start': '22', '2-end': '6', '2-input': '0.6', '2-output': '1.25' })) fields.set(k, v);
  for (const currency of ['USD', 'CNY']) {
    fields.set('currency', currency);
    fields.set('2-cache', '');
    assert.equal(parseRates(fields, [2]), 'rates');
    fields.set('2-cache', '0');
    assert.deepEqual(parseRates(fields, [2]), { currency, billing_mode: 'api',
      base: { input: 1.5, cache: 0, output: 3.0 },
      periods: [{ start: 22, end: 6, input: 0.6, cache: 0, output: 1.25 }] });
  }
});

test('time windows can cross midnight or touch an endpoint; blanks and overlaps do not become zeroes', () => {
  const f = new FormData();
  const fill = (values: Record<string, string>) => Object.entries(values).forEach(([k, v]) => f.set(k, v));
  fill({ currency: 'CNY', billing_mode: 'subscription', input: '3.1', cache: '0', output: '7',
    '0-start': '22', '0-end': '6', '3-start': '6', '3-end': '8' });
  for (const i of [0, 3]) for (const key of ['input', 'cache', 'output']) f.set(i + '-' + key, '1');
  const parsed = parseRates(f, [0, 3]);
  if (typeof parsed === 'string') assert.fail('expected two periods');
  assert.equal(parsed.periods.length, 2);
  assert.deepEqual(parsed.base, { input: 3.1, cache: 0, output: 7 });
  for (const hour of ['0', '5', '6.5', '8', '24']) {
    f.set('3-start', hour);
    assert.equal(parseRates(f, [0, 3]), 'hours');
  }
  fill({ '0-start': '0', '0-end': '24' });
  assert.equal(parseRates(f, [0]), 'full-day');
  fill({ '0-start': '22', '0-end': '6' });
  for (const v of ['', ' ', '-1', 'Infinity', '1e10']) {
    f.set('0-cache', v);
    assert.equal(parseRates(f, [0]), 'rates');
  }
});

test('reject missing login, cross-site writes, duplicate scope and unexpected content types before forwarding', async () => {
  const never = async () => { throw Error('unexpected'); };
  assert.equal((await proxyPrice(put(path), async () => false, never)).status, 401);
  for (const headers of [{origin: 'null'}, {origin: 'https://other.example'}, {'sec-fetch-site':'same-site'}]) {
    assert.equal((await proxyPrice(put(path, headers), yes, never)).status, 403);
  }
  assert.equal((await proxyPrice(put(path, {'Content-Type':'text/plain'}), yes, never)).status, 415);
  assert.equal((await proxyPrice(put(path, {}, '中'.repeat(3000)), yes, never)).status, 413);
  for (const url of [path + '&node_id=two', path + '&models=1', path.replace('demo', 'all'), origin + pricingPath('n', 'one')]) {
    assert.equal((await proxyPrice(put(url), yes, never)).status, 400);
  }
});

test('the tariff proxy forwards only scoped fields, keeps conflicts, never caches prices or sends request credentials', async () => {
  const body = JSON.stringify({ revision: 4, rule: null });
  let called = false;
  const response = await proxyPrice(put(path + '&role=admin', { Authorization: 'ignored' }, body), yes, async (url, init) => {
    assert.equal(url, '/api/token-usage/pricing?network_id=demo&node_id=one&model=acme%2Ftext+%2B+tool');
    assert.equal(init?.method, 'PUT');
    assert.equal(await new Response(init?.body).text(), body);
    assert.equal(new Headers(init?.headers).has('authorization'), false);
    called = true;
    return Response.json({ privateDetail: 'internal' }, { status: 409 });
  });
  assert.ok(called);
  assert.equal(response.status, 409);
  assert.match(response.headers.get('cache-control')!, /no-store/);
  assert.deepEqual(await response.json(), { ok: false });
  const list = await proxyPrice(new Request(origin + pricingPath('n', 'one')), yes, async () =>
    Response.json({ ok: true, models: ['a'], configured: [], revision: 3, rule: {} }));
  assert.deepEqual(await list.json(), { ok: true, models: ['a'], configured: [] });
});
