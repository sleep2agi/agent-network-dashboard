import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rosterNotice } from './roster-notice';

const empty = { groups: 0, people: 0, agents: 0 };
const unbound = { groups: 6, people: 0, agents: 31 };

test('joining guidance replaces only a completely empty map', () => {
  const notice = rosterNotice(empty, false, false);
  assert.equal(notice?.inline, false);
  assert.match(notice!.message, /加入.*绑定 Agent/);
  assert.equal(rosterNotice({ ...empty, groups: 6 }, false, false)?.inline, true);
});

test('agents without members stay visible with the actual count', () => {
  assert.deepEqual(rosterNotice(unbound, false, false), {
    inline: true, message: '31 个 Agent 已显示，暂无绑定成员',
  });
});

test('members suppress both notices even without agents', () => {
  for (const agents of [0, 31]) assert.equal(rosterNotice({ ...unbound, people: 1, agents }, false, false), null);
});

test('retry and loading take precedence over default and stale counts', () => {
  for (const stats of [empty, unbound]) {
    assert.equal(rosterNotice(stats, false, true), null);
    assert.equal(rosterNotice(stats, true, false), null);
  }
});
