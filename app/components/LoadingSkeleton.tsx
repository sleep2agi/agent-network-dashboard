'use client';

import { useT } from '../lib/ui-lang';
import styles from '../Home.module.css';

// The page already streams the header and summary. Only reserve the area
// below them while waiting for sessions.
export function LoadingSkeleton() {
  const t = useT();
  return <div className={styles.board} data-split="true" role="status">
    <span className="sr-only">{t('正在读取节点列表', 'Loading team members')}</span>
    <div aria-hidden className={`${styles.network} hidden lg:block`}>
      <div className="anet-skeleton-bar h-6 w-28 rounded-lg mb-4" />
      <div className="anet-skeleton-bar aspect-[1000/680] rounded-xl anet-skeleton-pulse" />
    </div>
    <div aria-hidden className={`${styles.team} overflow-hidden`}>
      <div className="anet-skeleton-bar h-6 w-24 rounded-lg mx-3 mb-4" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 p-3 anet-skeleton-pulse">
          <div className="anet-skeleton-bar w-10 h-10 rounded-full" />
          <div className="flex-1">
            <div className="anet-skeleton-bar h-3 w-1/3 rounded-full" />
            <div className="anet-skeleton-bar h-3 w-2/3 rounded-full mt-2" />
          </div>
        </div>
      ))}
    </div>
  </div>;
}
