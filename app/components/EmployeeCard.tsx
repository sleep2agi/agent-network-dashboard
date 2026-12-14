'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAvatarUrl } from '../lib/avatars';
import styles from './EmployeeCard.module.css';
import { useNetworkId } from '../lib/network-context';
import { scopedUrl } from '../lib/legion-data';

import type { Employee, Profile, ReviewScore } from '../lib/employee-profile';
export type { Employee } from '../lib/employee-profile';

const blue = styles.link;
const grades = { DE: 'DE 正式编', ME: 'ME 机房资产编', TR: 'TR 试用编', SYS: 'SYS' };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.row}>
    <dt>{label}</dt><dd>{children}</dd>
  </div>;
}

function Fold({ label, summary, children }: { label: string; summary: ReactNode; children: ReactNode }) {
  return <Row label={label}><details className="group">
      <summary className={blue}>{summary}
        <span aria-hidden className="ml-1 inline-block transition-transform group-open:rotate-180 motion-reduce:transition-none">▾</span>
      </summary>
      <div className={`${styles.panel} space-y-2`}>{children}</div>
    </details></Row>;
}

function Review({ value: p }: { value: ReviewScore }) {
  return <Fold label="绩效复盘" summary={<><span className="mr-2 inline-block rounded-full bg-[var(--accent)]/10 px-2 text-xs font-medium leading-6 text-[var(--accent-text)]">{p.tier} 级 · {p.score} 分</span>展开明细</>}>
    {p.period && <strong>{p.period}</strong>}
    {p.dimensions?.map(d => <div key={d.name}>
      <div className="flex justify-between gap-2"><span>{d.name} · {d.weight}%</span><b>{d.score}</b></div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full rounded-full bg-[var(--accent)]" style={{width:`${Math.max(0, Math.min(100,d.score))}%`}} /></div>
    </div>)}
    {p.fpy && <p>一次通过率：{p.fpy}</p>}
    {p.audit_summary && <p>独立抽检：{p.audit_summary}</p>}
    {p.weekly_review_patch && <p>周五复盘补丁：{p.weekly_review_patch}</p>}
  </Fold>;
}

function RulesPreview({ employee, networkId }: { employee: Employee; networkId:string }) {
  const [text, setText] = useState('正在读取 AGENTS.md…');
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function call(tool: string, args: Record<string,string>) {
      const response = await fetch('/api/nodes/tool', { method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({tool,args:{...args,network_id:networkId}}), signal:controller.signal });
      const result = await response.json();
      if (!response.ok || !result.ok || !result.payload) throw new Error();
      return result.payload;
    }
    const failed = () => { if (!controller.signal.aborted) setText('暂时无法读取原文，请检查节点在线状态和查看权限。'); };
    async function read() {
      const { request_id } = await call('read_node_rules_file', employee.node_id ? {node_id:employee.node_id} : {alias:employee.alias});
      if (typeof request_id !== 'string' || !request_id) throw new Error();
      async function poll(left: number) {
        if (controller.signal.aborted) return;
        const file = await call('get_rules_file_result', {request_id});
        if (file.status === 'done') {
          if (file.exists === false) return setText('节点未配置 AGENTS.md');
          if (typeof file.content !== 'string' || (file.file_name && file.file_name !== 'AGENTS.md')) throw new Error();
          return setText(file.content || '文件为空');
        }
        if (file.status === 'error' || !left) throw new Error();
        timer = setTimeout(() => poll(left - 1).catch(failed), 750);
      }
      await poll(20);
    }
    read().catch(failed);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [employee.alias, employee.node_id, networkId]);
  return <pre className="whitespace-pre-wrap p-5 text-xs leading-5">{text}</pre>;
}

