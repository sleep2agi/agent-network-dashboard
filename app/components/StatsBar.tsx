'use client';

import { useT } from '../lib/ui-lang';
import styles from '../Home.module.css';

interface StatsBarProps {
  online: number;
  working: number;
  total: number;
  presenceUnknown?: boolean;
  placeholder?: boolean;
}

export function StatsBar({ online, working, total, presenceUnknown = false, placeholder = false }: StatsBarProps) {
  const t = useT();
  // Missing presence must never imply a disconnected or empty network.
  const empty = !placeholder && total === 0;
  const unavailable = placeholder ? '—' : '?';
  const onlineDisplay = presenceUnknown ? unavailable : online;
  const offlineDisplay = presenceUnknown ? unavailable : total - online;
  const share = !presenceUnknown && total ? Math.round(100 * online / total) : null;
  if (empty) {
    return <div className={styles.emptyStats}>
      <span>{onlineDisplay} {t('在线', 'online')}</span>
      <span>{presenceUnknown ? '?' : working} {t('工作中', 'working')}</span>
      <span>{presenceUnknown ? '?' : total} {t('节点', 'registered')}</span>
    </div>;
  }

  return <>
    {presenceUnknown && !placeholder &&
      <p className={styles.unavailable} role="status">{t('暂时无法读取在线状态', 'Presence unavailable')}</p>}
    <div className={styles.stats} aria-busy={placeholder}>
      <div className={styles.metric}>
        <div>
          <strong>{onlineDisplay}</strong>
          <span>{t('在线', 'Online')}</span>
        </div>
        {share !== null &&
          <div className={styles.ratio} title={t(`占全队 ${share}%`, `${share}% online`)}>
            <svg viewBox="0 0 40 40" aria-hidden>
              <circle cx="20" cy="20" r="17" fill="none" stroke="var(--border)" strokeWidth="3.5" />
              <circle cx="20" cy="20" r="17" fill="none" stroke="var(--success)" strokeWidth="3.5"
                pathLength="100" strokeDasharray={`${share} 100`} transform="rotate(-90 20 20)" />
            </svg>
            {share}%
          </div>}
      </div>
      {(placeholder || working > 0) && <div className={styles.metric}>
        <div>
          <strong>{placeholder ? '—' : working}</strong>
          <span>{t('工作中', 'Working')}</span>
        </div>
        <svg aria-hidden viewBox="0 0 24 24" className={styles.metricIcon}>
          <path d="M3 12h4l3-8 4 16 3-8h4" />
        </svg>
      </div>}
      <div className={styles.metric}>
        <div>
          <strong>{offlineDisplay}</strong>
          <span>{t('离线', 'Offline')}</span>
        </div>
        <svg aria-hidden viewBox="0 0 24 24" className={styles.metricIcon}>
          <path d="M3 3l18 18M2 8a15 15 0 0 1 3-2m4-1a15 15 0 0 1 13 3M5 12a10 10 0 0 1 4-2m5 0a10 10 0 0 1 5 2M8 16a6 6 0 0 1 8 0M12 20h.01" />
        </svg>
      </div>
      <div className={styles.metric}>
        <div>
          <strong>{placeholder ? '—' : total}</strong>
          <span>{t('总数', 'Total nodes')}</span>
        </div>
        <svg aria-hidden viewBox="0 0 24 24" className={styles.metricIcon}>
          <rect x="3" y="4" width="18" height="6" rx="2" />
          <rect x="3" y="14" width="18" height="6" rx="2" />
          <path d="M7 7h.01M7 17h.01" />
        </svg>
      </div>
    </div>
  </>;
}
