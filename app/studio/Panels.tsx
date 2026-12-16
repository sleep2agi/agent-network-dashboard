import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { AliasAvatar } from '../components/AliasAvatar';
import type { Profile } from '../lib/employee-profile';
import { muted, type Card, type Person, type links } from './model';
import { read, type Snapshot } from './source';
import type { Frame } from './timeline';
import s from './studio.module.css';

export function Inspector({person, query, rows, mes, names, paths, close}: {
  person: Person; query:string; rows: Card[]; mes: Snapshot | null; names: Map<string,string>;
  paths: ReturnType<typeof links>; close: () => void;
}) {
  const profile = useSWR<{profile:Profile}>(person.state==='组织枢纽' ? null :
    `/api/hub/nodes/${encodeURIComponent(person.id)}/profile-card${query}`,read,{shouldRetryOnError:false});
  const info = profile.data?.profile;
  const mine = rows.filter(c => c.agent_owner?.id === person.id);
  const rel = paths.filter(p => p.a===person.id || p.b===person.id);
  const commits = mes?.dev_ledger?.top_authors?.find(a=>a.who===person.alias)?.commits;
  const arc = 2*Math.PI*44*.75;
  return <>
    <button onClick={close}>← 返回全局 HUD</button>
    <div className={s.portrait} data-muted={muted(person)}>
      <svg viewBox="0 0 100 100" fill="none" strokeWidth={5} strokeLinecap="round">
        <g transform="rotate(135 50 50)"><circle cx={50} cy={50} r={44} stroke="#263650" strokeDasharray={`${arc} ${arc}`} />
          {!!person.pct && <circle cx={50} cy={50} r={44} stroke="#3bdbb6" strokeDasharray={`${arc*person.pct/100} ${2*arc}`} />}</g>
      </svg>
      <AliasAvatar alias={person.alias} size={68}/><b>{person.pct===null?'—':`${person.pct}%`}</b>
    </div>
    <h2>{person.alias} · {person.state}</h2>
    <p>{info?.title || person.label || '角色未提供'} · 工号 {info?.employee_id || '—'}</p>
    {person.state !== '组织枢纽' && <a className={s.chat} href={`/nodes/${encodeURIComponent(person.alias)}`}>发消息 / 派任务 ↗</a>}
    <h2>当前承接事项</h2>
    {mine.some(c=>c.column==='doing') ? mine.filter(c=>c.column==='doing').map(c=><p key={c.id}>#{c.seq} {c.name}</p>) : <p>暂无在制事项</p>}
    <h2>交付记录 {commits!==undefined && `· ${commits} 次提交`}</h2>
    {mine.some(c=>c.column==='done') ? mine.filter(c=>c.column==='done').map(c=><p key={c.id}>✓ #{c.seq} {c.name}</p>) : <p>暂无已验收事项</p>}
    <h2>上下游协作链</h2>
    {rel.length ? rel.map(l=><p key={l.event.id}>{names.get(l.a)} → {names.get(l.b)} · {l.action} × {l.weight}</p>) : <p>暂无匹配的协作事件</p>}
  </>;
}

function url(query:string, f:Frame) {
  return `/api/studio/mes/page-at${query}&${new URLSearchParams({screen:f.screen,ts:f.display})}`;
}
function ScreenContent({query,frame,full=false}:{query:string;frame:Frame;full?:boolean}) {
  const {data,error} = useSWR([query,frame.screen,frame.commit],async()=>{
    const response=await fetch(url(query,frame),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
    const commit=response.headers.get('X-Page-Commit');
    if (!response.ok || !commit || !frame.commit.startsWith(commit) || !response.headers.get('content-type')?.startsWith('text/html')) throw Error('页面不可用');
    const html=await response.text();
    return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">${html}`;
  },{revalidateOnFocus:false,errorRetryInterval:10000});
  if(error || !data) return <span>{error?'页面不可用，正在重试':'正在加载…'}</span>;
  return <iframe title={full?'MES 实景':`预览 ${frame.screen}`} referrerPolicy="no-referrer" tabIndex={full?0:-1} sandbox="allow-scripts" srcDoc={data}/>;
}
export function Screens({frames,query,show}:{frames:(Frame & {caption?:string;direction?:string})[]; query:string; show:(screen:string)=>void}) {
  return <div className={s.thumbs}>{frames.map(f=><button key={f.screen} onClick={e=>{e.stopPropagation();show(f.screen);}}>
    <ScreenContent query={query} frame={f}/><span title={f.screen}><b>{f.caption || f.screen} ↗</b>
      <em>{f.direction || `提交 ${f.commit.slice(0,8)}`}</em></span></button>)}</div>;
}

export function Viewer({query,initial,frames,close}:{query:string;initial:string;frames:Frame[];close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [screen,set]=useState(initial);
  const frame=frames.find(f=>f.screen===screen);
  useEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} className={s.viewer} aria-label="MES 实景" onCancel={close}>
    <div><strong>MES 实景</strong>
      <select aria-label="切换屏幕" value={screen} onChange={e=>set(e.target.value)}>
        {!frame && <option disabled>{screen}</option>}
        {frames.map(f=><option key={f.screen}>{f.screen}</option>)}
      </select><button onClick={close}>关闭</button></div>
    {frame ? <ScreenContent query={query} frame={frame} full/> : <p>当前屏幕不可用</p>}
  </dialog>;
}
