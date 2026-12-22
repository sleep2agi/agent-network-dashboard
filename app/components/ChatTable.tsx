'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../lib/ui-lang';
import { tableCsv } from '../lib/chat-table';
import styles from './ChatTable.module.css';

type Props = { children: ReactNode; markdown: string; size: { rows: number; cols: number } };

async function copyText(value: string, host: HTMLElement) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(value);
  // HTTP deployments may not expose the Clipboard API. A modal makes
  // document.body inert, so keep the selection inside the current viewer.
  const input = document.createElement('textarea');
  const focus = document.activeElement;
  input.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
  input.value = value;
  host.append(input);
  try {
    input.select();
    if (!document.execCommand('copy')) throw new Error('Copy failed');
  } finally {
    input.remove();
    if (focus instanceof HTMLElement) focus.focus({ preventScroll: true });
  }
}

function TableView({ children, markdown, size, full, toggle }: Props & { full?: boolean; toggle: () => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLTableElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [edges, setEdges] = useState({ left: false, right: false });
  const [feedback, setFeedback] = useState('');
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);

  useLayoutEffect(() => {
    const area = scroller.current!;
    const table = grid.current!;
    function measure() {
      const left = area.scrollLeft > 1;
      const right = area.scrollWidth - area.clientWidth - area.scrollLeft > 1;
      setEdges(prev => prev.left === left && prev.right === right ? prev : { left, right });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(table);
    area.addEventListener('scroll', measure);
    measure();
    return () => {
      observer.disconnect();
      area.removeEventListener('scroll', measure);
    };
  }, []);

  async function copy(format: 'Markdown' | 'CSV') {
    const table = grid.current!;
    try {
      // DOM rows include folded rows. Their text reflects the rendered GFM
      // (formatting and escaped pipes) without copying controls or quotes.
      const value = format === 'Markdown' ? markdown : tableCsv(Array.from(table.rows,
        row => Array.from(row.cells, cell => cell.textContent ?? '')));
      await copyText(value, scroller.current!);
      setFeedback(t('已复制 ', 'Copied ') + format);
    } catch {
      setFeedback(t('复制失败', 'Copy failed'));
    }
    clearTimeout(reset.current);
    reset.current = setTimeout(() => setFeedback(''), 1800);
  }
  function pan(direction: number) {
    const el = scroller.current!;
    el.scrollBy({ left: direction * Math.max(1, el.clientWidth * .8), behavior: 'instant' });
  }

  const label = full ? t('关闭全屏', 'Close full screen') : t('全屏查看表格', 'View table full screen');
  const overflow = edges.left || edges.right;
  return (
    <div className={styles.viewer} data-full={full || undefined}>
      <div className={styles.bar}>
        <span role="status" className={styles.count}>
          {feedback || t(`${size.rows} 行 · ${size.cols} 列`, `${size.rows} rows · ${size.cols} cols`)}
        </span>
        {overflow && <>
          <button type="button" disabled={!edges.left} aria-label={t('向左滚动表格', 'Scroll table left')} onClick={() => pan(-1)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>
          </button>
          <button type="button" disabled={!edges.right} aria-label={t('向右滚动表格', 'Scroll table right')} onClick={() => pan(1)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>
          </button>
        </>}
        {markdown && <button type="button" onClick={() => copy('Markdown')} aria-label={t('复制 Markdown', 'Copy Markdown')} title={t('复制 Markdown', 'Copy Markdown')}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="2"/><path d="M10 3V2H2v8h1"/></svg>
          <span className={styles.wide}>Markdown</span><span className={styles.narrow}>MD</span>
        </button>}
        <button type="button" onClick={() => copy('CSV')} aria-label={t('复制 CSV', 'Copy CSV')} title={t('复制 CSV', 'Copy CSV')}>CSV</button>
        <button type="button" onClick={toggle} aria-label={label} title={label} className={styles.zoom}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d={full ? 'M3 3l10 10M13 3 3 13' : 'M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4'}/></svg>
          <span className={styles.wide}>{full ? t('关闭', 'Close') : t('全屏', 'Full screen')}</span>
        </button>
      </div>
      <div className={styles.frame} data-left={edges.left || undefined} data-right={edges.right || undefined}>
        <div ref={scroller} className={styles.scroll} tabIndex={overflow || full ? 0 : undefined}
          role="region" aria-label={t('表格内容', 'Table contents')}>
          <table ref={grid} data-preview={(!full && !expanded && size.rows > 5) || undefined}>{children}</table>
        </div>
      </div>
      {!full && size.rows > 5 && (
        <button type="button" className={styles.fold} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? t('收起表格', 'Collapse table') : t(`展开全部 ${size.rows} 行`, `Show all ${size.rows} rows`)}
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d={expanded ? 'm3 10 5-5 5 5' : 'm3 6 5 5 5-5'}/></svg>
        </button>
      )}
    </div>
  );
}

function TableDialog({ close, ...props }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return createPortal(
    <dialog className={styles.dialog} ref={dialog} aria-label={t('表格预览', 'Table preview')}
      onCancel={close} onKeyDown={e => e.stopPropagation()} onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <TableView {...props} full toggle={close} />
    </dialog>, document.body,
  );
}

export function ChatTable(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <TableView {...props} toggle={() => setOpen(true)} />
    {open && <TableDialog {...props} close={() => setOpen(false)} />}
  </>;
}
