import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replyAmounts, usageLabels, usageTargets, type Usage } from '../app/messages/chat-usage';
import { proxyChatUsage } from '../app/api/hub/chat-usage';

const usage: Usage = {
  has_turn_usage: true, turn_count: 1, uncached_input_tokens: 120, cache_read_tokens: 80,
  output_tokens: 60, reasoning_tokens: 40, total_tokens: 180, pricing_status: 'known',
  actual_cost_usd: null, estimated_cost_usd: null, api_equivalent_usd: null,
};
test('cache is part of input and reasoning is already in output', () => {
  assert.deepEqual(usageLabels(usage, true)?.counts, ['输入 200（含缓存命中 80）', '输出 60（含思考 40）']);
  assert.equal(usageLabels({ ...usage, has_turn_usage: false }, true), null);
});
test('unknown fees never become zero and partial fees stay marked', () => {
  assert.equal(usageLabels(usage, true)?.summary, '260 Token（含缓存 80） · 价格未知');
  assert.equal(usageLabels({ ...usage, pricing_status: 'unknown', estimated_cost_usd: 0 }, true)?.summary, '260 Token（含缓存 80） · 价格未知');
  assert.match(usageLabels({ ...usage, pricing_status: 'partial', estimated_cost_usd: .09 }, true)!.summary, /API 估算 ≈ \$0.09 · 含未定价轮次/);
  assert.match(usageLabels({ ...usage, pricing_status: 'unknown', actual_cost_usd: 0 }, true)!.summary, /实付 \$0.00/);
});
test('summary and details count cache writes once and omit empty cache hints', () => {
  const labels = usageLabels({ ...usage, cache_write_tokens: 20 }, true);
  assert.equal(labels?.summary, '280 Token（含缓存 100） · 价格未知');
  assert.equal(labels?.counts[0], '输入 220（含缓存命中 80，写入 20）');
  assert.equal(usageLabels({ ...usage, cache_read_tokens: 0 }, false)?.summary, '180 Token · Price unknown');
});
test('paid, estimated and equivalent amounts are not added', () => {
  const prices = { ...usage, actual_cost_usd: .08, estimated_cost_usd: .09, api_equivalent_usd: .12 };
  assert.deepEqual(usageLabels(prices, true)?.fees, ['实付 $0.08', 'API 估算 ≈ $0.09', 'API 等效 ≈ $0.12']);
  assert.match(usageLabels({ ...usage, api_equivalent_usd: .12 }, true)!.summary, /API 等效 ≈ \$0.12/);
});
test('latest completed reply per task and exact scoped session, never alias fallback', () => {
  const a = { id: 'a', task_id: 't1', type: 'reply', from_alias: 'same', from_node_id: 'n1', meta_json: '{"session_key":"a&b"}' };
  const b = { ...a, id: 'b', session_key: 'next' };
  assert.equal(usageTargets([a], 'net').session?.path, '/api/hub/sessions/token-usage?network_id=net&node_id=n1&session_key=a%26b');
  const result = usageTargets([a, b, { ...a, status: 'running' }, { ...a, network_id: 'other' }], 'net');
  assert.deepEqual([...result.turns], [['b', '/api/hub/tasks/t1/token-usage?network_id=net']]);
  assert.equal(result.session?.revision, 'b');
  assert.equal(usageTargets([a, { ...a, meta_json: 'bad' }], 'net').session, undefined);
  assert.equal(usageTargets([a], '').turns.size, 0);
});

const req = (q = 'network_id=net&node_id=n1&session_key=a%26b&extra=1') => new Request(`https://example.org/?${q}`);
const allow = async () => null;
function check(r: Response, status: number) {
  assert.equal(r.status, status);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
}
test('both endpoints authenticate and forward only requested scope', async () => {
  for (const task of ['t1', undefined]) {
    check(await proxyChatUsage(req(), task, async () => Response.json({}, { status: 401 })), 401);
    const r = await proxyChatUsage(req(), task, allow, async path => Response.json({ ok: true, path, task_id: task, network_id: 'net', node_id: 'n1', session_key: 'a&b' }));
    check(r, 200);
    assert.equal((await r.json()).path, task ? '/api/tasks/t1/token-usage?network_id=net' : '/api/sessions/token-usage?network_id=net&node_id=n1&session_key=a%26b');
  }
});
test('invalid, ambiguous and mismatched scopes fail closed', async () => {
  check(await proxyChatUsage(req(), '../bad', allow), 400);
  for (const q of ['', 'network_id=n', 'network_id=a&network_id=b&node_id=n&session_key=x']) check(await proxyChatUsage(req(q), undefined, allow), 400);
  for (const task of ['t1', undefined]) check(await proxyChatUsage(req(), task, allow, async () => Response.json({ ok: true, network_id: 'wrong' })), 502);
  check(await proxyChatUsage(req(), undefined, allow, async () => Response.json({ ok: true, network_id: 'net', node_id: 'n1', session_key: 'wrong' })), 502);
});
test('old Hub is quiet; explicit denials remain denials', async () => {
  for (const status of [404, 405, 403]) {
    const r = await proxyChatUsage(req(), 't1', allow, async () => new Response(null, { status }));
    check(r, status === 403 ? 403 : 200);
    if (status !== 403) assert.equal((await r.json()).has_turn_usage, false);
  }
});

