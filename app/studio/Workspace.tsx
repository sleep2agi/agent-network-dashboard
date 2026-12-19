import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { Canvas } from './Canvas';
import { StarCanvas, type Overview } from './StarCanvas';
import { recent } from './star-data';
import { Inspector, Screens, Viewer } from './Panels';
import { endpoints, links, muted, progress, type Card, type Person, type Task } from './model';
import { read, type Activity, type Snapshot } from './source';
import { latestFrames, mesDisplay, previewFrame, pulse, stamp, when, type MesNow, type Screen } from './timeline';
import s from './studio.module.css';

const filters = ['全部','P0 核心','进行中','已验收'];
const core = (c: Card) => ['high','P0'].includes(c.priority);
const stages: Record<string,string> = { pool:'待启动', doing:'进行中', done:'已验收' };
const time = (at:number) => Number.isFinite(at) ? new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'}) : '—';

export function Workspace({ query, hub, people, mes, rows, warning, connection, search, stage,overview,expanded }: {
  overview?:Overview; expanded?:boolean;
  search:string; stage:string;
  connection:string; query:string; hub:Person; people:Person[]; mes:Snapshot|null; rows:Card[]; warning:string;
}) {
  const [filter,setFilter] = useState(0);
  const [selection,setSelection] = useState({card:'',person:''});
  const [open,show] = useState('');
  const [now,tick] = useState(()=>Date.now());
  const panoramic=!!overview;
  useEffect(()=>{
    const id = window.setInterval(()=>tick(Date.now()),panoramic ? 5000 : 30000);
    return ()=>clearInterval(id);
  },[panoramic]);
  const events = useSWR<{events:Activity[]; unavailable?:boolean}>(mes || overview ? null : `/api/hub/task-events${query}&limit=100`,read,{refreshInterval:5000});
  const tasks = useSWR<{tasks:Task[]}>(mes ? null : `/api/hub/tasks${query}&limit=100`,read,{refreshInterval:10000});
  const pages = useSWR<{screens:Screen[]}>(mes ? `/api/studio/mes/pages${query}` : null,read,{refreshInterval:15000});
  const current = useSWR<MesNow>(mes ? `/api/studio/mes/now${query}` : null,read,{refreshInterval:5000});
  const display = current.error ? '' : mesDisplay(current.data);
  const serviceTime = mes ? stamp(display) : now;
  const frames = latestFrames(pages.error ? [] : pages.data?.screens ?? [],display);
  const nodes = [hub,...people];
  const names = new Map(nodes.map(p=>[p.id,p.alias]));
  const taskList = tasks.data?.tasks ?? [];
  if (overview && !mes) return <StarCanvas {...overview} cards={overview.cards ?? rows} rawTasks={tasks.error?[]:taskList}
    records={tasks.error?[]:recent(overview.nodes,taskList,now)}
    warning={warning || (tasks.error || taskList.length>=100 ? '往来数据不全' : '')}/>;
  const resolve = endpoints(taskList,people,hub);
  const feed = (mes ? mes.events ?? [] : events.data?.events ?? []).filter(e=>{
    const {a,b} = resolve(e);
    return mes ? when(e)<serviceTime+60000 : a || b;
  }).sort((a,b)=>when(b)-when(a));
  const {bars,peaks} = pulse(mes,feed,Number.isFinite(serviceTime) ? serviceTime : now);
  const paths = links(feed,taskList,people,hub);
  const items=feed.map(e=>{
    const {a,b,action,task}=resolve(e);
    const artifact=typeof e.artifact==='string' ? {path:e.artifact} : e.artifact;
    const path=artifact?.path?.split('/').pop();
    const from=a?.alias || e.from_node || e.from || task?.from_name || e.actor;
    const to=b?.alias || e.to_node || e.to || task?.to_name;
    const direction=from && to ? `${from} → ${to}` : from || (to ? `→ ${to}` : '');
    const type=e.type || e.event_type || e.to_status;
    const summary=[e.title,e.summary,artifact?.title,artifact?.summary,e.task_title,e.subject,task?.title,task?.summary,e.message,task?.task,e.source_ref]
      .find(v=>typeof v==='string' && v.trim())?.trim().split('\n')[0].slice(0,90);
    const screen=e.screen || artifact?.screen;
    const commit=e.commit || artifact?.commit;
    const title=summary || path || screen || commit?.slice(0,10) || action || '协作事件';
    return {e,type,path,screen,commit,direction,title,summary,action};
  });
  const previews=frames.slice(0,2).map(f=>previewFrame(f,items));
  const unavailable = !!(!mes && (events.error || tasks.error || events.data?.unavailable));
  const term=search.trim().toLowerCase();
  const matches=new Set(nodes.filter(p=>term && `${p.alias} ${p.label}`.toLowerCase().includes(term)).map(p=>p.id));
  const visible=rows.filter(c=>(!stage || c.column===stage) && (!term || matches.has(c.agent_owner?.id ?? '') ||
    `#${c.seq} ${c.name} ${c.external_ref ?? ''}`.toLowerCase().includes(term)));
  const highlights=term || stage ? new Set(visible.flatMap(c=>c.agent_owner?.id ?? [])) : null;
  if(!stage) for(const id of matches) highlights?.add(id);
  const groups = [visible,visible.filter(core),visible.filter(c=>c.column==='doing'),visible.filter(c=>c.column==='done')];
  const cards = groups[filter];
  const picked = cards.find(c=>c.id===selection.card);
  const selected = nodes.find(p=>p.id===(selection.card ? picked?.agent_owner?.id : selection.person));
  const select = (person='',card='')=>setSelection({person,card});
  const ledger = mes?.dev_ledger;
  const stats = mes ? [['总提交',ledger?.commits],['主干交接',ledger?.merges],['产出文件',ledger?.files?.total]] :
    [['在线节点',`${people.filter(p=>!muted(p)).length}/${people.length}`],['在制需求',rows.filter(c=>c.column==='doing').length],['已验收',rows.filter(c=>c.column==='done').length]];
  const repositories = [...new Set(rows.flatMap(c=>c.external_ref?.match(/^github:([\w.-]+\/[\w.-]+)/)?.[1] ?? []))];
  const document = items.find(i=>i.path && /\.(md|pdf|docx?)$/i.test(i.path));
  const badges=mes ? [] : items.filter(i=>i!==document && (i.action || /release|publish|pull_request|^pr\./i.test(i.type || '')))
    .sort((a,b)=>Number(!!b.summary)-Number(!!a.summary)).slice(0,document ? 1 : 2);
  const status = warning || unavailable || pages.error || current.error ? '同步异常' : connection;
  const outputEvents=[...(document?[document.e]:[]),...badges.map(i=>i.e),...previews.map(f=>
    items.find(i=>(i.screen || i.path)===f.screen && i.commit===f.commit)?.e)];
  return <>
    <Canvas initialExpanded={expanded} people={people} hub={hub} mes={mes} selected={selected?.id ?? ''} select={select} highlights={highlights}
      events={feed} tasks={taskList} unavailable={unavailable} outputs={outputEvents} serviceTime={mes ? serviceTime : undefined}>
      {document && <div className={`${s.document} ${s.window}`} title={document.title}><span>交付文档 · {document.path}</span>
        {document.summary && <b>{document.summary}</b>}<span>{document.direction}</span></div>}
      {badges.map(i=><div className={s.document} key={i.e.id} title={i.title}><span>{time(when(i.e))} · {i.action || i.type}</span>
        <b>{i.title}</b><span>{i.direction}</span></div>)}
      {previews.map(f=><Screens key={f.screen} frames={[f]} query={query} show={show}/>)}
    </Canvas>
    <section className={s.board} aria-label="项目管理看板">
      <div className={s.tabs}><h2>项目管理看板</h2>{filters.map((label,i)=><button key={label} aria-pressed={filter===i}
        onClick={()=>{setFilter(i);select();}}>{label} {groups[i].length}</button>)}
        <span role="status">{ledger?.files?.tests!==undefined && `测试套件 ${ledger.files.tests} 份`}</span></div>
      <div className={s.cards} key={filter}>{cards.map(c=>{
        const owner = nodes.find(n=>n.id===c.agent_owner?.id), list=c.checklist_count, value=progress([c]);
        const active = selection.card ? c.id===picked?.id : !!selected && owner===selected;
        return <button key={c.id} data-card={c.id} data-stage={c.column} aria-pressed={active} title={c.name}
          onClick={()=>active ? select() : select('',c.id)}>
          <span>#{c.seq} <b>{core(c)?'P0':c.priority==='normal'?'P1':'P2'}</b> <span>{owner?.label || '未分配'}</span> <em>{stages[c.column]}</em></span>
          <strong>{c.name}</strong><span><em>{value}%</em>{list?.total ? `清单 ${list.done}/${list.total}` : c.external_ref || '暂无交付记录'}</span>
          <i style={{width:`${value}%`}} />
        </button>;
      })}{!cards.length && <p>{warning || '暂无匹配事项'}</p>}</div>
    </section>
    <aside aria-label="协作详情" key={selected?.id || 'hud'}>
      {warning && <p role="status">{warning}</p>}
      {selected ? <Inspector person={selected} query={query} rows={rows} mes={mes} names={names}
        paths={paths} close={()=>select()} /> : <>
        <article><h2>{mes?'实时工程台账':'组织实时台账'} <small>{status}</small></h2>
          <div className={s.stats}>{stats.map(([label,value])=><div key={label}><strong>{value ?? '—'}</strong>{label}</div>)}</div></article>
        <article><h2>近 8 小时{mes?'提交':'协作'}脉冲 <small>{peaks.map(h=>`${h.label}时 ${h.value}`).join(' · ')}</small></h2>
          <div className={s.bars}>{bars.map(h=><div key={h.at} data-peak={peaks.includes(h)}>
            {h.value}<i style={{height:Math.max(2,h.value/(peaks[0]?.value || 1)*56)}}/>{h.label}</div>)}</div></article>
        <article>{mes ? <><h2>实时运行 MES 双屏 <small>{current.error?'服务时间不可用':pages.error?'目录更新失败':`${frames.length} 屏`}</small></h2>
          {frames.length ? <Screens frames={previews} query={query} show={show}/> : <p>{pages.isLoading?'正在连接…':'暂无可用页面'}</p>}</> : <>
          <h2>关联代码仓与发版门禁状态</h2><div className={s.repos}>
            <div>关联仓库 · {repositories.length}<b>{repositories.join(' · ') || '暂无关联仓库'}</b></div>
            <div>发版门禁<b>未上报</b></div>
            <div>在岗情况<b>工作中 {people.filter(p=>p.state==='working').length} · 空闲 {people.filter(p=>p.state==='idle').length}</b></div>
            <div>节点状态<b>离线 {people.filter(p=>p.state==='offline').length} · 异常 {people.filter(p=>p.state!=='offline' && p.state!=='未上报' && muted(p)).length}{expanded && ` · 未上报 ${people.filter(p=>p.state==='未上报').length}`}</b></div>
          </div></>}</article>
        <article><h2>最近协作事件 <small>{items.length} 条事件</small></h2>
          <div className={s.feed}>{unavailable ? '事件源不可用' : items.length ? items.slice(0,30).map(i=>
            <div key={i.e.id}><time>{time(when(i.e))}</time> {i.direction}<b title={i.title}>{i.title}</b><small>{i.type}</small></div>) : '暂无协作事件'}</div></article>
      </>}
    </aside>
    {open && <Viewer query={query} initial={open} frames={frames} close={()=>show('')}/>}
  </>;
}
