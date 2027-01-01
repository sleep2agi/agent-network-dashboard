'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useCurrentUserId } from '../lib/current-user';
import { useNetworkId } from '../lib/network-context';
import { useT } from '../lib/ui-lang';
import { validId } from '../lib/task-progress';

const CommandDialog = dynamic(() => import('./CommandDialog'), { ssr: false });

export function CommandEntry() {
  const { networkId, ready } = useNetworkId();
  const user = useCurrentUserId();
  const t = useT();
  if (!ready || !validId(networkId) || networkId === 'all') return null;
  return <Entry key={JSON.stringify([networkId, user])} network={networkId} label={t('下达指令', 'Command')} />;
}

function Entry({ network, label }: { network: string; label: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" data-testid="command-open" aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(true)}
      className="shrink-0 inline-flex items-center justify-center gap-1.5 text-xs font-medium min-h-9 px-2.5 rounded-xl text-[var(--accent-text)] bg-[var(--tonal-bg)] hover:bg-[var(--rail-active)] transition-colors">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10.5 18 4v15L3 14zM7 16l1.5 5h3L10 17M21 10v3" />
      </svg>
      {label}
    </button>
    {open && <CommandDialog network={network} close={() => setOpen(false)} />}
  </>;
}