export function EmployeeCard({ employee, anchor, onClose, onDepartment, onChat }: {
  anchor?: DOMRect;
  employee: Employee; onClose: () => void; onDepartment?: (id:string) => void; onChat?: (alias:string) => void;
}) {
  const { networkId } = useNetworkId();
  const dialog = useRef<HTMLDialogElement>(null);
  const press = useRef<'backdrop' | 'card' | null>(null);
  const [stack, setStack] = useState([employee]);
  const current = stack[stack.length - 1];
  const [raw, setRaw] = useState(false);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const mobile = matchMedia('(max-width: 639px)');
    const place = () => {
      if (mobile.matches) return;
      const {offsetWidth:w, offsetHeight:h} = el;
      const target = anchor ?? new DOMRect(10, 10);
      const x = target.right + w + 20 <= innerWidth ? target.right + 10 : target.left - w - 10;
      el.style.left = `${Math.max(10, Math.min(x, innerWidth - w - 10))}px`;
      el.style.top = `${Math.max(10, Math.min(target.top, innerHeight - h - 10))}px`;
    };
    const show = () => {
      el.close();
      el.style.removeProperty('left');
      el.style.removeProperty('top');
      if (mobile.matches) el.showModal();
      else { el.show(); place(); }
    };
    show();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    mobile.addEventListener('change', show);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      mobile.removeEventListener('change', show);
      window.removeEventListener('resize', place);
      el.close();
    };
  }, [anchor]);
  useEffect(() => {
    const el = dialog.current!;
    const outside = (e: Event) => {
      if (!el.matches(':modal') && e.target instanceof Node && !el.contains(e.target)) onClose();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || el.matches(':modal')) return;
      e.preventDefault();
      e.stopPropagation();
      if (raw) setRaw(false); else onClose();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [raw,onClose]);
  const back = () => raw ? setRaw(false) : setStack(s => s.slice(0,-1));
  return createPortal(<dialog role="dialog" ref={dialog} aria-label="数字员工名片" onCancel={e => {e.preventDefault(); raw ? back() : onClose();}}
    // 画布在 pointerup 打开名片，随后合成的触屏 click 可能落到新遮罩或卡内按钮。
    onPointerDownCapture={e => { if (e.isPrimary) press.current = e.target === e.currentTarget ? 'backdrop' : 'card'; }}
    onPointerCancelCapture={() => { press.current = null; }}
    onClickCapture={e => {
      const start = press.current;
      press.current = null;
      if (e.detail > 0 && !start) {
        e.preventDefault();
        e.stopPropagation();
      } else if (start === 'backdrop' && e.target === e.currentTarget) onClose();
    }}
    data-theme="light"
    className={styles.card}>
    <CardBody key={`${networkId}:${current.node_id || current.alias}`} seed={current} networkId={networkId} raw={raw}
      back={raw || stack.length > 1 ? back : undefined} close={onClose} showRaw={() => setRaw(true)}
      onChat={onChat} onDepartment={onDepartment} open={next => setStack(s => [...s,next])} />
  </dialog>, document.body);
}

