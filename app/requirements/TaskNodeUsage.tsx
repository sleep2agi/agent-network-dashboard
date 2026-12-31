'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useT } from '../lib/ui-lang';
import { taskNodeUsage } from '../lib/task-node-usage';
import { TOKEN_USAGE_WINDOWS } from '../lib/token-usage';
import css from './RequirementDashboard.module.css';
import styles from './TaskNodeUsage.module.css';

const digits = new Intl.NumberFormat('en-US');
type Chart = ReturnType<typeof taskNodeUsage>;

export default function TaskNodeUsage({ network, refresh }: { network: string; refresh: number }) {
  const t = useT();
  const windowKey = useSearchParams().get('token_window');
  const hours = TOKEN_USAGE_WINDOWS.find(w => w.key === windowKey)?.sinceHours ?? 168;
  const [revision, setRevision] = useState(0);
  return (
    <section className={css.card} data-testid="task-token-chart">
      <div className={styles.header}>
        <div>
          <h2>{t('Agent Token 消耗', 'Agent token usage')}</h2>
          <small>{t('当前网络可见节点 · 含缓存读取 · 不按项目筛选', 'Visible nodes in this network · Includes cache reads · All projects')}</small>
        </div>
        <div className={styles.controls}>
          {TOKEN_USAGE_WINDOWS.map(w => (
            <button key={w.key} data-testid={`task-token-${w.sinceHours}`} type="button" aria-pressed={hours === w.sinceHours}
              onClick={() => {
                const url = new URL(window.location.href);
                url.searchParams.set('token_window', w.key);
                window.history.replaceState(null, '', url);
              }}>{t(`近 ${w.labelZh}`, w.labelEn)}</button>
          ))}
          <button type="button" aria-label={t('刷新用量', 'Refresh usage')} onClick={() => setRevision(n => n + 1)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M21 3v6h-6M21 9a9 9 0 1 0 0 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
      <Report key={JSON.stringify([network, hours, refresh, revision])} network={network} hours={hours} />
    </section>
  );
}

function Report({ network, hours }: { network: string; hours: number }) {
  const t = useT();
  const [data, setData] = useState<Chart>();
  const [error, setError] = useState<number>();
  const [all, setAll] = useState(false);
  const [focus, setFocus] = useState('');
  useEffect(() => {
    if (!network || network === 'all') return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const query = new URLSearchParams({ network_id: network, since_hours: String(hours) });
    let active = true;
    async function load() {
      const res = await fetch(`/api/hub/token-usage?${query}`, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) { if (active) setError(res.status); return; }
      const chart = taskNodeUsage(await res.json(), network, hours);
      if (active) setData(chart);
    }
    load().catch(() => { if (active) setError(500); }).finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [network, hours]);

  if (!network || network === 'all') return <p>{t('请选择一个网络后查看用量。', 'Select a network to see usage.')}</p>;
  if (error) return <p role="alert">{error === 401 || error === 403 ? t('当前账号无法读取此网络的用量。', 'Access denied.')
    : error === 404 || error === 501 ? t('当前 Hub 不支持用量查询。', 'This Hub does not support usage reports.')
    : t('暂时无法读取用量，请重试。', 'Could not load usage. Try again.')}</p>;
  if (!data) return <p role="status">{t('正在读取用量…', 'Loading usage…')}</p>;
  const { rows, total } = data;
  if (!rows.length) return <p>{t('所选时段暂无节点上报用量。', 'No usage reports for this period.')}</p>;

  return (
    <div className={styles.charts}>
      <div className={styles.pie}>
        <small>{t('消耗占比', 'Usage share')}</small>
        {total > 0 && <svg aria-hidden viewBox="0 0 100 100">
          {rows.map((r, i) => r.path && <path key={r.id} d={r.path} fill={`var(--slice-${i % 6})`}
            stroke="var(--bg-secondary)" strokeWidth=".65" opacity={focus && focus !== r.id ? 0.24 : 1} />)}
        </svg>}
        <strong data-testid="task-token-total">{total ? `${digits.format(total)} Tokens` : t('该时段 Token 消耗为 0', 'No tokens used in this period')}</strong>
      </div>
      <div className={styles.bars}>
        {(all ? rows : rows.slice(0, 5)).map((r, i) => (
          <button className={styles.bar} type="button" key={r.id} aria-pressed={r.id === focus} disabled={!r.tokens}
            onClick={() => setFocus(focus === r.id ? '' : r.id)}>
            <i style={{ background: `var(--slice-${i % 6})` }} />
            <span>{r.label}</span><span>{digits.format(r.tokens)}</span><small>{r.percent}</small>
            <span className={styles.track}><span style={{ width: `${r.width}%`, background: `var(--slice-${i % 6})` }} /></span>
          </button>
        ))}
        {rows.length > 5 && <button className={styles.expand} type="button" data-testid="task-token-expand" aria-expanded={all}
          onClick={() => { setAll(!all); setFocus(''); }}>
          {all ? t('收起', 'Show less') : t(`展开全部 ${rows.length} 个节点`, `Show all ${rows.length} nodes`)}
        </button>}
      </div>
    </div>
  );
}
