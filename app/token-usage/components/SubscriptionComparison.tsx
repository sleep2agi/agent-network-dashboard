'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useT } from '@/app/lib/ui-lang';
import { compareMonthlyFee, formatAmount, type Currency, subscriptionMonth, type RawTokenUsageResponse, type SubscriptionNode } from '@/app/lib/token-usage';

export function SubscriptionComparison({ network, fetcher }: {
  network: string; fetcher: (path: string) => Promise<RawTokenUsageResponse>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Ask for labels from the last 31 days. Only the Hub's separate calendar
  // aggregate is used in the calculation, never the rolling window totals.
  const query = new URLSearchParams({ network_id: network, since_hours: '744', include_subscription_month: '1' });
  const { data, error, isLoading, mutate } = useSWR(open ? '/api/hub/token-usage?' + query : null, fetcher, {
    keepPreviousData: false, shouldRetryOnError: false, revalidateOnFocus: true,
  });
  const result = data && subscriptionMonth(data, network);
  return (
    <section className="tok-card scroll-my-20 rounded-2xl px-4 sm:px-5" data-testid="monthly-comparison">
      <button type="button" className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-sm font-medium"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('本月订阅对比', 'Monthly subscription comparison')}
        <span className="text-xs text-[var(--fg-muted)]">{open ? t('收起', 'Close') : t('按月费试算', 'Compare with fee')}</span>
      </button>
      {open && (
        <div className="pb-4 text-sm">
          {error ? <button className="underline" type="button" onClick={() => void mutate()}>{t('读取失败，重试', 'Could not load. Retry')}</button>
            : isLoading ? t('正在读取本月用量…', 'Loading monthly usage…')
            : !result ? t('暂无本月订阅明细，请检查 Hub 版本。', 'Monthly data unavailable. Check the Hub version.')
            : !result.nodes.length ? t('本月还没有可见的订阅记录。', 'No visible subscription usage this month.')
            : <Calculator key={result.month} {...result} />}
        </div>
      )}
    </section>
  );
}

function Calculator({ month, nodes }: { month: string; nodes: SubscriptionNode[] }) {
  const t = useT();
  const [currency, setCurrency] = useState<Currency>(() =>
    nodes.some(row => row.cny !== null) && nodes.every(row => row.equivalent === null) ? 'CNY' : 'USD');
  const [fee, setFee] = useState('');
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const included = picked ? nodes.filter(row => picked.has(row.id)) : nodes;
  const { equivalent, unpriced, priced, turns, validFee, ratio, difference } = compareMonthlyFee(included, fee, currency);
  const other = turns - unpriced - priced;
  const pct = ratio === null ? '' : ratio > 0 && ratio < 0.001 ? '<0.1%'
    : ratio < 1 && ratio > 0.9995 ? '<100%'
    : (ratio * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
  return (
    <>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-[var(--fg-muted)]">
        <span>{month} UTC</span>
        <span>{t(`已选 ${included.length} / ${nodes.length} 个节点`, `${included.length} of ${nodes.length} nodes`)}</span>
        <span>{t(`计入 ${priced} / ${turns} 轮`, `${priced} of ${turns} turns included`)}</span>
        {unpriced > 0 && <span>{t(`${unpriced} 轮未定价`, `${unpriced} unpriced ${unpriced === 1 ? 'turn' : 'turns'} omitted`)}</span>}
        {other > 0 && <span>{t(`${other} 轮币种不同，未折算`, `${other} in another currency, no conversion`)}</span>}
      </div>
      {nodes.length > 1 && <details className="mb-3 text-xs">
        <summary className="min-h-11 cursor-pointer py-3 font-medium sm:min-h-0 sm:py-1">{t('选择共用同一套餐的节点', 'Select nodes sharing a plan')}</summary>
        <div className="my-1 flex gap-4">
          <button type="button" className="min-h-11 min-w-11 py-2 underline sm:min-h-0 sm:min-w-0" onClick={() => setPicked(null)}>{t('全选', 'Select all')}</button>
          <button type="button" className="min-h-11 min-w-11 py-2 underline sm:min-h-0 sm:min-w-0" onClick={() => setPicked(new Set())}>{t('清空', 'Clear')}</button>
        </div>
        <div className="grid max-h-44 gap-x-4 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
          {nodes.map(row => <label key={row.id} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 py-2 sm:min-h-0">
            <input type="checkbox" checked={!picked || picked.has(row.id)} onChange={e => {
              const next = new Set(picked ?? nodes.map(n => n.id));
              if (e.currentTarget.checked) next.add(row.id);
              else next.delete(row.id);
              setPicked(next);
            }} />
            <span className="min-w-0 flex-1 text-pretty [overflow-wrap:anywhere]" title={row.id}>{row.alias}</span>
            <span className="text-right tabular-nums">
              {[row.equivalent === null ? '' : formatAmount(row.equivalent, 'USD'),
                row.cny === null ? '' : formatAmount(row.cny, 'CNY')].filter(Boolean).join(' · ') || t('未定价', 'Unpriced')}
            </span>
          </label>)}
        </div>
      </details>}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 tabular-nums">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="monthly-fee">{t('所选套餐月费', 'Monthly fee for selection')}</label>
          <select aria-label={t('月费币种', 'Fee currency')} value={currency}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-sm"
            onChange={e => { setCurrency(e.target.value === 'CNY' ? 'CNY' : 'USD'); setFee(''); }}>
            <option value="USD">USD</option><option value="CNY">CNY</option>
          </select>
          <input type="text" inputMode="decimal" autoComplete="off" value={fee} onChange={e => setFee(e.target.value)}
            id="monthly-fee" data-testid="monthly-fee" maxLength={12} placeholder="0.00" aria-invalid={!!fee && !validFee}
            className="w-24 rounded-lg border border-[var(--border)] bg-transparent p-2 text-base" />
        </div>
        <div role="status" className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {!included.length ? t('请先选择节点', 'Select a node')
            : equivalent === null ? t('暂无可折算的单轮用量', 'No priced usage to compare')
            : <><span>{t('API 等效', 'API equivalent')} <strong>{formatAmount(equivalent, currency)}</strong></span>
              {difference !== null && <span>{t(`相当于月费的 ${pct}`, `${pct} of the monthly fee`)}</span>}
              {difference !== null && difference !== 0 && <span>
                {difference > 0 ? t('高于月费', 'Above fee') : t('低于月费', 'Below fee')} {formatAmount(Math.abs(difference), currency)}
              </span>}</>}
          {fee && !validFee && <span>{t('请输入正数，最多两位小数', 'Enter a positive amount with up to two decimals')}</span>}
        </div>
      </div>
      {ratio !== null && (
        <div aria-hidden className="mt-3 h-1 overflow-hidden rounded-full bg-[var(--border)]">
          <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(1, ratio) * 100}%` }} />
        </div>
      )}
      <p className="mt-3 text-xs leading-relaxed text-[var(--fg-muted)]">
        {t('按 UTC 自然月内已上报的订阅轮次估算，与实际账单或节省金额可能不同。月费仅在本页计算。', 'Based on reported subscription turns this UTC month. Actual charges and savings may differ. Your fee stays on this page.')}
      </p>
    </>
  );
}