test('logical task IDs on real replies bind one session read without an alias or transport fallback', () => {
  const m = { id: 'delivery', type: 'reply', task_id: 't1', network_id: 'net', from_alias: 'same' };
  const url = '/api/hub/tasks/t1/token-usage?network_id=net';
  const { turns, session } = usageTargets([m, { ...m, id: 'late', late: 1 }], 'net');
  assert.deepEqual([...turns], [['delivery', url]]);
  assert.deepEqual(session, { path: url + '&include_session=1', viaTask: true, alias: 'same', revision: 'delivery' });
  for (const invalid of [{ ...m, task_id: undefined }, { ...m, task_id: '../bad' },
    { ...m, network_id: 'other' }, { ...m, late: true }]) {
    assert.equal(usageTargets([invalid], 'net').turns.size, 0);
    assert.equal(usageTargets([invalid], 'net').session, undefined);
  }
  assert.equal(usageTargets([m], 'all').session, undefined);
  assert.equal(usageTargets([m, { ...m, id: 'old', task_id: undefined }], 'net').session, undefined);
});

test('missing or mixed session never reuses the task total; cache percentage comes from Hub', () => {
  const u = { ...usage, ok: true };
  assert.equal(replyAmounts(u).session, undefined);
  assert.equal(replyAmounts({ ...u, session_usage: { ...usage, has_turn_usage: false } }).session, undefined);
  assert.equal(replyAmounts({ ...u, session_usage: { ...usage, turn_count: 3 } }).session?.turn_count, 3);
  assert.equal(replyAmounts({ ...u, ok: false }).task, undefined);
  assert.equal(usageLabels({ ...u, cache_hit_ratio: 0.4 }, true)?.hitRate, '缓存命中 40%');
  assert.equal(usageLabels({ ...u, cache_hit_ratio: 0 }, false)?.hitRate, 'Cache hit 0%');
  assert.equal(usageLabels({ ...u, cache_hit_ratio: 9 }, false)?.hitRate, null);
});

test('forward the session opt-in only once and fail closed on unidentified tasks', async () => {
  for (const flag of ['&include_session=1', '&include_session=1&include_session=1']) {
    const r = await proxyChatUsage(req('network_id=net' + flag + '&unsafe=1'), 't1', allow, async path =>
      Response.json({ ok: true, network_id: 'net', task_id: 't1', path }));
    check(r, 200);
    assert.equal((await r.json()).path, '/api/tasks/t1/token-usage?network_id=net' + (flag.split('&').length === 2 ? flag : ''));
  }
  check(await proxyChatUsage(req(), 't1', allow, async () => Response.json({ ok: true, network_id: 'net' })), 502);
});

test('mixed session estimates keep their native currency and omit unknown rates', () => {
  const mixed = { ...usage, actual_cost_usd: 1.25, estimated_cost_cny: 0.03, api_equivalent_cny: 0 };
  assert.deepEqual(usageLabels(mixed, true)?.fees, ['实付 $1.25', 'API 估算 ≈ ¥0.03', 'API 等效 ≈ ¥0.00']);
  assert.equal(usageLabels({ ...usage, estimated_cost_cny: 0.03 }, true)?.summary, '260 Token（含缓存 80） · API 估算 ≈ ¥0.03');
  assert.equal(usageLabels({ ...mixed, pricing_status: 'unknown' }, true)?.summary,
    '260 Token（含缓存 80） · 实付 $1.25');
});

test('micro prices use one bound for each currency, including estimates and equivalents', () => {
  const tiny = { ...usage, actual_cost_usd: 3e-7, estimated_cost_usd: 3e-7, estimated_cost_cny: 3e-7,
    api_equivalent_usd: 3e-7, api_equivalent_cny: 3e-7 };
  for (const zh of [true, false]) {
    const result = usageLabels(tiny, zh)!;
    assert.deepEqual(result.fees.map(fee => fee.split(' ').at(-1)),
      ['<$0.000001', '<$0.000001', '<¥0.000001', '<¥0.000001', '<$0.000001']);
    assert.doesNotMatch(result.fees.join(' '), /≈/);
    assert.doesNotMatch(result.summary, /≈/);
    assert.match(usageLabels({ ...usage, estimated_cost_cny: 1e-6 }, zh)!.summary, /≈ ¥0\.000001/);
    assert.match(usageLabels({ ...usage, api_equivalent_usd: 0 }, zh)!.summary, /≈ \$0\.00/);
  }
});
