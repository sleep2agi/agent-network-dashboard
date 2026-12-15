import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { AliasAvatar } from '../components/AliasAvatar';
import { arrange, links, type Person, type Task } from './model';
import { read, type Activity, type Snapshot } from './source';
import s from './studio.module.css';

const muted = (p: Person) => /offline|error|fault|failed|replaced|stopped|离线|故障|换人/i.test(p.state);
const colors: Record<string,string> = { 派工: '#449cff', 回执: '#24e4a9', 产出: '#bb8aff', 合并: '#ffba42' };
const states: Record<string,string> = { idle: '空闲', working: '工作中', busy: '忙碌', offline: '离线', error: '故障' };

function Employee({ p, main, action, active, choose }: { p: Person; main: boolean; action?: string; active: boolean; choose: () => void }) {
  const r = main ? 36 : 24, arc = 0.75 * 2 * Math.PI * r;
  const tone = muted(p) ? '#8290a6' : main ? colors.合并 : action === '回执' || p.pct === 100 ? colors.回执 :
    /联调|integrat/.test(p.state) ? colors.产出 : colors.派工;
  const status = !muted(p) && action === '回执' ? '工作中' : states[p.state] || p.state;
  return <g role="button" tabIndex={0} aria-label={`${p.alias} · ${status}`} aria-pressed={active} data-person={p.id}
    className={s.employee} onClick={e => { e.stopPropagation(); choose(); }}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } }}>
    <title>{p.alias} · {status}</title>
    <rect x={-54} y={-r-4} width={108} height={2*r+48} rx={10} fill="transparent" />
    <g transform="rotate(135)" fill="none" strokeWidth={3} strokeLinecap="round">
      <circle r={r} stroke={tone} opacity={.38} strokeDasharray={`${arc} ${arc}`} />
      {!!p.pct && <circle r={r} stroke={tone} strokeDasharray={`${arc*p.pct/100} ${2*arc}`} />}
    </g>
    <foreignObject x={6-r} y={6-r} width={2*r-12} height={2*r-12}>
      <div style={{display:'flex',filter: muted(p) ? 'grayscale(1)' : undefined}}><AliasAvatar alias={p.alias} size={2*r-12} /></div>
    </foreignObject>
    <rect x={-20} y={r-5} width={40} height={16} rx={8} stroke={tone} fill="#08101f" />
    <text y={r+7} fill={tone} fontWeight={700} fontSize={12}>{p.pct === null ? '—' : `${p.pct}%`}</text>
    <text y={r+27} fontWeight={600} fontSize={14}>{p.alias.length > 7 ? p.alias.slice(0,6)+'…' : p.alias}</text>
    <text y={r+42} fill={tone} fontSize={12}>{status?.slice(0,8)}</text>
    {action === '产出' && <g><rect x={15} y={-29} width={38} height={17} rx={6} fill="#734ab2"/><text x={34} y={-16}>产出</text></g>}
  </g>;
}

