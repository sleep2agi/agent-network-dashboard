'use client';

import { startTransition, useState, useRef, memo, useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';

import { TopoGraph } from './components/TopoGraph';
// Loop R23: opening a chat tab (openTab state) re-rendered the whole
// Overview including the 15k-line TopoGraph SVG — measured ~300ms of the
// 1.0s panel-open TTI. Its three props are identity-stable between data
// changes (SWR structural sharing / health object / rare rename state),
// so a memo wrapper skips the redraw entirely on unrelated state churn.
const MemoTopoGraph = memo(TopoGraph);

/** 桌面通知：仅在用户开启、已授权、且页面不可见时弹系统通知。
 *  载荷在 SSE 事件的 data 里，这里摊平后交给纯函数判定。 */
// 同一事件可能因 SSE 重连被重放（实测：桩流关闭后重连，一条事件弹了 4 次）。
// 浏览器原生会按 tag 覆盖，但这里再加 10 秒去重，避免重复构造/闪烁。
const notifiedTags = new Map<string, number>();
function maybeDesktopNotify(event: { type?: string; data?: unknown }) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!('Notification' in window)) return;
  const data = (event.data && typeof event.data === 'object') ? event.data as Record<string, unknown> : {};
  const message = notificationFor(
    { ...data, type: event.type ?? '' },
    { enabled: readNotifyPreference(window.localStorage), permission: Notification.permission, hidden: document.hidden },
  );
  if (!message) return;
  const now = Date.now();
  const last = notifiedTags.get(message.tag) ?? 0;
  if (now - last < 10_000) return;
  if (notifiedTags.size > 50) notifiedTags.clear();
  notifiedTags.set(message.tag, now);
  try {
    const n = new Notification(message.title, { body: message.body, tag: message.tag });
    // 点通知把窗口拉回前台：否则用户点了没反应，还得自己找窗口。
    n.onclick = () => { try { window.focus(); n.close(); } catch { /* 忽略 */ } };
  } catch { /* 权限被回收等情况忽略 */ }
}
import { AgentCard } from './components/AgentCard';
import { LoadingSkeleton } from './components/LoadingSkeleton';
import { NodesEmptyState as EmptyState } from './components/EmptyState';
import { CommandCenter, useCommandCenter } from './components/CommandCenter';
import { useSessions, useHealth } from './lib/hooks';
import { useChatUnread } from './lib/chat-unread';
import { isPinned, usePinVersion } from './lib/chat-pin';
import { useSSE } from './lib/useSSE';
import { notificationFor, readNotifyPreference } from './lib/desktop-notify';
import { isOnline as presenceIsOnline, sseCountFor as presenceSseCountFor, presenceStatus } from './lib/presence';
import { useSWRConfig } from 'swr';

import type { Session } from './components/types';
import { useHomeCounts } from './HomeTaskStats';
import { useNetworkId } from './lib/network-context';
import { useT } from './lib/ui-lang';
import styles from './Home.module.css';

