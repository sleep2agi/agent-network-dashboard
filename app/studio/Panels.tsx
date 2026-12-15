import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { AliasAvatar } from '../components/AliasAvatar';
import type { Profile } from '../lib/employee-profile';
import { muted, type Card, type Person, type links } from './model';
import { read, replayUrls, type Snapshot } from './source';
import { stamp, type Frame } from './timeline';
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
  return `/api/studio/mes/page${query}&${new URLSearchParams({screen:f.screen,commit:f.commit})}`;
}
function Historical({query,frame,clock,full=false}:{query:string;frame:Frame;clock:number;full?:boolean}) {
  const src = replayUrls(query).page(frame.screen,clock);
  const {data,error} = useSWR(src,async path=>{
    const response=await fetch(path,{redirect:'error'});
    const commit=response.headers.get('X-Page-Commit'), ts=response.headers.get('X-Page-Ts');
    if (!response.ok || !commit || !ts || !(stamp(ts)<=clock)) throw Error('无对应版本');
    // Keep the proxy CSP and an opaque sandbox origin when rendering the resolved HTML.
    const html=await response.text();
    return {commit,ts,html:`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">${html}`};
  },{revalidateOnFocus:false,shouldRetryOnError:false});
  return <>{data && <iframe title={full?'MES 实景':`预览 ${frame.screen}`} referrerPolicy="no-referrer" tabIndex={full?0:-1} sandbox="allow-scripts" srcDoc={data.html} />}
    <span>{frame.screen}<br/>{error?'历史页不可用':data ? `${data.commit} · ${data.ts}`:'加载中…'}</span></>;
}
export function Screens({frames,query,show,error,clock}:{frames:Frame[]; query:string; show:(f:Frame)=>void; error:boolean;clock:number|null}) {
  return <><h2>MES 实景双屏 <small>{error?'目录更新失败':'点击展开 ↗'}</small></h2>
    <div className={s.thumbs}>{frames.map(f=><button key={f.screen} onClick={()=>show(f)}>
      {clock!==null ? <Historical query={query} frame={f} clock={clock}/> : <><iframe tabIndex={-1} sandbox="allow-scripts" title={`预览 ${f.screen}`} src={url(query,f)} />
      <span>{f.screen} · {f.commit.slice(0,7)}</span></>}</button>)}{!frames.length && (clock!==null?'该时点尚无页面':'暂无可用版本')}</div></>;
}

export function Viewer({query,initial,frames,close,clock,controls}:{query:string;initial:Frame;frames:Frame[];close:()=>void;clock:number|null;controls:React.ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [frame,set]=useState(initial);
  const [follow,sync]=useState(clock!==null);
  const revisions=frames.filter(r=>r.screen===frame.screen);
  useEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} className={s.viewer} aria-label="MES 实景版本" onCancel={close}>
    <div><strong>基于真实开发过程的演示系统</strong>
      <select aria-label="切换屏幕" value={frame.screen} onChange={e=>{sync(clock!==null);set(frames.find(f=>f.screen===e.target.value)!);}}>
      {[...new Set(frames.map(r=>r.screen))].map(name=><option key={name}>{name}</option>)}</select>
      <select aria-label="历史版本" value={follow?'':frame.commit} onChange={e=>{sync(!e.target.value);if(e.target.value)set(revisions.find(r=>r.commit===e.target.value)!);}}>
        {clock!==null && <option value="">跟随回放时钟</option>}
        {revisions.map(r=><option key={r.commit} value={r.commit}>{new Date(r.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})} · {r.commit.slice(0,8)}</option>)}
      </select><button onClick={close}>关闭</button>{follow && <section className={s.replay}>{controls}</section>}</div>
    {follow && clock!==null ? <section className={s.history}>{revisions.some(r=>r.at<=clock) ? <Historical full query={query} frame={frame} clock={clock}/> : '该时点尚无页面'}</section> :
      revisions.some(r=>r.commit===frame.commit) ? <iframe title="MES 实景" sandbox="allow-scripts" src={url(query,frame)} /> : <p>当前版本已不可用</p>}
  </dialog>;
}
