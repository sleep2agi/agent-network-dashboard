import { useEffect, useState } from 'react';
import type { StarNode } from './star-map';
import { verdict, type Exchange } from './star-data';
import s from './stars.module.css';

type Check={forward:string;reverse:string};
const label=(status:unknown)=>({allowed:'允许',restricted:'受限',unverified:'未校验'})[verdict(status)];

export function StarDetails({a,b,nodes,records,reverse,swap,pick,clear}:{
  a:StarNode; b?:StarNode; nodes:readonly StarNode[]; records:Exchange[]; reverse:boolean;
  swap:()=>void; pick:(id:string)=>void; clear:()=>void;
}) {
  const [check,setCheck]=useState<Check>();
  const from=a.id,to=b?.id,network_id=a.networkId;
  useEffect(()=>{
    if (!to) return;
    const controller=new AbortController();
    const params=new URLSearchParams({from,to,network_id});
    async function verify() {
      let message='未校验（暂不可用）';
      try {
        const response=await fetch(`/api/studio/permission-check?${params}`,{cache:'no-store',signal:controller.signal});
        if (response.status===401 || response.status===403) {clear();return;}
        if (response.status===404) message='未校验（需新版 Hub）';
        if (response.ok) {
          const data=await response.json();
          setCheck({forward:label(data.forward?.status),reverse:label(data.reverse?.status)});
          return;
        }
      } catch { if (controller.signal.aborted) return; }
      setCheck({forward:message,reverse:message});
    }
    void verify();
    const timer=window.setInterval(verify,30000);
    return ()=>{controller.abort();window.clearInterval(timer);};
  },[from,to,network_id,clear]);
  const names=new Map(nodes.map(n=>[n.id,n.alias]));
  const files=[...new Set(records.flatMap(r=>r.files))];
  const [first,last]=reverse && b ? [b,a] : [a,b];
  return <div className={s.details} role="region" aria-label="节点往来">
    <button className={s.close} onClick={()=>pick(b?.id || a.id)}>{b?'清空对照':'清空单点'} ×</button>
    <h2>节点往来 · 近 15 分钟</h2>
    <h3>{first.alias}{last && ` → ${last.alias}`}</h3>
    <p>{first.path}{last?.path && ` → ${last.path}`}</p>
    {b && <><button onClick={swap}>交换方向 ⇄</button>
      <h3>当前派单权限</h3><strong>{check?.[reverse?'reverse':'forward'] ?? '校验中…'}</strong>
      <p>仅核验当前方向的新任务，不代表已送达。</p></>}
    <h3>观察到的历史往来</h3>
    {!records.length && <p>窗口内未见记录</p>}
    {records.map(r=>{
      const text=`${new Date(r.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} · ${names.get(r.from)} → ${names.get(r.to)}`;
      return b ? <p key={r.id}>{text}</p> : <button key={r.id} onClick={()=>pick(r.from===a.id?r.to:r.from)}>{text}</button>;
    })}
    {b && <><h3>关联文件 · 方向待确认</h3>{files.length?files.map(file=><p key={file}>{file}</p>):<p>暂无可见文件</p>}</>}
  </div>;
}