const desktop = '(min-width: 1024px)';
function subscribeViewport(onChange: () => void) {
  const media = window.matchMedia(desktop);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
const isDesktop = () => window.matchMedia(desktop).matches;

export default function HomeView({initialNetwork, initialSessions, initialCounts}: {initialNetwork: string; initialSessions: Session[] | null; initialCounts: {status:string;count:number}[] | null}) {
  const {networkId,ready} = useNetworkId();
  const seeded = !!initialNetwork && (!ready || networkId === initialNetwork);
  // #214 F1: the old "V3 auto-upgrade" guard here checked per-tab
  // sessionStorage and, when empty (every new tab / browser restart /
  // bookmark visit), logged out the *valid* cookie session and bounced
  // to /login. Unauthenticated access is already handled server-side
  // by proxy.ts (no cookie → /login); the sessionStorage blob is just
  // a client cache that pages re-hydrate on demand. A genuinely stale
  // pre-V3 cookie now surfaces as API 401s with the error banner
  // instead of silent session destruction.

  // lite：首页只用 alias/status/network_id 等字段；不拉 host / process_telemetry（约 65% 体积）。
  const { sessions, hint: sessHint, error: sessError, isLoading } = useSessions({ lite: true, initial: seeded ? initialSessions : null });
  const { health } = useHealth();
  const {taskStats} = useHomeCounts(initialNetwork, initialCounts);
  const t = useT();
  const wide = useSyncExternalStore(subscribeViewport, isDesktop, () => false);
  const [showTopo, setShowTopo] = useState(true);
  const [mountTopo, setMountTopo] = useState(false);
  useEffect(() => {
    if (isLoading) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => startTransition(() => setMountTopo(true)));
    });
    return () => cancelAnimationFrame(frame);
  }, [isLoading]);
  const cmd = useCommandCenter();
  // R8: one page-level unread computation; counts flow to memo'd cards as props.
  const { unreadCount, lastActivityAt } = useChatUnread();
  const [agentFilter, setAgentFilter] = useState<'all' | 'working' | 'idle' | 'offline'>('all');
  // 首页节点列表首屏限流（.516）：421 个节点原本一次全渲染 ⇒ 手机 docH 83,000px、
  // main 内 2962 个 div。这里按 60（桌面）/ 40（手机）一批渲染，其余点「显示更多」逐批展开。
  const pageSize = wide ? 60 : 40;
  const [pages, setPages] = useState(1);
  const visibleCount = pages * pageSize;
  const listRef = useRef<HTMLDivElement>(null);
  // #84: last node.renamed event — passed to TopoGraph so an open chat
  // popover follows the rename instead of pointing at a dead alias. `ts`
  // makes the effect re-fire even when the same from/to repeats.
  const [renameSignal, setRenameSignal] = useState<{ from: string; to: string; ts: number } | null>(null);
  const { mutate } = useSWRConfig();

  // SSE: instant revalidation on CommHub events
  // Opt-out via NEXT_PUBLIC_DISABLE_SSE=1 — avoids HTTP/1.1 head-of-line blocking on navigation
  const sseEnabled = process.env.NEXT_PUBLIC_DISABLE_SSE !== '1';
  const { connected: sseConnected, supported: sseSupported } = useSSE({
    url: '/api/hub/events',
    enabled: sseEnabled,
    onEvent: (event) => {
      maybeDesktopNotify(event);
      // #84 (RFC-010 §3.4): node.renamed — revalidate the session list so the
      // new alias propagates instantly (TopoGraph + node grid re-render, the
      // avatar hue recomputes as a pure fn of alias) instead of waiting for
      // the next 5s poll. The renamed node's history keeps the old alias
      // server-side, so the task list needs no revalidation here.
      if (event.type === 'node.renamed') {
        mutate('/api/hub/status');
        const d = event.data as { old_alias?: string; new_alias?: string } | undefined;
        if (d?.old_alias && d?.new_alias) {
          setRenameSignal({ from: d.old_alias, to: d.new_alias, ts: Date.now() });
        }
        return;
      }
      if (['new_task', 'new_message', 'new_reply', 'node_status_changed', 'broadcast'].includes(event.type)) {
        mutate('/api/hub/status');
        mutate((key: string) => typeof key === 'string' && key.startsWith('/api/hub/tasks'), undefined, { revalidate: true });
      }
    },
  });

  // R30 HOTFIX: this ref MUST be declared before the early loading return —
  // it originally sat below it, so loading→data transitions changed the
  // hook count and crashed the page (React #310) whenever the hub was slow
  // enough for the skeleton to render first. (Same rules-of-hooks trap as
  // the app-repo v0.1.28 launch crash.)
  const lastOnlineRef = useRef<Map<string, number>>(new Map());
  const pinVersion = usePinVersion(); // R41 — MUST sit above the early return (the R29 #310 trap)
  void pinVersion; // re-sort when pins change (isPinned used in comparator)
  // A cold browser can start fetching before hydration, while the server
  // has no network selection. Use the same skeleton tree in both cases.
  if (isLoading || !mountTopo) return <LoadingSkeleton />;

  // #53: distinguish "we have the SSE map" from "we can't see it". The
  // per-node `isOnline` predicate below is fine for halo/legend rendering
  // (degrades to "everyone offline") but the header count MUST NOT
  // confidently show 0 online when we're actually blind — HealthBanner
  // surfaces the "why", and StatsBar renders '?' for online.
  const presenceState = presenceStatus(health?.sse_sessions, health);
  const sseSessions = health?.sse_sessions || {};
  // #515 / #214 F2: presence = SSE-reachable ("can I talk to it right now").
  // Definition lives in app/lib/presence.ts so stats card / sidebar /
  // topology halos always agree. See presence.ts for why hub `status` is
  // an unreliable signal on its own (#520).
  const isOnline = (s: { alias: string; network_id?: string }) => presenceIsOnline(s, sseSessions);
  // R29 (通信龙批准): 'working' demoted from sort key to visual badge —
  // it flipped constantly on the live fleet and reshuffled ~100 cards per
  // 12s window (measured [100,101,100] ×3). WeChat doesn't reorder your
  // list because the counterpart is busy; the badge + header chip still
  // show who's working. Sort: online → your conversation recency → hub
  // order.
  // R29b: SSE connections flap on the live fleet (reconnect churn), and the
  // raw online bit still moved ~60 cards per bad window. The SORT key gets
  // 60s hysteresis — a card holds its online position through a brief
  // reconnect — while badges/chips keep showing the real-time truth.
  // Intentional coarse clock for the 60s sort hysteresis; poll-level
  // freshness is all it needs.
  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();
  for (const s of sessions) if (isOnline(s)) lastOnlineRef.current.set(s.alias, nowMs);
  const sortOnline = (s: { alias: string }) => (nowMs - (lastOnlineRef.current.get(s.alias) || 0)) < 60_000 ? 1 : 0;
  const sortedSessions = [...sessions].sort((a, b) => {
    // R41: WeChat pin — deliberate pins beat presence and recency.
    const p = (isPinned(b.alias) ? 1 : 0) - (isPinned(a.alias) ? 1 : 0);
    if (p !== 0) return p;
    const d = sortOnline(b) - sortOnline(a);
    if (d !== 0) return d;
    return lastActivityAt(b.alias) - lastActivityAt(a.alias);
  });

  const presenceKnown = presenceState === 'ready';
  const graphVisible = presenceKnown && wide && showTopo;
  const filters = [
    { key: 'all', label: t('全部', 'All') },
    { key: 'working', label: t('运行中', 'Working') },
    { key: 'idle', label: t('空闲', 'Idle') },
    { key: 'offline', label: t('离线', 'Offline') },
  ] as const;
  const statusFor = (s: Session) => !isOnline(s) ? 'offline' : s.status === 'working' ? 'working' : 'idle';
  const currentFilter = presenceKnown ? agentFilter : 'all';
  const filtered = currentFilter === 'all' ? sortedSessions : sortedSessions.filter(s => statusFor(s) === currentFilter);

  return (
    <div>
      {sessError && (
        <div className="bg-[var(--danger)]/10 text-[var(--danger)] px-4 py-3 rounded-xl mb-4 text-sm flex items-center justify-between gap-3" role="alert">
          <span className="min-w-0 truncate">{String(sessError)}</span>
          <Link href="/settings" className="shrink-0 text-xs font-medium underline-offset-2 hover:underline">
            {t('检查连接', 'Check connection')} →
          </Link>
        </div>
      )}
      {sessions.length === 0 ? (
        !sessError && presenceKnown && <EmptyState
          hint={sessHint} taskHistoryCount={Object.values(taskStats).reduce((a, b) => a + b, 0)}
        />
      ) : (
        <div className={styles.board} data-split={graphVisible}>
          {graphVisible && <div className={styles.network}>
            <MemoTopoGraph sessions={sessions} sseSessions={sseSessions} renameSignal={renameSignal} />
          </div>}
          <section className={styles.team} aria-labelledby="team-heading">
            <header className={styles.teamHeader}>
              <h2 id="team-heading">{t('团队成员', 'Team members')}</h2>
              {wide && presenceKnown && <button type="button" aria-expanded={graphVisible} onClick={() => setShowTopo(!showTopo)}>
                <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="3" /><path d="M13 4v16" />
                  <path d={graphVisible ? 'm9 9-3 3 3 3' : 'm7 9 3 3-3 3'} />
                </svg>
                {graphVisible ? t('隐藏拓扑', 'Hide map') : t('显示拓扑', 'Show map')}
              </button>}
            </header>
            <div className={styles.filters} role="group" aria-label={t('筛选成员', 'Filter members')}>
              {filters.map(({key, label}) => (
                <button key={key} type="button" aria-pressed={currentFilter === key}
                  disabled={key !== 'all' && (!presenceKnown || !sortedSessions.some(s => statusFor(s) === key))}
                  onClick={() => {
                    setAgentFilter(key);
                    setPages(1);
                    listRef.current?.scrollTo(0, 0);
                  }}>
                  {label}
                </button>
              ))}
            </div>
            <div className={styles.list} ref={listRef} data-testid="home-members">
              <div className={styles.people}>
                {filtered.slice(0, visibleCount).map(s => (
                  <AgentCard key={s.alias} session={s} hasSse={isOnline(s)} presenceKnown={presenceKnown}
                    sseCount={presenceSseCountFor(s, sseSessions) ?? 0} onChat={cmd.openTab} unreadCount={unreadCount(s.alias)} />
                ))}
              </div>
              {filtered.length === 0 && (
                <div className={styles.emptyFilter}>
                  {t('没有符合条件的成员', 'No matching members')} <button onClick={() => setAgentFilter('all')}>{t('全部显示', 'Show all')}</button>
                </div>
              )}
              {filtered.length > visibleCount && (
                <div className={styles.more}>
                  <button type="button" onClick={() => setPages(value => value + 1)}>
                    {t(`显示更多（还有 ${filtered.length - visibleCount} 个）`, `Show more (${filtered.length - visibleCount} left)`)}
                  </button>
                  <span>{t('已显示', 'Showing')} {visibleCount} / {filtered.length}</span>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      {mountTopo && sseSupported && <div className={`${styles.live} mt-4 justify-center`}>
        <i style={{ background: sseConnected ? 'var(--success)' : 'var(--fg-dim)' }} />
        {sseConnected ? t('实时更新', 'Live updates') : t('定时刷新', 'Polling')}
      </div>}

      {/* Command Center (multi-tab chat) */}
      {cmd.tabs.length > 0 && (
        <CommandCenter
          tabs={cmd.tabs}
          activeTab={cmd.activeTab}
          onOpenTab={cmd.openTab}
          onCloseTab={cmd.closeTab}
          onSetActive={cmd.setActiveTab}
          onClose={cmd.closeAll}
        />
      )}
    </div>
  );
}
