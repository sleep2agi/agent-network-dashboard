import { useEffect, useState } from 'react';
import { AliasAvatar } from '../components/AliasAvatar';
import { arrange, links, muted, router, type Person, type Task } from './model';
import type { Activity, Snapshot } from './source';
import { when } from './timeline';
import s from './studio.module.css';

const colors: Record<string,string> = { 派工: '#449cff', 回执: '#24e4a9', 产出: '#bb8aff', 合并: '#ffba42' };
const states: Record<string,string> = { idle: '空闲', working: '工作中', busy: '忙碌', offline: '离线', error: '故障' };

function Employee({ p, main, action, active, choose }: { p: Person; main: boolean; action?: string; active: boolean; choose: () => void }) {
  const r = main ? 36 : 31, arc = 0.75 * 2 * Math.PI * r;
  const tone = muted(p) ? '#8290a6' : main ? colors.合并 : action === '回执' || p.pct === 100 ? colors.回执 :
    /联调|integrat/.test(p.state) ? colors.产出 : colors.派工;
  const status = !muted(p) && action === '回执' ? '工作中' : states[p.state] || p.state;
  return <g role="button" tabIndex={0} aria-label={`${p.alias} · ${status}`} aria-pressed={active} data-person={p.id}
    className={s.employee} onClick={e => { e.stopPropagation(); choose(); }}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } }}>
    <title>{p.alias} · {status}</title>
    <rect x={-54} y={-r-4} width={108} height={2*r+66} rx={10} fill="transparent" />
    <g transform="rotate(135)" fill="none" strokeWidth={3} strokeLinecap="round">
      <circle r={r} stroke={tone} opacity={.38} strokeDasharray={`${arc} ${arc}`} />
      {!!p.pct && <circle className={s.arc} r={r} stroke={tone} strokeDasharray={`${arc*p.pct/100} ${2*arc}`} />}
    </g>
    <foreignObject x={6-r} y={6-r} width={2*r-12} height={2*r-12}>
      <div style={{display:'flex',filter: muted(p) ? 'grayscale(1)' : undefined}}><AliasAvatar alias={p.alias} size={2*r-12} /></div>
    </foreignObject>
    <rect x={-31} y={r-4} width={62} height={22} rx={11} stroke={tone} fill="#08101f" />
    <text y={r+13} fill={tone} fontWeight={700} fontSize={20}>{p.pct === null ? '—' : `${p.pct}%`}</text>
    <text y={r+37} fontWeight={600} fontSize={20}>{p.alias.length > 5 ? p.alias.slice(0,2)+'…'+p.alias.slice(-2) : p.alias}</text>
    <text y={r+59} fill={tone} fontSize={20}>{status?.length>5 ? status.slice(0,4)+'…' : status}</text>
    {action === '产出' && <g><rect x={18} y={-34} width={36} height={20} rx={6} fill="#734ab2"/><text x={36} y={-18} fontSize={16}>产出</text></g>}
  </g>;
}

