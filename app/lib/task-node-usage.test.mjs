import { test } from 'bun:test';
import { strict as assert } from 'node:assert';
import { taskNodeUsage } from './task-node-usage';

test('node charts use all visible nodes and reject mismatched or invalid snapshots', () => {
  const a = { node_id: 'a', alias: 'Agent', input_tokens: 8, output_tokens: 2, total_tokens: 700 };
  const b = { ...a, node_id: 'b', alias: 'Agent', cache_read_tokens: 20 };
  const base = { ok: true, network_id: 'net', since_hours: 168, nodes: [a, b] };
  const chart = (patch = {}) => taskNodeUsage({ ...base, ...patch }, 'net', 168);
  const { rows, total } = chart();
  assert.equal(total, 40);
  assert.deepEqual(rows.map(r => [r.id, r.percent]), [['b', '75%'], ['a', '25%']]);
  assert.equal(rows[0].width, 100);
  assert.equal(rows[1].width, 100 * 10 / 30);
  assert.match(rows[0].path, /A49 49 0 1 1/);
  assert.equal(chart({ nodes: [] }).rows.length, 0);
  const zero = { ...a, input_tokens: 0, output_tokens: 0, alias: '' };
  assert.equal(chart({ nodes: [zero] }).rows[0].path, '');
  assert.equal(chart({ nodes: [zero] }).rows[0].label, 'a');
  assert.equal(chart({ nodes: [zero, b] }).rows[0].path.match(/A49/g)?.length, 2);
  assert.equal(chart({ nodes: [a, { ...b, input_tokens: 50000 }] }).rows[1].percent, '<0.1%');
  for (const patch of [
    { network_id: 'other' }, { since_hours: 720 }, { node_id: 'a' }, { ok: false },
    { nodes: [a, a] }, { nodes: [{ ...a, network_id: 'other' }] },
    { nodes: [{ ...a, input_tokens: -1 }] }, { nodes: [{ ...a, input_tokens: Number.MAX_SAFE_INTEGER }] },
  ]) assert.throws(() => chart(patch));
});
