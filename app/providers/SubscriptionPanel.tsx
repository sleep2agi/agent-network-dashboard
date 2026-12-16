'use client';

import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { brands, canDelete, countdown, remaining, type Overview, type Provider, type Subscription, type WindowQuota } from './subscriptions';

const endpoint = '/api/hub/subscription-accounts';
const providers = Object.keys(brands) as Provider[];
const colors = { openai: 'var(--success)', grok: 'var(--hl)', antigravity: 'var(--accent)' };

async function load(url: string): Promise<Overview | null> {
  const response = await fetch(url, { cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(String(response.status));
  const data = await response.json();
  if (!data?.summary?.by_provider || !Array.isArray(data.accounts)) throw new Error('Invalid response');
  return data;
}

function Meter({ label, quota, now, zh }: { label: string; quota: WindowQuota | null; now: number; zh: boolean }) {
  const pct = remaining(quota);
  return <div className="space-y-1.5">
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span>{label}</span><strong>{pct === null ? '—' : `${pct}%`}</strong>
      <span className="ml-auto text-[var(--fg-muted)]">{countdown(quota?.reset_at ?? null, now, zh)}</span>
    </div>
    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
      {pct !== null && <div className="h-full rounded-full" style={{ width: `${pct}%`, background: pct <= 20 ? 'var(--warning)' : 'var(--success)' }} />}
    </div>
  </div>;
}

function AccountCard({ account: a, now, zh, remove, busy }: {
  account: Subscription; now: number; zh: boolean; busy: boolean;
  remove?: (account: Subscription, label: string) => void;
}) {
  const q = a.quota;
  const label = a.is_anonymous_fallback ? `${zh ? '匿名节点' : 'Anonymous node'} · ${a.nodes[0]?.alias || '—'}`
    : a.account_label || (zh ? '账号未上报' : 'Unreported account');
  const windows = { five_hour: zh ? '5 小时' : '5h', weekly: zh ? '周' : 'Weekly', monthly: zh ? '月' : 'Monthly' };
  const status = zh ? { ok:'正常', error:'异常', unknown:'未知', exhausted:'已耗尽' }[a.status] : a.status;
  const tone = a.status === 'error' || a.status === 'exhausted' ? 'var(--danger)' : a.status === 'ok' ? 'var(--success)' : 'var(--fg-muted)';
  const money = (value?: number | null) => value == null ? '—' : `$${value.toFixed(2)}`;
  return <article className={`flex min-w-0 flex-col gap-3 rounded-xl border bg-[var(--bg-secondary)] p-4 text-xs [overflow-wrap:anywhere] ${a.low_quota ? 'border-[var(--warning)]' : 'border-[var(--border)]'}`}>
    <header className="flex flex-wrap items-center gap-2">
      <span className="h-2 w-2 rounded-full" style={{ background: colors[a.provider] }} />
      <strong className="text-sm">{brands[a.provider]}</strong>
      {a.plan_type && <span className="rounded bg-[var(--bg)] px-2 py-1">{a.plan_type}</span>}
      <span className="ml-auto" style={{ color: tone }}>{status}</span>
    </header>
    <div className="flex flex-wrap items-center gap-2"><b className="text-sm">{label}</b>
      {a.low_quota && <strong className="rounded bg-[var(--warning)]/10 px-2 py-1 text-[var(--warning)]">{zh ? '低额度' : 'Low quota'}</strong>}
    </div>
    <div className="space-y-3 tabular-nums">
      {(Object.keys(windows) as (keyof typeof windows)[]).map(k => <Meter key={k} label={windows[k]} quota={q[k]} now={now} zh={zh} />)}
    </div>
    {a.provider === 'grok' && <p>{q.billing_cycle && `${windows[q.billing_cycle]} · `}{zh ? '余额' : 'Balance'} {money(q.remaining_usd)} / {money(q.limit_usd)}</p>}
    {q.groups?.length ? <details>
      <summary className="cursor-pointer py-2">{zh ? '模型组' : 'Model groups'} ({q.groups.length}) · {q.active_group || '—'}</summary>
      {q.groups.map(group => <div key={group.name} className="space-y-2 py-2"><b>{group.name}</b>
        {group.buckets.map(bucket => <Meter key={bucket.id} label={bucket.window} quota={bucket} zh={zh} now={now} />)}
      </div>)}
    </details> : null}
    <div className="mt-auto border-t border-[var(--border)] pt-1">
      <details><summary className="cursor-pointer py-3 text-[var(--fg-muted)]">{zh ? '挂载节点在线' : 'Nodes online'} · {a.online_node_count}/{a.total_node_count}</summary>
        {a.nodes.map(n => <div key={n.node_id} className="flex justify-between gap-2 py-1"><span>{n.alias || n.node_id}</span>
          <span className={n.online ? 'text-[var(--success)]' : 'text-[var(--fg-muted)]'}>{n.online ? (zh ? '在线' : 'Online') : (zh ? '离线' : 'Offline')}</span></div>)}
      </details>
      {remove && <button type="button" disabled={busy} onClick={() => remove(a, label)} className="min-h-9 text-[var(--danger)] disabled:opacity-50">{zh ? '删除账号记录' : 'Delete record'}</button>}
    </div>
  </article>;
}

export function SubscriptionPanel({ network, zh }: { network: string; zh: boolean }) {
  const [filter, setFilter] = useState<Provider | ''>('');
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const query = new URLSearchParams({ network_id: network });
  const { data, error, mutate, isValidating } = useSWR(`${endpoint}?${query}`, load, { refreshInterval: 60000 });
  const { data: allowed, error: authError } = useSWR(['subscription-role', network], async () => {
    const res = await fetch('/api/hub/auth', { cache: 'no-store' });
    return res.ok && canDelete(await res.json(), network);
  }, { refreshInterval: 60000 });
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  async function remove(a: Subscription, label: string) {
    const target = `${brands[a.provider]} · ${label}`;
    if (!window.confirm(zh ? `删除「${target}」的登记记录？节点再次上报后可能重新出现。` : `Delete the record for ${target}? A new node report may restore it.`)) return;
    setBusy(true);
    setFailure('');
    try {
      const res = await fetch(`${endpoint}/${encodeURIComponent(a.id)}?${query}`, { method: 'DELETE', cache: 'no-store' });
      if (!res.ok) {
        setFailure(`${zh ? '删除失败' : 'Delete failed'} (HTTP ${res.status})`);
      }
      await mutate();
    } catch {
      setFailure(zh ? '无法确认删除结果，请刷新核对' : 'Unable to confirm deletion. Refresh to check.');
    } finally { setBusy(false); }
  }
  const accounts = data?.accounts.filter(a => !filter || a.provider === filter) ?? [];
  const summary = data?.summary;
  return <section data-testid="subscription-overview" className="mb-6 max-w-5xl space-y-3 border-b border-[var(--border)] pb-5">
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-base font-semibold">{zh ? '已登录订阅账号与额度' : 'Signed-in subscriptions & quotas'}</h2>
      <button type="button" className="ml-auto min-h-9 text-xs text-[var(--fg-muted)]" disabled={isValidating} onClick={() => void mutate()}>{zh ? '刷新额度' : 'Refresh quotas'}</button>
    </div>
    {failure && <p role="alert" className="text-sm text-[var(--danger)]">{failure}</p>}
    {error ? <p role="alert">{zh ? '订阅账号读取失败' : 'Could not load subscriptions'} ({error.message})</p>
      : data === null ? <p className="text-sm text-[var(--fg-muted)]">{zh ? '当前 Hub 暂不支持订阅总览，请升级 Hub。' : 'Upgrade Hub to view subscriptions.'}</p>
      : !summary ? <p role="status">{zh ? '正在读取额度…' : 'Loading quotas…'}</p> : <>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span>{zh ? '已登记账号' : 'Registered'} <b>{summary.total_accounts}</b></span>
          <span className={summary.low_quota_count ? 'text-[var(--warning)]' : ''}>{zh ? '低额度预警' : 'Low quota'} <b>{summary.low_quota_count}</b></span>
          <span className="text-[var(--fg-muted)]">{zh ? '进度条表示剩余额度' : 'Bars show remaining quota'}</span>
        </div>
        <div className="flex flex-wrap gap-2">{(['', ...providers] as const).map(key => <button type="button" key={key} aria-pressed={filter === key}
          onClick={() => setFilter(key)} className="min-h-10 rounded-full border border-[var(--border)] px-3 text-xs aria-pressed:border-[var(--hl)] aria-pressed:bg-[var(--hl)]/10 aria-pressed:text-[var(--hl)]">
          {key ? `${brands[key]} ${summary.by_provider[key]}` : (zh ? '全部' : 'All')}
        </button>)}</div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {accounts.map(a => <AccountCard key={a.id} account={a} now={now} zh={zh} busy={busy} remove={allowed && !authError ? remove : undefined} />)}
          {!accounts.length && <p className="text-sm text-[var(--fg-muted)]">{zh ? '暂无已登记的订阅账号' : 'No registered subscriptions'}</p>}
        </div>
      </>}
  </section>;
}
