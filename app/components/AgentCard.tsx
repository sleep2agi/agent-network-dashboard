'use client';

import { useState, memo } from 'react';
import { SESSION_STATUS_LABEL } from '../lib/status';
import Link from 'next/link';
import { Session } from './types';
import { timeAgo } from './utils';
import { AliasAvatar } from './AliasAvatar';
import { useHasDraft } from '../lib/chat-drafts';
import { useMuted } from '../lib/chat-mute';
import { usePinned } from '../lib/chat-pin';
import dynamic from 'next/dynamic';
// 同上：仅在打开设置时需要，避免参与首屏水合。
const NodeSettingsPanel = dynamic(
  () => import('./NodeSettingsPanel').then((m) => ({ default: m.NodeSettingsPanel })),
  { ssr: false },
);
import { useT } from '../lib/ui-lang';
import { shortModel, shortServer } from '../lib/node-format';
import styles from './AgentCard.module.css';

interface AgentCardProps {
  session: Session;
  hasSse: boolean;
  presenceKnown: boolean;
  sseCount: number;
  onChat?: (alias: string) => void;
  /** R8 (Vincent: 微信式未读角标): unread count for this conversation.
   *  Passed as a prop (computed once page-level) so the R6 memo keeps
   *  protecting against fleet-wide re-render storms. */
  unreadCount?: number;
}

function AgentCardInner({ session: s, hasSse, presenceKnown, sseCount, onChat, unreadCount = 0 }: AgentCardProps) {
  const t = useT();
  const hasDraft = useHasDraft(s.alias);
  const muted = useMuted(s.alias);
  const pinned = usePinned(s.alias);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // A new live connection may arrive before the next status report.
  const status = !presenceKnown ? 'unknown' : !hasSse ? 'offline'
    : s.status === 'offline' ? 'idle' : s.status;
  const statusLabel = status === 'unknown' ? t('未知', 'Unknown')
    : status === 'offline' ? t('离线', 'Offline') : t(SESSION_STATUS_LABEL[status] || status, status);
  const detail = [s.agent, shortModel(s.model), s.server ? shortServer(s.server) : ''].filter(Boolean).join(' · ');
  const progress = Math.min(s.progress, 100);
  const canChat = !!onChat && hasSse;
  return (
    <>
      {settingsOpen && <NodeSettingsPanel session={s} onClose={() => setSettingsOpen(false)} />}
      <article className={`anet-agent-card ${styles.person}`} data-status={status}>
        <Link href={`/node?alias=${encodeURIComponent(s.alias)}`} prefetch={false}
          aria-label={canChat ? t(`与${s.alias}对话`, `Chat with ${s.alias}`) : t(`查看${s.alias}详情`, `View ${s.alias} details`)}
          onClick={e => {
            if (canChat && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              onChat(s.alias);
            }
          }}>
          <span className={styles.avatar}>
            <AliasAvatar alias={s.alias} size={38} />
            {unreadCount > 0 && <span className={styles.badge} data-muted={muted}
              aria-label={muted ? t('有未读（已静音）', 'Unread (muted)') : t(`${unreadCount} 条未读`, `${unreadCount} unread`)}>
              {!muted && (unreadCount > 99 ? '99+' : unreadCount)}
            </span>}
          </span>
          <span className={styles.info}>
            <span className={styles.name}>
              <strong title={s.alias}>{s.alias}</strong>
              {pinned && <svg role="img" aria-label={t('已置顶', 'Pinned')} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                <path d="M8 3h8l-1 7 3 3v1H6v-1l3-3zM12 14v7"/>
              </svg>}
              {hasDraft && <span className="text-[var(--danger)] text-xs">{t('草稿', 'Draft')}</span>}
            </span>
            <span className={styles.detail} title={[s.task, detail].filter(Boolean).join(' · ')}>{s.task || detail || '—'}</span>
            {progress > 0 && <span role="progressbar" className={styles.progress} aria-label={t('任务进度', 'Task progress')}
              aria-valuenow={progress} title={`${progress}%`}>
              <span style={{ width: `${progress}%` }} />
            </span>}
          </span>
          <span className={styles.state}>
            <span title={hasSse ? `SSE × ${sseCount}` : statusLabel}>
              {canChat ? <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                <path d="M20 15a3 3 0 0 1-3 3H9l-5 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z" />
              </svg> : <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 6 6 6-6 6" /></svg>}
              {statusLabel}
            </span>
            <span suppressHydrationWarning>{progress > 0 ? `${progress}%` : timeAgo(s.updated_at)}</span>
          </span>
        </Link>
        <button type="button" aria-label={t(`${s.alias} 节点设置`, `Settings for ${s.alias}`)} onClick={() => setSettingsOpen(true)}>
          <svg width="17" height="17" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
            <circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" />
          </svg>
        </button>
      </article>
    </>
  );
}

// Keep polling and unrelated SSE events from re-rendering every member.
const CARD_FIELDS = [
  'alias', 'status', 'agent', 'task', 'progress', 'server', 'updated_at',
  'node_id', 'network_id', 'model', 'runtime', 'channels', 'session_id',
] as const;

export const AgentCard = memo(AgentCardInner, (prev, next) => {
  if (prev.presenceKnown !== next.presenceKnown || prev.hasSse !== next.hasSse || prev.sseCount !== next.sseCount || prev.onChat !== next.onChat || prev.unreadCount !== next.unreadCount) return false;
  const a = prev.session as unknown as Record<string, unknown>, b = next.session as unknown as Record<string, unknown>;
  for (const k of CARD_FIELDS) if (a[k] !== b[k]) return false;
  return true;
});
