'use client';

import { useT } from '../lib/ui-lang';
import type { Plan } from '../lib/next-message';

export default function NextMessage({ plan, setPrimary, busy }: {
  plan: Plan; setPrimary: (on: boolean) => void; busy: boolean;
}) {
  const t = useT();
  const primary = plan.mode !== 'auto';
  const locked = plan.mode === 'pinned' || plan.mode === 'command';
  const hint = locked ? plan.mode === 'command' ? t('已指定主会话', 'Primary requested') : t('此附件需由主会话处理', 'Primary required for this upload')
    : primary ? (busy ? t('主会话忙，可能需要等待', 'Primary busy, may queue') : t('延续当前对话', 'Continue this conversation'))
    : plan.hint ? t('附件可由副会话处理', 'Workers can handle this file') : t('按空闲情况分配', 'Use available sessions');
  return <div className="flex items-center justify-between gap-x-2 flex-wrap py-1 px-1 text-xs text-[var(--fg-muted)]"
    data-testid="next-message" role="group" aria-label={t('下一条消息', 'Next message')}>
    <div className="flex items-center gap-1">
      <span className="mr-1">{t('下一条', 'Next')}</span>
      {locked ? <span className="inline-flex items-center min-h-11 text-[var(--fg)]">{t('主会话', 'Primary')}</span> :
        [false, true].map(on => <button key={String(on)} type="button" aria-pressed={on === primary}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-[var(--hover-tint)]"
          onClick={() => setPrimary(on)}>
          <span className={on === primary ? 'px-2 py-1 rounded-lg bg-[var(--rail-active)] text-[var(--accent-text)] font-semibold' : 'px-2 py-1'}>
            {on ? t('主会话', 'Primary') : t('自动', 'Auto')}
          </span>
        </button>)}
    </div>
    <span role="status">{hint}</span>
  </div>;
}
