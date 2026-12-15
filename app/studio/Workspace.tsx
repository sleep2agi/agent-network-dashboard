import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { Canvas } from './Canvas';
import { Inspector, Screens, Viewer } from './Panels';
import { endpoints, links, progress, type Card, type Person, type Task } from './model';
import { read, type Activity, type Snapshot } from './source';
import { previews, pulse, versions, when, type Frame, type Screen } from './timeline';
import s from './studio.module.css';

const filters = ['全部','P0 核心','进行中','已验收'];
const core = (c: Card) => ['high','P0'].includes(c.priority);
const stages: Record<string,string> = { pool:'待启动', doing:'进行中', done:'已验收' };
const time = (at: number) => Number.isFinite(at) ? new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'}) : '—';

export function Workspace({ query, hub, people, mes, rows, warning }: {
  query: string; hub: Person; people: Person[]; mes: Snapshot | null; rows: Card[]; warning: string;
}) {
  const [filter, setFilter] = useState(0);
  const [selection, setSelection] = useState({ card:'', person:'' });
  const [open, show] = useState<Frame | null>(null);
  const [seconds, seek] = useState<number | null>(null);
  const [speed, play] = useState(0);
  const [now, tick] = useState(() => Date.now());
  const events = useSWR<{ events: Activity[]; unavailable?: boolean }>(mes ? null : `/api/hub/task-events${query}&limit=100`, read, { refreshInterval:5000 });
  const tasks = useSWR<{ tasks: Task[] }>(mes ? null : `/api/hub/tasks${query}&limit=100`, read, { refreshInterval:10000 });
  const pages = useSWR<{screens: Screen[]}>(mes ? `/api/studio/mes/pages${query}` : null, read, { refreshInterval:15000 });
  const screens = pages.data?.screens ?? [];
  const nodes = [hub,...people];
  const names = new Map(nodes.map(p => [p.id,p.alias]));
  const taskList = tasks.data?.tasks ?? [];
  const resolve = endpoints(taskList,people,hub);
  const all = (mes ? mes.events ?? [] : events.data?.events ?? []).filter(e => {
    const {a,b} = resolve(e);
    return mes || a || b;
  }).sort((a,b) => when(b)-when(a));
  const { bars, peaks, start, end } = pulse(mes, all, now);
  const clock = seconds === null ? null : start + (end-start)*seconds/90;
  const feed = clock === null ? all : all.filter(e => when(e) >= start && when(e) <= clock);
  const paths = links(feed,taskList,people,hub);
  function direction(e: Activity) {
    const {a,b,action} = resolve(e);
    if (!action) return a?.alias || b?.alias || '系统';
    const path = paths.find(p => p.a===a?.id && p.b===b?.id);
    return `${a?.alias || '来源未知'} → ${b?.alias || '目标未知'}${path ? ` × ${path.weight}` : ''}`;
  }
  const frames = previews(screens,feed,clock ?? Infinity);
  const unavailable = !!(!mes && (events.error || tasks.error || events.data?.unavailable));
  const groups = [rows, rows.filter(core), rows.filter(c => c.column==='doing'), rows.filter(c => c.column==='done')];
  const cards = groups[filter];
  const picked = cards.find(c => c.id === selection.card);
  const selected = nodes.find(p => p.id === (selection.card ? picked?.agent_owner?.id : selection.person));
  const select = (person = '', card = '') => setSelection({person,card});
  const ledger = mes?.dev_ledger;
  const stats = mes ? [['提交',ledger?.commits],['合并',ledger?.merges],['产出物',ledger?.files?.total]] :
    [['范围内节点',people.length],['进行中',groups[2].length],['已验收',groups[3].length]];
  const tests = ledger?.files?.tests;
  const last = useRef(tests);
  const ticker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (tests !== undefined && last.current !== undefined && tests > last.current) {
      ticker.current?.animate([{ opacity:.3 },{ opacity:1 }],{ duration:800 });
    }
    last.current = tests;
  }, [tests]);
  useEffect(() => {
    const id = window.setInterval(() => tick(Date.now()),30000);
    return () => clearInterval(id);
  }, []);
  const running = speed > 0 && seconds !== 90;
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => seek(t => Math.min(90,(t ?? 0)+speed/4)),250);
    return () => clearInterval(id);
  }, [running,speed]);
  function replay(rate: number) {
    if (seconds === null || seconds === 90) seek(0);
    play(rate);
  }
  const repositories = [...new Set(rows.flatMap(c => c.external_ref?.match(/^github:([\w.-]+\/[\w.-]+)/)?.[1] ?? []))];
  return <>
    <Canvas people={people} hub={hub} mes={mes} selected={selected?.id ?? ''} select={id => select(id)}
      events={feed} tasks={taskList} clock={clock} unavailable={unavailable}>
      {frames.map(f => <button key={f.screen} onClick={e => {e.stopPropagation(); show(f);}}>{f.screen} ↗</button>)}
    </Canvas>
    <section className={s.board} aria-label="项目管理看板">
      <div className={s.tabs}><h2>项目管理看板</h2>{filters.map((label,i) => <button key={label} aria-pressed={filter===i}
        onClick={() => {setFilter(i); select();}}>{label} {groups[i].length}</button>)}
        <span role="status" ref={ticker}>{tests !== undefined && `测试套件 ${tests} 份`}</span></div>
      <div className={s.cards} key={filter}>{cards.map(c => {
        const owner = nodes.find(n => n.id===c.agent_owner?.id), list=c.checklist_count, value=progress([c]);
        const active = selection.card ? c.id===picked?.id : !!selected && owner===selected;
        return <button key={c.id} data-card={c.id} data-done={c.column==='done'} aria-pressed={active} title={c.name}
          onClick={() => active ? select() : select('',c.id)}>
          <span>#{c.seq} <b>{core(c)?'P0':c.priority==='normal'?'P1':'P2'}</b> <span>{owner?.label || '未分配'}</span> <em>{stages[c.column]}</em></span>
          <strong>{c.name}</strong><span><em>{value}%</em>{list?.total ? `清单 ${list.done}/${list.total}` : c.external_ref || '暂无交付记录'}</span>
          <i style={{width:`${value}%`}} />
        </button>;
      })}{!cards.length && <p>{warning || '暂无匹配事项'}</p>}</div>
    </section>
    <aside aria-label="协作详情" key={selected?.id || 'hud'}>
      {warning && <p role="status">{warning}</p>}
      {selected ? <Inspector person={selected} query={query} rows={rows} mes={mes} names={names}
        paths={paths} close={() => select()} /> : <>
        <h2>实时工程台账 <small>{clock!==null ? '历史回放' : warning || unavailable ? '同步异常' : '● LIVE'}</small></h2>
        <div className={s.stats}>{stats.map(([label,value]) => <div key={label}><strong>{value ?? '—'}</strong>{label}</div>)}</div>
        <h2>8 小时{mes?'冲刺 · 提交':'协作脉冲'} <small>{peaks.map(h=>`${h.label}时 ${h.value}`).join(' · ')}</small></h2>
        <div className={s.bars}>{bars.map(h => <div key={h.at} data-peak={peaks.includes(h)} style={{opacity:clock!==null && clock<h.at ? .35:1}}>
          {h.value}<i style={{height:Math.max(2,h.value/(peaks[0]?.value || 1)*48)}}/>{h.label}</div>)}</div>
        <div className={s.controls}><button onClick={() => running ? play(0) : replay(1)}>{running?'暂停':'90s 回放'}</button>
          <input aria-label="回放进度" type="range" max={90} value={seconds ?? 0} onChange={e => {seek(+e.target.value); play(0);}} />
          {clock!==null && time(clock)}{[5,20].map(rate=><button key={rate} onClick={()=>replay(rate)}>{rate}×</button>)}
          <button onClick={()=>{seek(null);play(0);}}>实时</button></div>
        {mes ? <Screens frames={frames} query={query} show={show} error={!!pages.error} /> : <>
          <h2>组织代码仓与在岗统计</h2><p>{repositories.join(' · ') || '暂无关联仓库'}</p>
          <p>工作中 {people.filter(p=>p.state==='working').length} · 空闲 {people.filter(p=>p.state==='idle').length} · 离线 {people.filter(p=>p.state==='offline').length}</p></>}
        <h2>最近协作流 <small>{clock===null?'最近事件':'历史回放'}</small></h2>
        <div className={s.feed}>{unavailable ? '事件源不可用' : feed.length ? feed.slice(0,30).map(e =>
          <div key={e.id}><time>{time(when(e))}</time> {e.type || e.event_type || e.to_status} · {direction(e)}</div>) : '暂无协作事件'}</div>
      </>}
    </aside>
    {open && <Viewer query={query} initial={open} frames={versions(screens)} close={()=>show(null)} />}
  </>;
}
