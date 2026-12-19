'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {relations,type Exchange} from './star-data';
import {StarDetails} from './StarDetails';
import {camera,discPosition,horizon,hit,home,matchesStar,pitchLimit,starMap,visibleFlows,zoomLimit,type LiveFlow,type StarFilter,type StarNode} from './star-map';
import {routeFlow,type Box,type DrawnFlow} from './star-screen';
import s from './stars.module.css';

const colors:Record<string,string>={idle:'#f1f6ff',working:'#32dfa3',blocked:'#ffcd73',error:'#ff587b'};
const filters=[['all','全部'],['working','工作中'],['error','异常']] as const;
export type StarView={query:string;filter:StarFilter;a:string;b:string;reverse:boolean;pose?:typeof home};
export type Overview={initial?:StarView;onTeam:(key:string,view:StarView)=>void;networkId:string;nodes:readonly StarNode[];
  live?:{events:readonly LiveFlow[];now:number}};

export function StarCanvas({networkId,nodes,live,initial,onTeam,records,warning}:Overview & {records:Exchange[];warning:string}) {
  const [query,search]=useState(initial?.query ?? '');
  const [filter,select]=useState<StarFilter>(initial?.filter ?? 'all');
  const [pair,setPair]=useState({a:initial?.a || '',b:initial?.b || '',reverse:initial?.reverse || false});
  const [hover,highlight]=useState('');
  const {stars,teams}=useMemo(()=>starMap(networkId,nodes),[networkId,nodes]);
  const owners=[...new Set(nodes.flatMap(n=>n.networkId===networkId && n.ownerId?[n.ownerId]:[]))].slice(0,9);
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
    const labels=Array.from(box.querySelectorAll<HTMLButtonElement>('[data-team]'));
    const fit=()=>{
      const top=box.getBoundingClientRect().top;
      box.style.setProperty('--available',`${window.innerHeight-top-108}px`);
    };
    const toolbar=new ResizeObserver(fit);
    toolbar.observe(box.previousElementSibling!);
    window.addEventListener('resize',fit);
    fit();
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
      const scale=Math.min(w/1200,h/650),zoom=pose.current.zoom;
      ctx.save();
      ctx.translate(w/2,h*horizon);
      ctx.scale(w/1200*zoom,h/650*zoom);
      for(const [rx,ry] of [[416,181],[395,171]]){
        ctx.beginPath();ctx.ellipse(0,0,rx,ry,0,0,Math.PI*2);
        ctx.fillStyle='#18326b30';ctx.fill();ctx.lineWidth=1;ctx.strokeStyle='#5990ea40';ctx.stroke();
      }
      ctx.restore();
      const targets=[focus || undefined,positions.get(a),positions.get(b)].flatMap(t=>t?[{...project(t),node:t.node}]:[]);
      teams.forEach((t,i)=>{
        const {x,y,k}=discPosition(t.slot,pose.current,w,h);
        const size=k*t.slot.scale*scale;
        occupied.push({x,y,halfW:t.width*size/2,halfH:t.height*size/2});
        labels[i].style.transform=`translate(${x}px,${y}px) translate(-50%,-50%) scale(${size})`;
      });
      // Structural rays connect the network emblem to the canopy; only observed tasks get moving tails.
      for(const offset of [-.32,-.18,0,.18,.32]){
        const angle=pose.current.yaw-Math.PI/2+offset*2.8;
        const {x,y}=project({x:493*Math.cos(angle),y:0,z:493*Math.sin(angle)});
        const cx=w*(.5+offset*.62),cy=h*.10;
        ctx.beginPath();ctx.moveTo(w/2,h*.085);ctx.quadraticCurveTo(cx,cy,x,y);
        ctx.strokeStyle=offset===-.32?'#ffce7ca6':'#6dabfc73';ctx.lineWidth=1;ctx.stroke();
        if(Math.abs(offset)>.2){
          const t=offset<0?.66:.76,u=1-t;
          const px=u*u*w/2+2*u*t*cx+t*t*x,py=u*u*h*.085+2*u*t*cy+t*t*y;
          dot(px,py,7*scale,offset<0?'#ffcc6640':'#67dbff40');
          dot(px,py,3*scale,offset<0?'#ffcf75':'#84e5ff');
        }
      }
      owners.forEach((_,i)=>{
        const theta=((i+.5)/owners.length-.5)*1.26;
        const x=w*(.5+zoom*.33*Math.sin(theta)),y=h*(horizon+zoom*(.18+.094*Math.cos(theta)));
        const r=14*scale*zoom;
        dot(x,y,r,'#102752');ctx.strokeStyle='#88aeebad';ctx.stroke();
        dot(x,y-r*.24,r*.26,'#c0d5f3');
        ctx.beginPath();ctx.ellipse(x,y+r*.44,r*.52,r*.35,0,Math.PI,2*Math.PI);ctx.fill();
        occupied.push({x,y,halfW:r,halfH:r});
      });
      const accepted:DrawnFlow[]=[];
      for(const link of links){
        const from=positions.get(link.from),to=positions.get(link.to);
        if(!from || !to)continue;
        const path=routeFlow(from,to,project,occupied,accepted,{width:w,height:h});
        if(!path)continue;
        accepted.push({from,to,path});
        const tone=accepted.length%2?'#ffd47c':'#67dfff';
        ctx.beginPath();ctx.strokeStyle=tone+'bc';ctx.lineWidth=1.45;
        for(const p of path)ctx.lineTo(p.x,p.y);
        ctx.stroke();
        const t=reduce.matches?.55:(time%2400)/2400;
        for(let i=0;i<10;i++){
          const index=Math.max(0,t-i*.009)*32,j=Math.floor(index),f=index-j;
          const p=path[j],q=path[j+1];
          dot(p.x+(q.x-p.x)*f,p.y+(q.y-p.y)*f,3-i*.28,i?tone:'white');
        }
      }
      const points=stars.map(star=>{
        const p=project(star),node=star.node,selected=node.id===a || node.id===b;
        const lit=active?matches.has(star):!a || near.has(node.id);
        return {...p,node,selected,lit,band:star.band,r:Math.min(3.45,2220/stars.length)*p.k*scale};
      }).sort((p,q)=>p.z-q.z);
      projected.current=points;
      for(const p of points){
        const {x,y,r,node,selected,lit}=p;
        const color=colors[node.status ?? ''] || '#b4c5e2';
        ctx.globalAlpha=selected?1:!lit?.14:Math.min(1,.98+p.z/3900-p.band*.03);
        dot(x,y,r,color);
        if(selected || (active && lit && hits.length<=5)){
          ctx.strokeStyle='white';ctx.beginPath();ctx.arc(x,y,r+4,0,Math.PI*2);ctx.stroke();
          if(selected){ctx.fillStyle='white';ctx.font='bold 16px sans-serif';ctx.fillText(node.id===a?'A':'B',x+9,y-7);}
        }
      }
      ctx.globalAlpha=1;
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
    return ()=>{cancelAnimationFrame(frame);resize.disconnect();toolbar.disconnect();window.removeEventListener('resize',fit);box.removeEventListener('wheel',wheel)};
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
            e.currentTarget.title=n?`${n.alias} · ${n.path || n.id}`:'';return;}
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
          const p=hit(projected.current,x,y);
          if(p)pick(p.node.id);
        }}/>
      <svg className={s.badge} viewBox="0 0 120 120" role="img" aria-label={`ANet · ${stars.length} Agent`}>
        <circle cx="60" cy="60" r="54" fill="#081634" stroke="#547fff" strokeWidth="2"/>
        <circle cx="60" cy="60" r="48" fill="#0b1c40" stroke="#6fa9ff"/>
        <path d="M10 40 A54 54 0 0 1 61 6" stroke="#ffcb68" strokeWidth="3" fill="none"/>
        <path d="M109 37 A54 54 0 0 1 95 101" stroke="#a08aff" strokeWidth="3" fill="none"/>
        <path d="M39 64 49 33 60 64 60 33 78 64 78 33" fill="none" stroke="#69dcff" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round"/>
        <text x="60" y="84" textAnchor="middle" fill="#f3f8ff" fontSize="11" fontWeight="600">ANet · {stars.length} Agent</text>
      </svg>
      {teams.map(t=><button key={t.key} data-team={t.key} data-muted={t.rank===2} title={`${t.parent?`${t.parent} / `:''}${t.name} ${t.count}`}
        style={{width:t.width,height:t.height,fontSize:t.width>130?15:13}}
        onMouseEnter={()=>highlight(t.key)} onMouseLeave={()=>highlight('')} onClick={()=>open(t.key)}>
        <span>{t.name} <b>{t.count}</b></span></button>)}
      <div className={s.tools}>
        <button aria-label={spinning?'暂停自旋':'恢复自旋'} onClick={()=>{flight.current=null;spin(!spinning)}}>{spinning?'Ⅱ':'▷'}</button>
        <button aria-label="复位视角" title="复位视角" onClick={()=>{spin(false);flight.current=null;pose.current={...home}}}>⟳</button>
      </div>
    </div>
    <footer>{warning || (!stars.length?'暂无可见节点':'拖动旋转 · 滚轮缩放 · 点击星点查看往来 · 光弧为近 15 分钟任务')}</footer>
    </div>
    {a && <StarDetails key={JSON.stringify([a,b])} a={positions.get(a)!.node} b={positions.get(b)?.node} nodes={nodes}
      records={history} reverse={pair.reverse} swap={()=>setPair({...pair,reverse:!pair.reverse})} pick={pick} clear={clear} />}
  </div>;
}
