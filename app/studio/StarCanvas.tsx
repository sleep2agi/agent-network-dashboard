'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {relations,type Exchange} from './star-data';
import {StarDetails} from './StarDetails';
import {camera,hit,home,matchesStar,pitchLimit,starMap,visibleFlows,zoomLimit,type LiveFlow,type StarFilter,type StarNode} from './star-map';
import {placeLabel,routeFlow,type Box,type DrawnFlow} from './star-screen';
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
    if(id!==a)locate();
    if(id===a) clear();
    else setPair({a:a || id,b:a && id!==b?id:'',reverse:false});
  }
  const pose=useRef({...(initial?.pose ?? home)});
  const [spinning,spin]=useState(!initial);
  const flight=useRef<{start:number;from:typeof home;zoom:number}|null>(null);
  function locate(){
    spin(false);
    flight.current={start:performance.now(),from:{...pose.current},zoom:.84};
  }
  const pointers=useRef(new Map<number,{x:number;y:number}>());
  const pinch=useRef(0);
  const distance=()=>{
    const [p,q]=pointers.current.values();
    return p && q?Math.max(1,Math.hypot(p.x-q.x,p.y-q.y)):0;
  };
  const cores=useRef<Array<{x:number;y:number;z:number;r:number;key:string;name:string}>>([]);
  const canvas=useRef<HTMLCanvasElement>(null);
  const drag=useRef<{x:number;y:number;yaw:number;pitch:number;moved:boolean}|null>(null);
  const projected=useRef<Array<{x:number;y:number;z:number;r:number;node:StarNode}>>([]);
  const open=(key:string)=>onTeam(key,{query,filter,a,b,reverse:pair.reverse,pose:{...pose.current}});
  const {edges,records:history}=relations(records,a,b);
  const near=new Set([a,b,...edges.flatMap(e=>[e.from,e.to])]);
  const active=!!hover || !!query.trim() || filter!=='all';
  const hits=stars.filter(star=>(!hover || hover===star.team) && matchesStar(star.node,query,filter));
  const matches=new Set(hits);
  const exact=query.trim().toLowerCase();
  const focus=exact && (hits.find(s=>s.node.id.toLowerCase()===exact || s.node.alias.toLowerCase()===exact) ?? (hits.length===1?hits[0]:undefined));
  const links=a?edges:live?visibleFlows(networkId,new Set(positions.keys()),live.events,live.now):
    records.filter(e=>positions.get(e.from)?.team!==positions.get(e.to)?.team).slice(0,3);

  useEffect(()=>{
    const el=canvas.current!,ctx=el.getContext('2d')!,box=el.parentElement!;
    const labels=Array.from(box.querySelectorAll('button'));
    const sizes=labels.map(l=>({width:l.offsetWidth,height:l.offsetHeight}));
    const measure=new ResizeObserver(()=>labels.forEach((l,i)=>{sizes[i]={width:l.offsetWidth,height:l.offsetHeight}}));
    labels.forEach(l=>measure.observe(l));
    const fit=()=>{
      const top=box.getBoundingClientRect().top;
      box.style.setProperty('--available',`${window.innerHeight-top-108}px`);
    };
    const toolbar=new ResizeObserver(fit);
    toolbar.observe(box.previousElementSibling!);
    window.addEventListener('resize',fit);
    fit();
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
      spin(false);flight.current=null;
      pose.current.zoom=zoomLimit(pose.current.zoom*Math.exp(-e.deltaY*.001));
    }
    box.addEventListener('wheel',wheel,{passive:false});
    function dot(x:number,y:number,r:number,color:string){
      ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    }
    function draw(time:number){
      frame=requestAnimationFrame(draw);
      const dt=Math.min(50,time-last);last=time;
      if(!w || !h || document.hidden)return;
      const moving=flight.current;
      if(moving){
        const t=reduce.matches?1:Math.min(1,Math.max(0,(time-moving.start)/320));
        const f=(1-t)**3,from=moving.from;
        pose.current={yaw:home.yaw+f*Math.atan2(Math.sin(from.yaw-home.yaw),Math.cos(from.yaw-home.yaw)),
          pitch:home.pitch+f*(from.pitch-home.pitch),zoom:moving.zoom+f*(from.zoom-moving.zoom)};
        if(t===1)flight.current=null;
      }else if(spinning && !reduce.matches && !drag.current && !box.matches(':hover, :focus-within') && !hover){
        const next=phase+dt*.00022;
        pose.current.yaw+=.14*(Math.sin(next)-Math.sin(phase));phase=next;
      }
      const project=camera(pose.current,w,h);
      ctx.clearRect(0,0,w,h);
      const occupied:Box[]=[];
      const centers=teams.map(t=>({...project(t),key:t.key,name:t.name,r:22}));
      cores.current=[...centers].sort((p,q)=>p.z-q.z);
      const targets=[focus || undefined,positions.get(a),positions.get(b)].flatMap(t=>t?[{...project(t),node:t.node}]:[]);
      const protectedPoints=[...centers,...targets];
      const start=positions.get(links[0]?.from),end=positions.get(links[0]?.to);
      const channel=start && end?routeFlow(start,end,project,[]):undefined;
      teams.forEach((t,i)=>{
        const {x,y,k}=centers[i],label=labels[i];
        if(t.rank!==2){
          const r=(55+Math.sqrt(t.count)*12)*k*Math.min(1,w/950);
          ctx.drawImage(halos[t.tint%halos.length],x-r,y-r,r*2,r*2);
        }
        const rect=placeLabel(centers[i],sizes[i].width,sizes[i].height,w,h,occupied,protectedPoints,channel);
        label.style.visibility=rect?'visible':'hidden';
        if(rect){
          occupied.push(rect);
          if(Math.abs(rect.y-y)>rect.halfH+30){
            ctx.strokeStyle='#89bfee88';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(rect.x,rect.y);ctx.stroke();
          }
          label.style.transform=`translate(${rect.x}px,${rect.y}px) translate(-50%,-50%)`;
        }
      });
      const accepted:DrawnFlow[]=[];
      for(const link of links){
        const from=positions.get(link.from),to=positions.get(link.to);
        if(!from || !to)continue;
        const path=routeFlow(from,to,project,occupied,accepted);
        if(!path)continue;
        accepted.push({from,to,path});
        ctx.beginPath();ctx.strokeStyle='#75e4ffac';ctx.lineWidth=1.6;
        for(const p of path)ctx.lineTo(p.x,p.y);
        ctx.stroke();
        const t=reduce.matches?.55:(time%2400)/2400;
        for(let i=0;i<10;i++){
          const index=Math.max(0,t-i*.009)*32,j=Math.floor(index),f=index-j;
          const p=path[j],q=path[j+1];
          dot(p.x+(q.x-p.x)*f,p.y+(q.y-p.y)*f,3-i*.28,i?'#76efff':'white');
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
      for(const core of cores.current){
        const color=core.key.startsWith('team:')?'#5cdfff':'#849abc';
        dot(core.x,core.y,10,color+'47');dot(core.x,core.y,7,color);dot(core.x,core.y,4,'white');
      }
      for(const target of targets){
        const {x,y,node}=target;
        ctx.font='bold 13px sans-serif';
        const width=Math.min(w-16,ctx.measureText(node.alias).width+16);
        const left=Math.max(8,Math.min(w-width-8,x-width/2));
        const top=y<54?y+14:y-38;
        ctx.fillStyle='#061733';ctx.fillRect(left,top,width,23);
        ctx.fillStyle='#acf8ff';ctx.fillText(node.alias,left+8,top+16,width-16);
      }
    }
    frame=requestAnimationFrame(draw);
    return ()=>{cancelAnimationFrame(frame);resize.disconnect();measure.disconnect();toolbar.disconnect();window.removeEventListener('resize',fit);box.removeEventListener('wheel',wheel)};
  });

  return <div className={s.overview} data-picked={!!a}><div className={s.map} role="region" aria-label="全网星图">
    <header><strong>全网总览</strong>
      <input type="search" aria-label="搜索节点" placeholder="搜索节点 / 团队" value={query} onChange={e=>{search(e.target.value);if(e.target.value.trim())locate()}} />
      <div role="group" aria-label="节点状态">{filters.map(([key,label])=><button key={key} aria-pressed={filter===key} onClick={()=>{spin(false);select(key)}}>{label}</button>)}</div>
      <select aria-label="选择节点" value="" onChange={e=>pick(e.target.value)}>
        <option value="" disabled>{a?'选择对照节点':'选择节点'}</option>
        {hits.map(({node})=><option key={node.id} value={node.id}>{node.alias} · {node.id}</option>)}
      </select>
      <select aria-label="展开团队" value="" onChange={e=>open(e.target.value)}><option value="" disabled>展开团队</option>
        {teams.map(t=><option key={t.key} value={t.key}>{t.parent && `${t.parent} / `}{t.name} {t.count}</option>)}</select>
      <button onClick={()=>{spin(false);flight.current=null;pose.current={...home}}}>复位视角</button>
      <button onClick={()=>{flight.current=null;spin(!spinning)}}>{spinning?'暂停自旋':'恢复自旋'}</button>
      <output>{active?`匹配 ${hits.length} / ${stars.length}`:`${stars.length} 个节点`}</output>
    </header>
    <div className={s.space}>
      <canvas ref={canvas} aria-label={`全网 ${stars.length} 个节点`}
        onPointerDown={e=>{
          spin(false);flight.current=null;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
          pinch.current=distance();
          drag.current={x:e.clientX,y:e.clientY,...pose.current,moved:pointers.current.size>1};
        }}
        onPointerMove={e=>{
          const d=drag.current;
          if(!d){const {offsetX:x,offsetY:y}=e.nativeEvent,n=hit(projected.current,x,y)?.node;
            e.currentTarget.title=hit(cores.current,x,y)?.name ?? (n?`${n.alias} · ${n.path || n.id}`:'');return;}
          pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
          if(pinch.current){
            const next=distance();
            pose.current.zoom=zoomLimit(pose.current.zoom*next/pinch.current);
            pinch.current=next;return;
          }
          const dx=e.clientX-d.x,dy=e.clientY-d.y;
          if(Math.hypot(dx,dy)>3)d.moved=true;
          if(d.moved){pose.current.yaw=d.yaw+dx*.006;pose.current.pitch=pitchLimit(d.pitch-dy*.006);}
        }} onPointerCancel={()=>{pointers.current.clear();drag.current=null}} onPointerUp={e=>{
          const d=drag.current;drag.current=null;pointers.current.delete(e.pointerId);
          if(!d || d.moved)return;
          const {offsetX:x,offsetY:y}=e.nativeEvent;
          const core=hit(cores.current,x,y),p=hit(projected.current,x,y);
          if(core && (!p || Math.hypot(x-core.x,y-core.y)<=10))open(core.key);
          else if(p)pick(p.node.id);
        }}/>
      {teams.map(t=><button key={t.key} data-team={t.key} style={{borderColor:t.rank===2?'#475e80':palette[t.tint%palette.length]}}
        onMouseEnter={()=>highlight(t.key)} onMouseLeave={()=>highlight('')} onClick={()=>open(t.key)}>
        {t.parent && <small>{t.parent} · {t.total}</small>}<span title={t.name}>{t.name}</span><b>{t.count}</b></button>)}
    </div>
    <footer>{warning || (!stars.length?'暂无可见节点':'拖动旋转 · 滚轮缩放 · 点击星点查看往来 · 光弧为近 15 分钟任务')}</footer>
    </div>
    {a && <StarDetails key={JSON.stringify([a,b])} a={positions.get(a)!.node} b={positions.get(b)?.node} nodes={nodes}
      records={history} reverse={pair.reverse} swap={()=>setPair({...pair,reverse:!pair.reverse})} pick={pick} clear={clear} />}
  </div>;
}