function Portrait({info}: {info:Profile}) {
  const directory = useAvatarUrl(info.alias);
  const [failed, setFailed] = useState<string[]>([]);
  const src = [info.avatar_url, directory].find(url => url && !failed.includes(url));
  return <div className={styles.avatar}>
    {src ? <img src={src} alt="" width={42} height={42} onError={()=>setFailed(old=>[...old,src])}/> :
      <svg aria-hidden width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0Z"/></svg>}
    {typeof info.online==='boolean' && <i data-online={info.online}/>}
  </div>;
}

function CardBody({seed, networkId, raw, back, close, showRaw, open, onDepartment, onChat}: {
  seed: Employee; networkId:string; raw:boolean; back?:()=>void; close:()=>void; showRaw:()=>void;
  open:(e:Employee)=>void; onDepartment?:(id:string)=>void; onChat?:(alias:string)=>void;
}) {
  const [info, setInfo] = useState<Profile>(seed);
  const [toast,setToast] = useState('');
  const ref = seed.node_id || seed.alias;
  useEffect(() => {
    if (!networkId) return;
    const controller = new AbortController();
    const url = scopedUrl(`/api/hub/nodes/${encodeURIComponent(ref)}/profile-card`, networkId);
    fetch(url, {cache:'no-store',signal:controller.signal}).then(async r => {
      if (!r.ok) return;
      const data = await r.json();
      if (controller.signal.aborted || !data.ok || !data.profile?.alias) return;
      setInfo(old => ({ ...old, ...data.profile }));
    }).catch(() => { /* Old Hubs still have the directory entry. */ });
    return () => controller.abort();
  }, [networkId,ref]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''),2000);
    return () => clearTimeout(timer);
  }, [toast]);
  const chat = `/nodes/${encodeURIComponent(info.alias)}`;
  async function copy(id?:string) {
    try { await navigator.clipboard.writeText(id || new URL(chat,location.origin).href); setToast(id ? '工号已复制' : '链接已复制'); }
    catch { setToast('复制失败，请检查剪贴板权限'); }
  }
  const category = info.category_label || (info.category && grades[info.category]);
  const supervisor = info.supervisor;
  const deptId = info.department_id;
  const duties = [['核心使命',info.mission ? [info.mission] : []],['负责事项',info.responsibilities],['明确不做',info.boundaries],['上下游协作',info.collaboration],['一票否决红线',info.red_lines]] as const;
  return <article className="flex max-h-[min(88dvh,740px)] flex-col">
    <header className={styles.head}>
      {back && <button aria-label="返回名片" className="size-8 shrink-0" onClick={back}>←</button>}
      <Portrait info={info}/>
      <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2">
        <h2>{raw ? 'AGENTS.md' : info.alias}</h2>
        {!raw && typeof info.online==='boolean' && <span className={styles.status} data-online={info.online}>● {info.online?'在线':'离线'}</span>}
      </div><p>{raw ? info.alias : [category,info.grade].filter(Boolean).join(' · ') || info.title}</p></div>
      <button aria-label="分享名片" className="grid size-8 shrink-0 place-items-center" onClick={()=>copy()}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/></svg>
      </button>
      <button aria-label="关闭名片" className="sm:sr-only sm:focus:not-sr-only" onClick={close}>×</button>
    </header>
    <div key={String(raw)} className="min-h-0 overflow-y-auto overscroll-contain">
      {raw && info.raw_rules_available ? <RulesPreview employee={info} networkId={networkId}/> : <dl>
        {info.department_path && <Row label="部门">{deptId ? <button className={blue} onClick={()=>{
          close(); if (onDepartment) onDepartment(deptId); else location.assign(`/legion/org?department=${encodeURIComponent(deptId)}`);
        }}>{info.department_path}</button> : info.department_path}</Row>}
        {info.employee_id && <Row label="工号"><button className={styles.copy} title="复制工号" onClick={()=>copy(info.employee_id)}>{info.employee_id}
          <svg aria-hidden width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M4 13H3V3H13V4"/></svg>
        </button></Row>}
        {(category || info.grade || info.autonomy) && <Row label="编制职级"><div className={styles.badges}>
          {category && <span data-category={info.category}>{category}</span>}
          {(info.grade || info.autonomy) && <span>{[info.grade,info.autonomy].filter(Boolean).join(' ｜ ')}</span>}
        </div></Row>}
        {info.category==='ME' && info.asset_id && <Row label="绑定资产">{info.asset_id}</Row>}
        {(supervisor || info.human_owner) && <Row label="直属上级">{supervisor && <button className={blue} onClick={()=>open(supervisor)}>{supervisor.alias}</button>}{info.human_owner && `（${info.human_owner}）`}</Row>}
        {!!info.okr?.length && <Fold label="OKR" summary={`查看详情（${info.okr.length} 项 KR）`}>{info.okr.map((kr,i)=><p key={i}>{kr}</p>)}</Fold>}
        {duties.some(([,items])=>items?.length) && <Fold label="岗位职责" summary="查看详情（职责 / 边界 / 红线）">{duties.map(([label,items])=>items?.length ? <div key={label} className={items===info.red_lines?styles.redline:''}><b>{label}</b>{items.map((item,i)=><p key={i}>{item}</p>)}</div>:null)}</Fold>}
        {info.performance ? <Review value={info.performance}/> : <Fold label="绩效复盘" summary={<span className={styles.pending}>首期考评待生成</span>}>每周五 17:00 由考评官自动写入</Fold>}
        <Row label="个人链接"><div className="flex flex-wrap items-center gap-x-2"><button className={blue} onClick={()=>copy()}>复制链接</button>{info.raw_rules_available && <><span aria-hidden className={styles.separator}>|</span><button className={blue} onClick={showRaw}>查看原始 AGENTS.md</button></>}</div></Row>
      </dl>}
    </div>
    {toast && <div role="status" className="absolute inset-x-4 bottom-16 mx-auto w-fit rounded-lg bg-[var(--fg)] px-3 py-2 text-[var(--bg-secondary)]">{toast}</div>}
    {!raw && <footer className={styles.actions}>
      <a href={chat} onClick={e=>{if(onChat){e.preventDefault(); close(); onChat(info.alias);}}}>发消息 / 派任务</a>
      {info.raw_rules_available && <button onClick={showRaw}>AGENTS.md</button>}
    </footer>}
  </article>;
}
