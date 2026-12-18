'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {relations,type Exchange} from './star-data';
import {StarDetails} from './StarDetails';
import {arc,camera,hit,home,matchesStar,starMap,visibleFlows,type LiveFlow,type StarFilter,type StarNode} from './star-map';
import s from './stars.module.css';

const colors:Record<string,string>={idle:'#daf4ff',working:'#42ebb3',blocked:'#ffd169',error:'#ff617a'};
const filters=[['all','全部'],['working','工作中'],['error','异常']] as const;
const palette=['#56bcff','#b290ff','#4ee7cd','#ffbc73'];
export type StarView={query:string;filter:StarFilter;a:string;b:string;reverse:boolean;pose?:typeof home};
export type Overview={initial?:StarView;onTeam:(key:string,view:StarView)=>void;networkId:string;nodes:readonly StarNode[];
  live?:{events:readonly LiveFlow[];now:number}};

export function StarCanvas({networkId,nodes,live,initial,onTeam,records,warning}:Overview & {records:Exchange[];warning:string}) {
  const [query,search]=useState(initial?.query ?? '');
  const [filter,select]=useState<StarFilter>(initial?.filter ?? 'all');
  const [pair,setPair]=useState({a:initial?.a || '',b:initial?.b || '',reverse:initial?.reverse || false});
  const [hover,highlight]=useState('');
  const {stars,teams}=useMemo(()=>starMap(networkId,nodes),[networkId,nodes]);
  const positions=new Map(stars.map(star=>[star.node.id,star]));
  const a=positions.has(pair.a)?pair.a:'', b=a && positions.has(pair.b)?pair.b:'';
  const clear=()=>setPair({a:'',b:'',reverse:false});
  if(pair.a!==a || pair.b!==b) clear();
  function pick(id:string){
    if(id===a) clear();
    else setPair({a:a || id,b:a && id!==b?id:'',reverse:false});
  }
  const pose=useRef({...(initial?.pose ?? home)});
  const stillUntil=useRef(0);
  const canvas=useRef<HTMLCanvasElement>(null);
  const drag=useRef<{x:number;y:number;yaw:number;pitch:number;moved:boolean}|null>(null);
  const projected=useRef<Array<{x:number;y:number;z:number;r:number;node:StarNode}>>([]);
  const open=(key:string)=>onTeam(key,{query,filter,a,b,reverse:pair.reverse,pose:{...pose.current}});
  const {edges,records:history}=relations(records,a,b);
  const near=new Set([a,b,...edges.flatMap(e=>[e.from,e.to])]);
  const active=!!hover || !!query.trim() || filter!=='all';
  const hits=stars.filter(star=>(!hover || hover===star.team) && matchesStar(star.node,query,filter));
  const matches=new Set(hits);
  const links=a?edges:live?visibleFlows(networkId,new Set(positions.keys()),live.events,live.now):
    records.filter(e=>positions.get(e.from)?.team!==positions.get(e.to)?.team).slice(0,3);

  useEffect(()=>{
    const el=canvas.current!,ctx=el.getContext('2d')!,box=el.parentElement!;
    const labels=Array.from(box.querySelectorAll('button'));
    const halos=palette.map(color=>{
      const tile=document.createElement('canvas');
      tile.width=tile.height=192;
      const surface=tile.getContext('2d')!;
      const glow=surface.createRadialGradient(96,96,0,96,96,96);
      glow.addColorStop(0,color+'76');glow.addColorStop(.42,color+'28');glow.addColorStop(1,color+'00');
      surface.fillStyle=glow;surface.fillRect(0,0,192,192);
      return tile;
    });
    const reduce=matchMedia('(prefers-reduced-motion: reduce)');
    let w=0,h=0,frame=0,last=0,phase=0;
    const resize=new ResizeObserver(()=>{
      w=el.clientWidth;h=el.clientHeight;
      const ratio=Math.min(devicePixelRatio,2);
      el.width=w*ratio;el.height=h*ratio;ctx.setTransform(ratio,0,0,ratio,0,0);
    });
    resize.observe(el);
    function wheel(e:WheelEvent){
      e.preventDefault();
      pose.current.zoom=Math.max(.45,Math.min(3,pose.current.zoom*Math.exp(-e.deltaY*.001)));
    }
    box.addEventListener('wheel',wheel,{passive:false});
    function dot(x:number,y:number,r:number,color:string){
      ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    }
    function draw(time:number){
      frame=requestAnimationFrame(draw);
      const dt=Math.min(50,time-last);last=time;
      if(!w || !h || document.hidden)return;
      if(time>stillUntil.current && !reduce.matches && !drag.current && !box.matches(':hover, :focus-within') && !hover){
        const next=phase+dt*.00022;
        pose.current.yaw+=.14*(Math.sin(next)-Math.sin(phase));phase=next;
      }
      const project=camera(pose.current,w,h);
      ctx.clearRect(0,0,w,h);
      const occupied:{x:number;y:number}[]=[];
      teams.forEach((t,i)=>{
        const {x,y,k}=project(t),label=labels[i],color=palette[t.tint%palette.length];
        if(t.rank!==2){
          const r=(55+Math.sqrt(t.count)*12)*k;
          ctx.drawImage(halos[t.tint%halos.length],x-r,y-r,r*2,r*2);
          dot(x,y,6*k,color);dot(x,y,3*k,'white');
        }
        const dx=Math.max(65,Math.min(w-65,x));
        const dy=[25,-28,68,-71].map(offset=>y+offset).find(py=>py>21 && py<h-21 && !occupied.some(p=>Math.abs(p.x-dx)<132 && Math.abs(p.y-py)<43));
        label.hidden=dy===undefined || x<0 || x>w || y<0 || y>h;
        if(!label.hidden && dy!==undefined){
          occupied.push({x:dx,y:dy});
          label.style.transform=`translate(${dx}px,${dy}px) translate(-50%,-50%)`;
        }
      });
      for(const link of links){
        const from=positions.get(link.from),to=positions.get(link.to);
        if(!from || !to)continue;
        ctx.beginPath();ctx.strokeStyle='#75e4ffac';ctx.lineWidth=1.6;
        for(let i=0;i<=32;i++){
          const p=project(arc(from,to,i/32));ctx.lineTo(p.x,p.y);
        }
        ctx.stroke();
        const t=reduce.matches?.55:(time%2400)/2400;
        for(let i=0;i<10;i++){
          const p=project(arc(from,to,Math.max(0,t-i*.009)));
          dot(p.x,p.y,3-i*.28,i?'#76efff':'white');
        }
      }
      const points=stars.map(star=>{
        const p=project(star),node=star.node,selected=node.id===a || node.id===b;
        const lit=active?matches.has(star):!a || near.has(node.id);
        const dim=star.far && !active && !near.has(node.id);
        return {...p,node,selected,lit,dim,r:(dim?1.7:3.5)*p.k,color:palette[star.tint%palette.length]};
      }).sort((p,q)=>p.z-q.z);
      projected.current=points;
      for(const p of points){
        const {x,y,r,node,selected,lit,dim}=p;
        const color=dim?'#849abc':colors[node.status ?? ''] || p.color;
        ctx.globalAlpha=selected?1:!lit?.12:dim?.55:Math.min(1,.85+p.z/850);
        if(!dim && lit)dot(x,y,r*2.1,color+'2b');
        dot(x,y,r,color);
        if(selected || (active && lit && hits.length<=5)){
          ctx.strokeStyle='white';ctx.beginPath();ctx.arc(x,y,r+4,0,Math.PI*2);ctx.stroke();
          if(selected){ctx.fillStyle='white';ctx.font='bold 16px sans-serif';ctx.fillText(node.id===a?'A':'B',x+9,y-7);}
        }
      }
      ctx.globalAlpha=1;
    }
    frame=requestAnimationFrame(draw);
    return ()=>{cancelAnimationFrame(frame);resize.disconnect();box.removeEventListener('wheel',wheel)};
  });

  return <div className={s.overview} data-picked={!!a}><div className={s.map} role="region" aria-label="全网星图">
    <header><strong>全网总览</strong>
      <input type="search" aria-label="搜索节点" placeholder="搜索节点 / 团队" value={query} onChange={e=>search(e.target.value)} />
      <div role="group" aria-label="节点状态">{filters.map(([key,label])=><button key={key} aria-pressed={filter===key} onClick={()=>select(key)}>{label}</button>)}</div>
      <select aria-label="选择节点" value="" onChange={e=>pick(e.target.value)}>
        <option value="" disabled>{a?'选择对照节点':'选择节点'}</option>
        {hits.map(({node})=><option key={node.id} value={node.id}>{node.alias} · {node.id}</option>)}
      </select>
      <select aria-label="展开团队" value="" onChange={e=>open(e.target.value)}><option value="" disabled>展开团队</option>
        {teams.map(t=><option key={t.key} value={t.key}>{t.parent && `${t.parent} / `}{t.name} {t.count}</option>)}</select>
      <button onClick={()=>{pose.current={...home};stillUntil.current=performance.now()+3000}}>复位视角</button>
      <output>{active?`匹配 ${hits.length} / ${stars.length}`:`${stars.length} 个节点`}</output>
    </header>
    <div className={s.space}>
      <canvas ref={canvas} aria-label={`全网 ${stars.length} 个节点`}
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,y:e.clientY,...pose.current,moved:false}}}
        onPointerMove={e=>{
          const d=drag.current;
          if(!d){const n=hit(projected.current,e.nativeEvent.offsetX,e.nativeEvent.offsetY)?.node;
            e.currentTarget.title=n?`${n.alias} · ${n.path || n.id}`:'';return;}
          const dx=e.clientX-d.x,dy=e.clientY-d.y;
          if(Math.hypot(dx,dy)>3)d.moved=true;
          if(d.moved){pose.current.yaw=d.yaw+dx*.006;pose.current.pitch=d.pitch-dy*.006;}
        }} onPointerCancel={()=>{drag.current=null}} onPointerUp={e=>{
          const d=drag.current;drag.current=null;
          const p=hit(projected.current,e.nativeEvent.offsetX,e.nativeEvent.offsetY);
          if(d && !d.moved && p)pick(p.node.id);
        }}/>
      {teams.map(t=><button key={t.key} data-team={t.key} style={{borderColor:t.rank===2?'#475e80':palette[t.tint%palette.length]}}
        onMouseEnter={()=>highlight(t.key)} onMouseLeave={()=>highlight('')} onClick={()=>open(t.key)}>
        {t.parent && <small>{t.parent}</small>}{t.name} <b>{t.count}</b></button>)}
    </div>
    <footer>{warning || (!stars.length?'暂无可见节点':'拖动旋转 · 滚轮缩放 · 点击星点查看往来 · 光弧为近 15 分钟任务')}</footer>
    </div>
    {a && <StarDetails key={JSON.stringify([a,b])} a={positions.get(a)!.node} b={positions.get(b)?.node} nodes={nodes}
      records={history} reverse={pair.reverse} swap={()=>setPair({...pair,reverse:!pair.reverse})} pick={pick} clear={clear} />}
  </div>;
}
