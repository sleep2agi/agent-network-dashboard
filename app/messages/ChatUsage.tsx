'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useIsZh } from '../lib/ui-lang';
import { replyAmounts, usageLabels, type Usage } from './chat-usage';

// One read supplies both the header and latest bubble. This state belongs to
// this mounted network view only. Old replies keep lazy per-row reads.
export function useLatestReplyAmounts(path?: string) {
  const [result, setResult] = useState<{ path: string; amounts: ReturnType<typeof replyAmounts> }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const { signal } = controller;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = async (attempt: number): Promise<void> => {
      try {
        const response = await fetch(path, { signal, cache: 'no-store', priority: 'low' });
        if (!response.ok || signal.aborted) return;
        const data = await response.json();
        if (signal.aborted || !data?.ok || data.supported === false) return;
        // The ledger write may land just after send_reply. Don't poll history.
        if (data.has_turn_usage === false && attempt < 2) {
          retry = setTimeout(() => void load(attempt + 1), attempt ? 3500 : 1200);
        }
        setResult({ path, amounts: replyAmounts(data) });
      } catch { /* The message remains usable when metering is unavailable. */ }
    };
    void load(0);
    return () => { controller.abort(); clearTimeout(retry); };
  }, [path]);
  return path && result?.path === path ? result.amounts : {};
}

export function ChatUsage({ path, alias, session = false }: { path: string; alias?: string; session?: boolean }) {
  const marker = useRef<HTMLDivElement>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const observer = new IntersectionObserver(entries => {
      if (signal.aborted || !entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void fetch(path, { signal, cache: 'no-store', priority: 'low' })
        .then(res => res.ok ? res.json() : null)
        .then(data => { if (!signal.aborted && data?.ok && data.has_turn_usage) setUsage(data); })
        .catch(() => { /* Optional usage never blocks or replaces the reply. */ });
    }, { rootMargin: '120px' });
    if (marker.current) observer.observe(marker.current);
    return () => { observer.disconnect(); controller.abort(); };
  }, [path]);

  return usage ? <UsageDetails usage={usage} session={session} alias={alias} /> : <div ref={marker} aria-hidden />;
}

export function UsageDetails({ usage, alias, session = false }: { usage?: Usage; alias?: string; session?: boolean }) {
  const zh = useIsZh();
  const labels = usage && usageLabels(usage, zh);
  if (!labels || !usage) return null;
  const title = session ? (zh ? '最近会话累计' : 'Latest session') : usage.turn_count > 1
    ? (zh ? `任务共 ${usage.turn_count} 轮` : `${usage.turn_count} turns`) : (zh ? '本轮' : 'Turn');
  return <details data-chat-usage={session ? 'session' : 'task'} className={`text-[11px] leading-relaxed tabular-nums text-[var(--fg-muted)] [overflow-wrap:anywhere] ${session ? 'mb-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2' : 'mt-1'}`}>
    <summary className="cursor-pointer hover:text-[var(--fg)]">
      <span className="font-medium text-[var(--fg)]">{alias && `${alias} · `}{title}</span>
      {' · '}<span className="inline-block max-w-full">{labels.tokens}</span>
      {' · '}<span className="inline-block max-w-full font-medium text-[var(--fg)]">{labels.fees[0]}</span>{labels.partial}
      {labels.fees.length > 1 && <span>{zh ? ` · 另 ${labels.fees.length - 1} 项` : ` · ${labels.fees.length - 1} more`}</span>}
      {labels.hitRate && <> · <span className="inline-block">{labels.hitRate}</span></>}
    </summary>
    <p className="flex flex-wrap gap-x-2">{labels.counts.map(count => <span key={count}>{count}</span>)}</p>
    {labels.fees.slice(1).map(fee => <p key={fee}>{fee}</p>)}
    <Link href="/token-usage" prefetch={false} className="inline-block py-1 underline">{zh ? '查看用量汇总' : 'View token usage'}</Link>
  </details>;
}
