'use client';

import type { TaskListItem } from '../components/TaskList';
import { AliasAvatar } from '../components/AliasAvatar';
import { previewContent } from '../components/utils';
import { STATUS_LABEL } from '../lib/status';
import { running, unfinished } from '../lib/task-progress';
import styles from './Tasks.module.css';

// All values describe the visible page, including the department filter.
// No second query and no assumption that the page represents the whole Hub.
export function TaskOverview({ tasks, totalSaturated, limit, onSelect }: {
  tasks: TaskListItem[];
  totalSaturated: boolean;
  limit: number;
  onSelect: (id: string) => void;
}) {
  const open = tasks.filter(task => unfinished(task.status));
  const underway = open.filter(task => running(task.status)).length;
  const failed = tasks.filter(task => task.status === 'failed');
  const replied = tasks.filter(task => task.status === 'replied').length;
  const focus = [...failed, ...open].slice(0, 5);
  const metrics = [
    { label: '运行中', count: underway, color: 'var(--success)' },
    { label: '待执行', count: open.length - underway, color: 'var(--accent)' },
    { label: '失败', count: failed.length, color: 'var(--danger)' },
    { label: '已回复', count: replied, color: 'var(--fg-dim)' },
    { label: '其他', count: tasks.length - open.length - failed.length - replied, color: 'var(--border-hover)' },
  ].filter(metric => metric.count > 0);
  return <div className={styles.summary}>
    <header>
      <h2>任务概览</h2>
      <span>当前列表共 {tasks.length} 条{totalSaturated ? `（单次最多显示 ${limit} 条，实际可能更多）` : ''}</span>
    </header>
    <div className={styles.card}>
      <div className={styles.track} aria-hidden>{metrics.map(m =>
        <i key={m.label} style={{ flex: m.count, background: m.color }} />
      )}</div>
      <div className={styles.metrics}>{metrics.map(m =>
        <span key={m.label}><i style={{ background: m.color }} />{m.label} <strong>{m.count}</strong></span>
      )}</div>
    </div>
    {focus.length > 0 && <div className={styles.card}>
      <h3>需要跟进</h3>
      {focus.map(task => <button key={task.task_id} onClick={() => onSelect(task.task_id)} type="button">
        <AliasAvatar alias={task.to_name} size={34} />
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate font-medium">{previewContent(task.content) || '暂无内容'}</span>
          <span className="mt-0.5 block truncate text-xs text-[var(--fg-muted)]">{task.from_name} → {task.to_name}</span>
        </span>
        <span className="shrink-0 text-xs" style={{ color: task.status === 'failed' ? 'var(--danger)' : 'var(--accent-text)' }}>
          {STATUS_LABEL[task.status] || task.status}
        </span>
        <svg width="16" height="16" className="shrink-0 text-[var(--fg-dim)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <path d="m9 5 7 7-7 7"/>
        </svg>
      </button>)}
    </div>}
    <p>从左侧选择任务查看详情，也可以按 <kbd>↑</kbd> <kbd>↓</kbd> 切换。</p>
  </div>;
}
