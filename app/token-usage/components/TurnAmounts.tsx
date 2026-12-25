'use client';

import { useT } from '@/app/lib/ui-lang';
import { formatUsd, type TurnCosts } from '@/app/lib/token-usage';

export function TurnAmounts({ costs, hourly, turns, summary }: {
  costs?: TurnCosts | null; hourly: number; turns: number; summary?: boolean;
}) {
  const t = useT();
  const lines = costs ? [
    [t('实付', 'Billed'), costs.actual_cost_usd],
    [t('API 估算', 'API estimate'), costs.estimated_only_usd],
    [t('订阅等效', 'API equivalent'), costs.api_equivalent_usd],
  ] as const : [
    [t('小时汇总', 'Hourly total'), hourly > 0 ? hourly : null],
  ] as const;
  const priced = lines.flatMap(([label, amount]) => amount === null ? [] : [{ label, amount }]);
  const missing = costs && Math.max(0, turns - costs.turn_count);
  return (
    <div className={summary ? 'flex flex-wrap gap-x-4 gap-y-1.5 sm:block sm:space-y-1.5' : 'flex flex-wrap gap-x-3 gap-y-1 sm:flex-col sm:items-end'}>
      {priced.map(({ label, amount }) => (
        <div key={label} className={`flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 text-xs text-[var(--fg-muted)] ${summary ? 'max-sm:flex-col' : ''}`}>
          <span>{label}</span>
          <span
            className={`break-all font-medium tabular-nums text-[var(--fg)] ${summary ? 'text-base' : ''}`}
            title={`${amount} USD`}
          >
            {formatUsd(amount)}
          </span>
        </div>
      ))}
      {!priced.length && (
        <span className="text-xs text-[var(--fg-muted)]">
          {costs ? t('价格未知', 'Price unknown') : t('暂无费用数据', 'No cost data')}
        </span>
      )}
      {costs && (costs.unpriced_turn_count > 0 || !!missing) && (
        <div className={`text-xs text-[var(--fg-dim)] ${summary ? 'w-full' : ''}`}>
          {[
            costs.unpriced_turn_count > 0 && t(`${costs.unpriced_turn_count} 轮未定价`, `${costs.unpriced_turn_count} unpriced`),
            !!missing && t(`${missing} 轮无明细`, `${missing} without details`),
          ].filter(Boolean).join(' · ')}
        </div>
      )}
    </div>
  );
}
