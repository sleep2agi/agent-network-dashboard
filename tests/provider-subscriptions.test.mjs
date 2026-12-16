import { test, expect } from 'bun:test';
import { canDelete, countdown, deleteConfirmation, deleteFailure, remaining } from '../app/providers/subscriptions';

test('delete confirmation identifies the account and explains explicit re-registration', () => {
  const zh = deleteConfirmation('Grok · lab***', true);
  expect(zh).toContain('Grok · lab***');
  expect(zh).toMatch(/心跳或重启不会自动恢复.*重新登录.*手动重新同步/);
  expect(deleteConfirmation('Grok', false)).toMatch(/heartbeats and restarts won't restore.*sign in again.*manually resync/);
});

test('delete treats a stripped 404 and a Hub not-found code alike without leaking codes', async () => {
  const missing = Response.json({ok:false}, {status:404});
  const coded = Response.json({error:'subscription_account_not_found'}, {status:409});
  expect(await deleteFailure(missing,true)).toBe('账号已不存在或已被删除。');
  expect(await deleteFailure(coded,true)).toBe('账号已不存在或已被删除。');
  expect(await deleteFailure(new Response(null,{status:404}),false)).toContain('already been deleted');
  expect(await deleteFailure(new Response('Forbidden',{status:403}),true)).toContain('删除失败');
  expect(await deleteFailure(new Response(null,{status:204}),true)).toBe('');
});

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
