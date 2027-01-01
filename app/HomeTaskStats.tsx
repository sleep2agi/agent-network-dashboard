'use client';
import Link from 'next/link';
import { useT } from './lib/ui-lang';
import styles from './Home.module.css';
import {useStats,useTaskStats} from './lib/hooks';
import {useNetworkId} from './lib/network-context';
export type Counts = {status:string;count:number}[] | null;
export function useHomeCounts(initialNetwork:string,initialCounts:Counts){
 const {networkId,ready}=useNetworkId();
 const seeded=!!initialNetwork&&(!ready||networkId===initialNetwork);
  const { stats: liveStats } = useStats();
  const stats = liveStats ?? (seeded && initialCounts ? {tasks:{by_status:initialCounts}} : null);
  // 首页只在 /api/stats 没给 by_status 时才需要统计任务状态。
  // 以前回退是拉 tasks?limit=500（生产实测 665,867 B）；现在改叫服务端计数端点
  //（/api/hub/task-stats，回几百字节），浏览器不再为 5 个数字下载 666 KB。
  const statsHasTaskStatus = Boolean(stats?.tasks?.by_status?.length);
  const { taskStats: fallbackTaskStats, loaded: fallbackLoaded, error: fallbackError } = useTaskStats(stats != null && !statsHasTaskStatus);
  // Task stats: prefer /api/stats, fallback to manual
  const taskStats: Record<string, number> = {};
  if (stats?.tasks?.by_status?.length) {
    for (const s of stats.tasks.by_status) {
      taskStats[s.status] = s.count;
    }
  } else if (fallbackTaskStats) {
    Object.assign(taskStats, fallbackTaskStats);
  }

  // `.619`：统计是否已经读到（决定显示数字还是「读取中」）。
  // 两条路径任一完成即算读到：/api/stats 自带 by_status，或兜底端点的 SWR 已返回。
  const taskStatsReady = statsHasTaskStatus || fallbackLoaded;

 return {taskStats,taskStatsReady,fallbackError};
}
export function HomeTaskStats({ network, counts }: { network: string; counts: Counts }) {
  const { taskStats, taskStatsReady, fallbackError } = useHomeCounts(network, counts);
  const t = useT();
  return (
    <div className={styles.tasks}>
      <div>
        <span className="font-medium text-[var(--fg)]">{t('任务', 'Tasks')}</span>
        {taskStatsReady ? <>
          <span><i style={{ background: 'var(--success)' }} />{taskStats.running || 0} {t('运行中', 'running')}</span>
          <span><i style={{ background: taskStats.failed ? 'var(--danger)' : 'var(--fg-dim)' }} />{taskStats.failed || 0} {t('失败', 'failed')}</span>
        </> : <span>{fallbackError ? t('统计暂不可用', 'Counts unavailable') : t('统计读取中…', 'Loading…')}</span>}
      </div>
      <Link href="/tasks" prefetch={false}>{t('查看全部', 'View all')}
        <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12h16m-6-6 6 6-6 6" />
        </svg>
      </Link>
    </div>
  );
}