export function Canvas({ people, hub, query, mes, selected, select }: {
  people: Person[]; hub: Person; query: string; mes: Snapshot | null; selected: string; select: (id: string) => void;
}) {
  const events = useSWR<{ events: Activity[]; unavailable?: boolean }>(mes ? null : `/api/hub/task-events${query}&limit=100`, read, { refreshInterval: 5000 });
  const tasks = useSWR<{ tasks: Task[] }>(mes ? null : `/api/hub/tasks${query}&limit=100`, read, { refreshInterval: 10000 });
  const [now, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { width, height, boxes, positions } = arrange(people);
  const center = height/2;
  const nodes = [{ ...hub, x: 86, y: center-69 }, ...positions];
  const points = new Map(nodes.map(n => [n.id, n]));
  const focus = points.has(selected) ? selected : '';
  const paths = links(mes ? mes.events ?? [] : events.data?.events ?? [], mes ? [] : tasks.data?.tasks ?? [], people, hub);
  const near = new Set([focus]), actions = new Map<string,string>();
  const ledger = mes?.dev_ledger;
  const stats = mes ? [['提交',ledger?.commits],['合并',ledger?.merges],['节点',nodes.length],['分组',boxes.length]] :
    [['节点',people.length],['分组',boxes.length],['工作中',people.filter(n => n.state==='working').length],['离线/异常',people.filter(muted).length]];
  const flows = paths.map(({ a,b,action,event,weight }) => {
    const start = points.get(a)!, end = points.get(b)!;
    const direct = !focus || a === focus || b === focus;
    if (direct) { near.add(a); near.add(b); }
    const age = now - Date.parse(event.ts || event.created_at || '');
    const fresh = age >= 0 && age < 12000 && !muted(start) && !muted(end);
    if (fresh) actions.set(action === '产出' ? a : b, action);
    const x = a === hub.id ? 160 : start.x, y = a === hub.id ? center : start.y;
    const u = b === hub.id ? 160 : end.x, v = b === hub.id ? center : end.y;
    const mid = x === u ? x+90 : (x+u)/2, d = `M${x},${y} C${mid},${y} ${mid},${v} ${u},${v}`;
    const color = muted(start) || muted(end) ? '#8190a9' : colors[action];
    const size = Math.min(8, 1.6 + Math.sqrt(weight));
    return <g key={event.id} opacity={direct ? 1 : .15} data-flow={action}>
      <title>{start.alias} → {end.alias} · {action} · {weight}</title>
      <path d={d} stroke={color} strokeWidth={size*3} opacity={.17} />
      <path d={d} stroke={color} strokeWidth={size} opacity={fresh || focus ? 1 : .6} />
      {fresh && direct && <g className={s.spark} fill="white"><circle r={4}/><path d="M-6 -7L6 0L-6 7" stroke={color} fill="none" strokeWidth={3}/>
        <animateMotion path={d} dur="1.7s" rotate="auto" repeatCount="indefinite" /></g>}
    </g>;
  });
  return <section className={s.canvas} aria-label="协作拓扑" onClick={() => select('')}>
    <div className={s.viewport}>
      <svg viewBox={`0 0 ${width} ${height}`} style={{minHeight:height*.6, minWidth:width*.58}} fill="#eef5ff" textAnchor="middle">
        {boxes.map(({team,x,y,h}) => <g key={team[0].group} transform={`translate(${x} ${y})`}>
          <rect width={232} height={h} rx={12} fill="#121f36" fillOpacity={.72} stroke="#334765" />
          <text x={12} y={21} textAnchor="start" fontSize={14} fontWeight={600}>{team[0].label.slice(0,11)}</text>
          <text x={220} y={21} textAnchor="end" fill="#62e2cc">{team.filter(p => !muted(p)).length}/{team.length}</text>
        </g>)}
        <g fill="none">{flows}</g>
        <g transform={`translate(10 ${center-130})`} opacity={!focus || near.has(hub.id) ? 1 : .25}>
          <rect className={actions.get(hub.id)==='合并' ? s.pulse : ''} width={152} height={260} rx={14} fill="#211c17" stroke="#e09c29" />
          {stats.map(([label,value],i) => <g key={label} transform={`translate(${42+i%2*68} ${166+Math.floor(i/2)*53})`}>
            <rect x={-31} y={-20} width={62} height={48} rx={6} fill="#111928"/><text fontWeight={700} fontSize={16}>{value ?? '—'}</text>
            <text y={17} fontSize={11} fill="#bdc9dc">{label}</text></g>)}
        </g>
        {nodes.map(p => <g key={p.id} transform={`translate(${p.x} ${p.y})`} opacity={!focus || near.has(p.id) ? 1 : .25}>
          <Employee p={p} active={focus === p.id} main={p.id === hub.id} action={actions.get(p.id)} choose={() => select(p.id)} />
        </g>)}
      </svg>
    </div>
    <footer>基于真实开发过程的演示系统 · {!mes && (events.error || tasks.error || events.data?.unavailable) ? '协作事件不可用' : paths.length ? `${paths.length} 条协作路径` : '暂无可匹配的协作事件'}</footer>
  </section>;
}
