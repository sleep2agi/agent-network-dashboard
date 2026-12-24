'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useIsZh } from '../lib/ui-lang';
import { usageLabels, type Usage } from './chat-usage';

export function ChatUsage({ path, alias, session = false }: { path: string; alias?: string; session?: boolean }) {
  const zh = useIsZh();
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

  const labels = usage && usageLabels(usage, zh);
  if (!labels || !usage) return <div ref={marker} aria-hidden />;
  const title = session ? (zh ? '最近会话累计' : 'Latest session') : usage.turn_count > 1
    ? (zh ? `任务共 ${usage.turn_count} 轮` : `${usage.turn_count} turns`) : (zh ? '本轮' : 'Turn');
  return <details data-chat-usage={session ? 'session' : 'task'} className={`text-[11px] leading-relaxed tabular-nums text-[var(--fg-muted)] [overflow-wrap:anywhere] ${session ? 'mb-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2' : 'mt-1'}`}>
    <summary className="cursor-pointer hover:text-[var(--fg)]">{alias && `${alias} · `}{title} · {labels.summary}</summary>
    <p className="flex flex-wrap gap-x-2">{labels.counts.map(count => <span key={count}>{count}</span>)}</p>
    {labels.fees.slice(1).map(fee => <p key={fee}>{fee}</p>)}
    <Link href="/token-usage" prefetch={false} className="inline-block py-1 underline">{zh ? '查看用量汇总' : 'View token usage'}</Link>
  </details>;
}