export function Canvas({ people, hub, mes, selected, select, events, tasks, unavailable, children, outputs, serviceTime, highlights }: {
  highlights:Set<string>|null;
  people: Person[]; hub: Person; mes: Snapshot | null; selected: string; select: (id: string) => void;
  events: Activity[]; tasks: Task[]; outputs:boolean; unavailable: boolean; children: React.ReactNode; serviceTime?:number;
}) {
  const [now, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [expanded, expand] = useState(false);
  const [zoom, setZoom] = useState(false);
  const { width, height, boxes, positions } = arrange(people,!expanded,selected || highlights?.values().next().value);
  const route=router(boxes,height);
  const center = height/2;
  const nodes = [{ ...hub, x: 86, y: center-80, rail:188 }, ...positions];
  const points = new Map(nodes.map(n => [n.id, n]));
  const focus = points.has(selected) ? selected : '';
  const paths = links(events, tasks, people, hub);
  const near = new Set([focus]), actions = new Map<string,string>();
  const ledger = mes?.dev_ledger;
  const stats = mes ? [['提交',ledger?.commits],['合并',ledger?.merges],['节点',nodes.length],['分组',boxes.length]] :
    [['节点',people.length],['分组',boxes.length],['工作中',people.filter(n => n.state==='working').length],['离线/异常',people.filter(muted).length]];
  const flows = paths.map(({ a,b,action,event,weight }) => {
    const start = points.get(a), end = points.get(b);
    if (!start || !end) return null;
    const direct = focus ? a===focus || b===focus : !highlights || highlights.has(a) || highlights.has(b);
    if (direct) { near.add(a); near.add(b); }
    const age = (serviceTime ?? now) - when(event);
    const recent = serviceTime===undefined ? age>=0 && age<12000 : age>-60000 && age<60000;
    const fresh = recent && !muted(start) && !muted(end);
    if (fresh) actions.set(action === '产出' ? a : b, action);
    const d = route(start,end);
    const color = muted(start) || muted(end) ? '#8190a9' : colors[action];
    const size = Math.min(8, 1.6 + Math.sqrt(weight));
    return <g key={event.id} opacity={direct ? 1 : .15} data-flow={action}>
      <title>{start.alias} → {end.alias} · {action} · {weight}</title>
      <path d={d} stroke={color} strokeWidth={size*3} opacity={.17} />
      <path d={d} stroke={color} strokeWidth={size} opacity={fresh || focus ? 1 : .6} markerEnd={`url(#studio-${action})`} />
      {fresh && direct && <g className={s.spark} fill="white"><circle r={4}/><path d="M-6 -7L6 0L-6 7" stroke={color} fill="none" strokeWidth={3}/>
        <animateMotion path={d} dur="1.7s" rotate="auto" repeatCount="indefinite" /></g>}
    </g>;
  });
  return <section className={s.canvas} data-selected-node={focus} aria-label="协作拓扑" onClick={() => select('')}>
    <div className={s.viewport}>
      <svg viewBox={`0 0 ${width} ${height}`} style={zoom ? {minHeight:height*.95,minWidth:width*.95} : undefined} fill="#eef5ff" textAnchor="middle">
        <defs>{Object.entries(colors).map(([key,color])=><marker key={key} id={`studio-${key}`} orient="auto" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" refX="12" refY="6">
          <path d="M0 0L12 6L0 12L3 6Z" fill={color}/></marker>)}</defs>
        {boxes.map(({team,shown,x,y,h}) => <g key={team[0].group} transform={`translate(${x} ${y})`}>
          <rect className={s.glass} width={232} height={h} rx={12} fill="#121f36" fillOpacity={.72} stroke={team.some(p => p.id===focus) ? '#54baff' : '#334765'} />
          <rect x={3} y={10} width={3} height={19} rx={2} fill="#55bdff"/>
          <path d="M0 36H232" stroke="#31405b"/>
          <title>{team[0].label} · {team.length} 人</title>
          <text x={10} y={27} textAnchor="start" fontSize={20} fontWeight={600}>{team[0].label.length>7 ? team[0].label.slice(0,6)+'…' : team[0].label}</text>
          <text x={222} y={27} textAnchor="end" fontSize={19} fill="#62e2cc">{shown.length<team.length ? `+${team.length-shown.length}` : `${team.filter(p=>!muted(p)).length}/${team.length}`}</text>
        </g>)}
        <g fill="none">{flows}</g>
        <g transform={`translate(10 ${center-140})`} opacity={!focus || near.has(hub.id) ? 1 : .25}>
          <rect className={actions.get(hub.id)==='合并' ? s.pulse : ''} width={152} height={280} rx={14} fill="#211c17" stroke="#e09c29" />
          {stats.map(([label,value],i) => <g key={label} transform={`translate(${42+i%2*68} ${188+Math.floor(i/2)*55})`}>
            <rect x={-31} y={-20} width={62} height={51} rx={6} fill="#111928"/><text fontWeight={700} fontSize={20}>{value ?? '—'}</text>
            <text y={22} fontSize={19} fill="#bdc9dc">{label==='离线/异常'?'异常':label}</text></g>)}
        </g>
        {nodes.map(p => <g key={p.id} transform={`translate(${p.x} ${p.y})`} opacity={(focus ? near.has(p.id) : !highlights || highlights.has(p.id)) ? 1 : .25}>
          <Employee p={p} active={focus === p.id} main={p.id === hub.id} action={actions.get(p.id)} choose={() => select(p.id)} />
        </g>)}
      </svg>
    </div>
    {outputs && <div className={s.outputs} data-outputs="">{children}</div>}
    <footer>{unavailable ? '协作事件不可用' : paths.length ? `${flows.filter(Boolean).length}/${paths.length} 条协作路径` : '暂无可匹配的协作事件'}
      <button aria-pressed={zoom} onClick={e=>{e.stopPropagation();setZoom(!zoom);}}>{zoom?'恢复总览':'放大拓扑'}</button>
      {boxes.some(b=>b.team.length>6) && <button aria-expanded={expanded} onClick={e=>{e.stopPropagation();expand(!expanded);}}>
        {expanded ? '收起大组' : `总览 ${positions.length}/${people.length} · 展开大组`}</button>}</footer>
  </section>;
}
