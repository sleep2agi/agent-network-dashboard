import { Children, useEffect, useId, useRef, useState } from 'react';
import { arrange, links, muted, nameLines, organisationRoots, router, type Person, type Task } from './model';
import type { Activity, Snapshot } from './source';
import { when } from './timeline';
import s from './studio.module.css';

const colors: Record<string,string> = { 派工: '#449cff', 回执: '#24e4a9', 产出: '#bb8aff', 合并: '#ffba42' };
const states: Record<string,string> = { idle: '空闲', working: '工作中', busy: '忙碌', offline: '离线', error: '故障' };

function Employee({ p, main, action, active, choose }: { p: Person & {badge?:string}; main: boolean; action?: string; active: boolean; choose: () => void }) {
  const id = useId();
  const r = 31, arc = 0.75 * 2 * Math.PI * r;
  const name = Array.from(p.alias);
  const initials = p.badge || name.slice(-2).join('');
  const lines=nameLines(p.alias);
  const tone = muted(p) ? '#8290a6' : main ? colors.合并 : action === '回执' || p.pct === 100 ? colors.回执 :
    /联调|integrat/.test(p.state) ? colors.产出 : colors.派工;
  const status = !muted(p) && action === '回执' ? '工作中' : states[p.state] || p.state;
  return <g role="button" tabIndex={0} aria-label={`${p.alias} · ${status}`} aria-pressed={active} data-person={p.id}
    className={s.employee} onClick={e => { e.stopPropagation(); choose(); }}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } }}>
    <title>{p.alias} · {status}</title>
    <rect x={-54} y={-35} width={108} height={108+18*(lines.length-1)} rx={10} fill="transparent" />
    <defs><linearGradient id={id} x2="100%" y2="100%"><stop stopColor={tone}/><stop offset="1" stopColor="#bceaff"/></linearGradient></defs>
    <g transform="rotate(135)" fill="none" strokeWidth={2.5} strokeLinecap="round">
      <circle r={r} stroke={tone} opacity={.38} strokeDasharray={`${arc} ${arc}`} />
      {!!p.pct && <circle className={s.arc} r={r} stroke={`url(#${id})`} strokeDasharray={`${arc*p.pct/100} ${2*arc}`} />}
    </g>
    <circle r={23} fill="url(#studio-badge)" stroke={tone} strokeOpacity={.5}/>
    <text y={6} fontSize={17} fontWeight={700}>{initials}</text>
    <rect x={-19} y={24} width={38} height={13} rx={6.5} stroke={tone} fill="#08101f" />
    <text y={33.5} fill={tone} fontWeight={700} fontSize={8.5}>{p.pct === null ? '—' : `${p.pct}%`}</text>
    {lines.map((line,i)=><text key={i} y={53+i*17} fontWeight={600} fontSize={16}>{line}</text>)}
    <text y={53+17*lines.length} fill={tone} fontSize={14}>{p.grade && `${p.grade} · `}{status?.length>5 ? status.slice(0,4)+'…' : status}</text>
    {action === '产出' && <g><rect x={16} y={-35} width={35} height={15} rx={6} fill="#513d92"/><text x={33} y={-23} fontSize={12}>产出</text></g>}
  </g>;
}

