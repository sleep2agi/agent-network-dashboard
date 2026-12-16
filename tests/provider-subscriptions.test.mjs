import { test, expect } from 'bun:test';
import { canDelete, countdown, remaining } from '../app/providers/subscriptions';

test('subscription deletion respects current network, membership and credential kind', () => {
  const networks = ['owner','admin','member','viewer'].map(role => ({ network_id: role, role }));
  expect(networks.map(n => canDelete({ networks }, n.network_id))).toEqual([true,true,false,false]);
  expect(canDelete({ networks }, 'other')).toBe(false);
  expect(canDelete({ networks, credential:{ kind:'node' }, user:{role:'admin'} }, 'owner')).toBe(false);
  expect(canDelete(undefined, 'owner')).toBe(false);
  expect(canDelete({ user:{role:'admin'} }, 'other')).toBe(true);
});

test('unknown and exhausted quotas remain distinct, reported remaining wins', () => {
  expect(remaining(null)).toBeNull();
  expect(remaining({ remaining_pct:null, used_pct:null })).toBeNull();
  expect(remaining({ remaining_pct:0, used_pct:10 })).toBe(0);
  expect(remaining({ remaining_pct:null, used_pct:89 })).toBe(11);
  expect(remaining({ remaining_pct:120 })).toBeNull();
});

test('reset countdown handles offsets, expired snapshots and unknown timestamps', () => {
  const now=Date.parse('2026-01-01T00:00:00Z');
  expect(countdown('2026-01-02T10:00:00+08:00',now,true)).toBe('1天 2时后重置');
  expect(countdown('2026-01-01T00:00:10Z',now,false)).toBe('Resets in 1m');
  expect(countdown('2025-12-31T23:59:00Z',now,true)).toBe('待更新');
  expect(countdown(null,now,true)).toBe('');
  expect(countdown('invalid',now,true)).toBe('');
});
