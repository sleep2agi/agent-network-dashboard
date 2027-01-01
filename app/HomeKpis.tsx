'use client';

import Link from 'next/link';
import { useT } from './lib/ui-lang';
import { CommandEntry } from './components/CommandEntry';
import styles from './Home.module.css';
import { StatsBar } from './components/StatsBar';
import type { Session } from './components/types';
import { useHealth, useSessions } from './lib/hooks';
import { useNetworkId } from './lib/network-context';
import { isOnline, presenceStatus } from './lib/presence';

export function HomeHeader() {
  const t = useT();
  return <header className={styles.header}>
    <h1>{t('工作区概览', 'Workspace overview')}</h1>
    <div className={styles.actions}>
      <CommandEntry />
      <Link href="/nodes" prefetch={false}>
        <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
          <path d="M20 15a3 3 0 0 1-3 3H9l-5 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z" />
          <path d="M8 9h8M8 13h5" />
        </svg>
        {t('进入会话', 'Open chats')}
      </Link>
    </div>
  </header>;
}

export function KpiPlaceholder() {
  const t = useT();
  return <div data-testid="kpi-placeholder" aria-label={t('正在读取节点统计', 'Loading node counts')}><StatsBar placeholder presenceUnknown online={0} working={0} total={0} /></div>;
}

export function HomeKpis({ network, initial }: { network: string; initial: Session[] | null }) {
  const { networkId, ready } = useNetworkId();
  const seed = network && (!ready || network === networkId) ? initial : null;
  const { sessions, loaded } = useSessions({ lite: true, initial: seed });
  const { health } = useHealth();
  if (!loaded && !seed) return <KpiPlaceholder />;
  const list = loaded ? sessions : seed ?? [];
  const live = list.filter(s => isOnline(s, health?.sse_sessions || {}));
  const known = presenceStatus(health?.sse_sessions, health) === 'ready';
  return <StatsBar total={list.length} online={live.length} presenceUnknown={!known}
    working={(known ? live : list).filter(s => s.status === 'working').length} />;
}