export function Canvas({ people, hub, mes, selected, select, events, tasks, unavailable, children, outputs, serviceTime, highlights, initialExpanded=false }: {
  initialExpanded?:boolean;
  highlights:Set<string>|null;
  people: Person[]; hub: Person; mes: Snapshot | null; selected: string; select: (id: string) => void;
  events: Activity[]; tasks: Task[]; outputs:(Activity|undefined)[]; unavailable: boolean; children: React.ReactNode; serviceTime?:number;
}) {
  const [now, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [expanded, expand] = useState(initialExpanded);
  const [grade,setGrade]=useState('');
  const [zoom, setZoom] = useState(false);
  const surface=useRef<HTMLElement>(null);
  const [size,resize]=useState({w:0,h:0});
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>resize({w:entry.contentRect.width,h:entry.contentRect.height}));
    if(surface.current) observer.observe(surface.current);
    return ()=>observer.disconnect();
  },[]);
  const target=selected || highlights?.values().next().value;
  const candidate=arrange(people,!expanded,target,outputs.length>0 && !zoom && !expanded);
  const scale=Math.min(size.w/candidate.width,(size.h-34)/candidate.height);
  const { width, height, boxes, positions,outputBand } = candidate.outputBand && scale<.66 ? arrange(people,!expanded,target) : candidate;
  const route=router();
  const center = initialExpanded && expanded ? Math.min(220,height/2) : height/2;
  const nodes = [{ ...hub, x: 86, y: center-80, left:10,right:162,col:-1,band:0 }, ...positions];
  const points = new Map(nodes.map(n => [n.id, n]));
  const focus = points.has(selected) ? selected : '';
  const paths = links(events, tasks, people, hub);
  // Assign confirmed transfers first, nearest the receiving team's column.
  const free=boxes.filter(box=>!box.band);
  const slots=outputs.map((event,index)=>({index,edge:paths.find(path=>event && path.event.id===event.id)}));
  const cards=Children.toArray(children);
  const placed=outputBand ? slots.sort((a,b)=>Number(!!b.edge)-Number(!!a.edge)).map(({index,edge})=>{
    const dest=edge && points.get(edge.b);
    const x=dest?.x ?? width;
    free.sort((a,b)=>Math.abs(a.x+116-x)-Math.abs(b.x+116-x));
    const box=free.shift()!;
    const left=size.w/2+(box.x+116-width/2)*scale;
    const top=(size.h-34)/2+(outputBand+106-height/2)*scale;
    return <div key={index} style={{left,top}} data-linked={!!dest}>{cards[index]}</div>;
  }) : null;
  const near = new Set([focus]), actions = new Map<string,string>();
  const ledger = mes?.dev_ledger;
  const stats = mes ? [['提交',ledger?.commits],['合并',ledger?.merges],['节点',nodes.length],['分组',boxes.length]] :
    [['节点',people.length],['分组',boxes.length],['工作中',people.filter(n => n.state==='working').length],['离线/异常',people.filter(muted).length]];
  const liveBands = new Set<number>();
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
    if (!d) return null;
    if (a===hub.id) liveBands.add(end.band);
    const color = muted(start) || muted(end) ? '#8190a9' : colors[action];
    const size = Math.min(3.6, 1.9 + Math.sqrt(weight)*.6);
    return <g key={event.id} opacity={direct ? 1 : .15} data-flow={action}>
      <title>{start.alias} → {end.alias} · {action} · {weight}</title>
      <path className={s.beam} d={d} stroke={color} strokeWidth={size*3} opacity={.36} />
      <path d={d} stroke={color} strokeWidth={size} opacity={fresh || focus ? 1 : .6} markerEnd={`url(#studio-${action})`} />
      {fresh && direct && <g className={s.spark} fill="white"><circle r={7} fill={color} opacity={.4}/><circle r={3}/>
        <animateMotion path={d} dur="1.7s" rotate="auto" repeatCount="indefinite" /></g>}
    </g>;
  });
  const trunks = !mes && organisationRoots(boxes,liveBands).map(root=>{
    const d=route(nodes[0],root);
    return d && <g key={root.band} data-org-trunk="" stroke="#ffba42" opacity={focus && focus!==hub.id ? .2 : .95}>
      <title>{hub.alias} · 组织分组：{root.label}</title>
      <path className={s.beam} d={d} strokeWidth={8} opacity={.36}/>
      <path d={d} strokeWidth={2.5}/>
    </g>;
  });
  return <section ref={surface} className={s.canvas} data-selected-node={focus} aria-label="协作拓扑" onClick={() => select('')}>
    <div className={s.viewport}>
      <svg viewBox={`0 0 ${width} ${height}`} style={zoom ? {minHeight:height*.95,minWidth:width*.95} : initialExpanded && expanded ? {minHeight:height*.71,minWidth:width*.71} : undefined} fill="#eef5ff" textAnchor="middle">
        <defs>
          <radialGradient id="studio-badge" cx="30%" cy="18%" r="88%"><stop stopColor="#355f96"/><stop offset="1" stopColor="#09162e"/></radialGradient>
          <linearGradient id="studio-glass" x2="30%" y2="100%"><stop stopColor="#20375b" stopOpacity=".75"/><stop offset="1" stopColor="#101d36" stopOpacity=".45"/></linearGradient>
          {Object.entries(colors).map(([key,color])=><marker key={key} id={`studio-${key}`} orient="auto" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" refX="12" refY="6">
          <path d="M0 0L12 6L0 12L3 6Z" fill={color}/></marker>)}</defs>
        {boxes.map(({team,shown,x,y,h}) => <g key={team[0].group} transform={`translate(${x} ${y})`}>
          <rect className={s.glass} width={232} height={h} rx={16} fill="url(#studio-glass)" stroke={team.some(p => p.id===focus) ? '#54baff' : '#395683'} />
          <rect x={3} y={10} width={3} height={19} rx={2} fill="#55bdff"/>
          <path d="M0 36H232" stroke="#31405b"/>
          <title>{team[0].label} · {team.length} 人</title>
          <text x={10} y={27} textAnchor="start" fontSize={20} fontWeight={600}>{team[0].label.length>7 ? team[0].label.slice(0,6)+'…' : team[0].label}</text>
          <text x={222} y={27} textAnchor="end" fontSize={19} fill="#62e2cc">{shown.length<team.length ? `+${team.length-shown.length}` : `${team.filter(p=>!muted(p)).length}/${team.length}`}</text>
        </g>)}
        <g fill="none">{trunks}{flows}</g>
        <g transform={`translate(10 ${center-140})`} opacity={!focus || near.has(hub.id) ? 1 : .25}>
          <rect className={actions.get(hub.id)==='合并' ? s.pulse : ''} width={152} height={280} rx={14} fill="#211c17" stroke="#e09c29" />
          {stats.map(([label,value],i) => <g key={label} transform={`translate(${42+i%2*68} ${188+Math.floor(i/2)*55})`}>
            <rect x={-31} y={-20} width={62} height={51} rx={6} fill="#111928"/><text fontWeight={700} fontSize={20}>{value ?? '—'}</text>
            <text y={22} fontSize={19} fill="#bdc9dc">{label==='离线/异常'?'异常':label}</text></g>)}
        </g>
        {nodes.map(p => <g key={p.id} data-grade={p.grade} transform={`translate(${p.x} ${p.y})`} opacity={(grade ? p.grade===grade : focus ? near.has(p.id) : !highlights || highlights.has(p.id)) ? 1 : .25}>
          <Employee p={p} active={focus === p.id} main={p.id === hub.id} action={actions.get(p.id)} choose={() => select(p.id)} />
        </g>)}
      </svg>
    </div>
    {outputs.length>0 && <div className={`${s.outputs} ${placed?s.embedded:''}`} data-outputs="">{placed || children}</div>}
    <footer>{unavailable ? '协作事件不可用' : paths.length ? `${flows.filter(Boolean).length}/${paths.length} 条主线 · 点击节点查看关联` : '暂无可匹配的协作事件'}
      {initialExpanded && ['D4','D3','D2','D1'].filter(g=>people.some(p=>p.grade===g)).map(g=><button key={g} aria-pressed={grade===g} onClick={e=>{e.stopPropagation();setGrade(grade===g?'':g);}}>{g}</button>)}
      <button aria-pressed={zoom} onClick={e=>{e.stopPropagation();setZoom(!zoom);}}>{zoom?'恢复总览':'放大拓扑'}</button>
      {boxes.some(b=>b.team.length>6) && <button aria-expanded={expanded} onClick={e=>{e.stopPropagation();expand(!expanded);}}>
        {expanded ? '收起大组' : `总览 ${positions.length}/${people.length} · 展开大组`}</button>}</footer>
  </section>;
}
