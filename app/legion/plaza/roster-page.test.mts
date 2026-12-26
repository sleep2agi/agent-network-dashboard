import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rosterPage } from './roster-page';

const agents = Array.from({ length: 26 }, (_, i) => ({
  node_id: `n${i}`, alias: `Agent${i}`, owner: i === 0 ? 'Alice' : null, departmentId: 'one',
}));

test('empty search results revoke the selection; clearing does not pick the first row', () => {
  const empty = rosterPage(agents, 'nomatch', 0, 'n0');
  assert.equal(empty.shown.length, 0);
  assert.equal(empty.picked, undefined);
  const restored = rosterPage(agents, '', 0, null);
  assert.equal(restored.shown.length, 24);
  assert.equal(restored.picked, undefined);
});

test('keep a matching node, never substitute another search result', () => {
  assert.equal(rosterPage(agents, 'alice', 0, 'n0').picked, agents[0]);
  assert.equal(rosterPage(agents, 'Agent25', 0, 'n0').picked, undefined);
  assert.equal(rosterPage(agents, 'N25', 0, 'n25').picked, agents[25]);
});

test('selection cannot cross the page boundary or follow a replaced node', () => {
  const second = rosterPage(agents, '', 1, 'n23');
  assert.deepEqual(second.shown, agents.slice(24));
  assert.equal(second.picked, undefined);
  assert.equal(rosterPage(agents, '', 0, 'n24').picked, undefined);
  const refreshed = [{ ...agents[24], node_id: 'replacement' }];
  assert.equal(rosterPage(refreshed, '', 1, 'n24').picked, undefined);
});
