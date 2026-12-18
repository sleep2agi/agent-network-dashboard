'use client';

import { useId, useMemo, useState } from 'react';
import { matchesStar, starMap, visibleFlows, type LiveFlow, type StarFilter, type StarNode } from './star-map';
import s from './stars.module.css';

const colors: Record<string,string> = {idle:'#dcecff',working:'#42ebb3',blocked:'#ffd169',error:'#ff617a'};
const filters = [['all','全部'],['working','工作中'],['error','异常']] as const;
const seats = [[810,467],[1000,554],[596,555],[693,677],[935,671]];

type Props = {
  networkId:string; nodes:readonly StarNode[];
  leaders?:readonly {id:string; name:string}[];
  live?:{ events:readonly LiveFlow[]; now:number };
};

export function StarCanvas({networkId,nodes,leaders=[],live}:Props) {
  const uid=useId();
  const [query,search]=useState('');
  const [filter,select]=useState<StarFilter>('all');
  const [hover,highlight]=useState('');
  const {stars,teams,radius}=useMemo(()=>starMap(networkId,nodes),[networkId,nodes]);
  const positions=new Map(stars.map(star=>[star.node.id,star]));
  const flows=live ? visibleFlows(networkId,new Set(positions.keys()),live.events,live.now) : [];
  const team=teams.find(t=>t.key===hover);
  const active=!!team || !!query.trim() || filter!=='all';
  const hits=stars.filter(star=>(!team || team.key===star.team) && matchesStar(star.node,query,filter));
  const matches=new Set(hits);
  const grid=teams.length>seats.length;
  const cols=Math.ceil(Math.sqrt(teams.length*1.45));
  const rows=Math.ceil(teams.length/cols);
  return <section className={s.map} aria-label="全网星图">
    <header>
      <strong>全网总览</strong>
      <input type="search" aria-label="搜索节点" placeholder="搜索节点 / ID" value={query} onChange={e=>search(e.target.value)} />
      <div role="group" aria-label="节点状态">{filters.map(([key,label])=><button key={key} type="button" aria-pressed={filter===key} onClick={()=>select(key)}>{label}</button>)}</div>
      <output>{active ? `匹配 ${hits.length} / ${stars.length}` : `${stars.length} 个节点`}</output>
    </header>
    <svg viewBox="0 0 1600 1000" aria-label={`全网 ${stars.length} 个节点`} textAnchor="middle">
      <defs>
        <linearGradient id={`${uid}-brand`}><stop stopColor="#639dff"/><stop offset="1" stopColor="#33ebce"/></linearGradient>
        <linearGradient id={`${uid}-disc`} x2="0" y2="1"><stop stopColor="#204a84"/><stop offset="1" stopColor="#0b2048"/></linearGradient>
      </defs>
      <g transform="translate(800 575) rotate(-12)" fill="none" stroke="#3767aa">
        <ellipse rx="330" ry="150" opacity=".36"/><ellipse rx="312" ry="133" strokeWidth="17" opacity=".16"/>
      </g>
      <g transform="translate(671 175)" className={s.badge}>
        <circle r="79" stroke="#457cca" fill="#071735"/><circle r="73" stroke="#527ddd" strokeWidth="4" fill="#040f25"/>
        <circle r="73" stroke="#ffc961" strokeWidth="4" strokeDasharray="46 420" transform="rotate(-145)" fill="none"/>
        <path d="M-24 3 -11 -41 2 3 2 -41 24 3 24 -41" fill="none" stroke={`url(#${uid}-brand)`} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round"/>
        <text y="32" fill="#e7f5ff" fontWeight="600" fontSize="15">ANet · {stars.length} Agent</text>
      </g>
      {flows.map(flow=>{
        const a=positions.get(flow.from)!, b=positions.get(flow.to)!;
        const d=`M${a.x},${a.y} Q800,598 ${b.x},${b.y}`;
        return <g key={`${flow.kind}:${flow.id}`} className={s.flow} opacity={active ? .23 : 1}>
          <path d={d} stroke="#77caff" strokeWidth="1.6" opacity=".65" fill="none"/>
          <g style={{offsetPath:`path('${d}')`}}><path d="M11 0 -9 -6 -4 0 -9 6Z" fill="#dcffff"/>
            {flow.count>1 && <text y="-12" fill="white">×{flow.count}</text>}
          </g>
        </g>;
      })}
      {stars.map(star=>{
        const {node,x,y}=star, hit=matches.has(star), color=colors[node.status ?? ''];
        return <g key={node.id} data-star={node.id} data-hit={hit} className={s.star} opacity={hit ? 1 : .2}>
          {active && hit && hits.length<=5 && <circle cx={x} cy={y} r={radius+5} fill="none" stroke="#8cfaff" strokeWidth="2"/>}
          <circle cx={x} cy={y} r={color ? radius : radius*.82} fill={color || 'none'} stroke={color ? 'none':'#adc9e7'} strokeWidth={radius*.36}
            style={{filter:hit && active ? 'drop-shadow(0 0 4px #57dfff)' : undefined}}><title>{node.alias}</title></circle>
        </g>;
      })}
      {teams.map((t,i)=>{
        const [x,y]=grid ? [800+((i%cols+.5)/cols-.5)*506,566+((Math.floor(i/cols)+.5)/rows-.5)*264] : seats[i];
        const scale=grid ? Math.min(1,506/cols/245,264/rows/106) : 1;
        const quiet=t.rank===2, main=!quiet && !i, selected=team===t;
        const rx=quiet ? 72 : main ? 113 : 91, ry=quiet ? 27 : main ? 46 : 37;
        const title=`${t.name} ${t.count}`;
        return <g key={t.key} data-team={t.key} transform={`translate(${x} ${y}) scale(${scale})`} tabIndex={0} role="group" aria-label={title}
          onMouseEnter={()=>highlight(t.key)} onMouseLeave={()=>highlight('')} onFocus={()=>highlight(t.key)} onBlur={()=>highlight('')}>
          <title>{title}</title>
          <ellipse rx={rx} ry={ry} transform="rotate(-14)" fill={quiet && !selected ? '#0b1d3e':`url(#${uid}-disc)`}
            stroke={selected?'#99faff':quiet?'#527098':main?'#72bcff':'#538cd7'} strokeDasharray={quiet && !selected?'5 6':undefined} strokeWidth={selected?3:1.5}/>
          <text y="7" fill={quiet && !selected?'#9eb4d2':'#f0f8ff'} fontWeight={main?700:500} fontSize={quiet?16:main?25:21}>
            {Array.from(t.name).length>5 ? Array.from(t.name).slice(0,4).join('')+'…' : t.name} <tspan fontSize=".85em">{t.count}</tspan>
          </text>
        </g>;
      })}
      {leaders.map((leader,i)=>{
        const a=((i+.5)/leaders.length-.5)*2.6;
        return <g key={leader.id} transform={`translate(${800+265*Math.sin(a)} ${683+99*Math.cos(a)}) scale(${Math.min(1,9/leaders.length)})`}>
          <title>{leader.name}</title><circle r="17" fill="#bdd7f8" stroke="#4574ac" strokeWidth="3"/>
          <circle cy="-5" r="4.5" fill="#39537b"/><path d="M-9 9 Q-8 -5 0 2 Q8 -5 9 9Z" fill="#39537b"/>
        </g>;
      })}
    </svg>
  </section>;
}
