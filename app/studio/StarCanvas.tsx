'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {relations,type Exchange} from './star-data';
import {StarDetails} from './StarDetails';
import {satellitePosition,discPosition,hit,home,matchesStar,pitchLimit,starMap,visibleFlows,zoomLimit,type LiveFlow,type StarFilter,type StarNode} from './star-map';
import {routeFlow,type Box,type DrawnFlow} from './star-screen';
import s from './stars.module.css';
import {drawLens,ease,mix} from './star-lens';

const colors:Record<string,string>={idle:'#f1f6ff',working:'#32dfa3',blocked:'#ffcd73',error:'#ff587b'};
const filters=[['all','全部'],['working','工作中'],['error','异常']] as const;
export type StarView={query:string;filter:StarFilter;a:string;b:string;reverse:boolean;pose?:typeof home;lens?:string};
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
    if(id!==a && (pose.current.zoom<=1 || positions.get(id)?.team!==lens.current))locate();
    if(id===a) clear();
    else setPair({a:a || id,b:a && id!==b?id:'',reverse:false});
  }
  const pose=useRef({...(initial?.pose ?? home)});
  const lens=useRef(initial?.lens ?? '');
  const goal=useRef(initial?.pose?.zoom ?? 1);
  const pending=useRef<number|undefined>(undefined);
  useEffect(()=>()=>window.clearTimeout(pending.current),[]);
  function magnify(value:number,x:number,y:number,key?:string){
    window.clearTimeout(pending.current);
    spin(false);flight.current=null;
    if(value>1 && (key || goal.current<=1 || !lens.current)){
      const rect=canvas.current!.getBoundingClientRect();
      let best=Infinity;
      for(const t of teams){
        const p=discPosition(t.slot,pose.current,rect.width,rect.height);
        const d=Math.hypot(x-rect.left-p.x,y-rect.top-p.y);
        if(d<best){best=d;lens.current=t.key}
      }
      if(key)lens.current=key;
      highlight('');
    }
    goal.current=zoomLimit(value);
  }
  const [spinning,spin]=useState(!initial);
  const flight=useRef<{start:number;from:typeof home;zoom:number}|null>(null);
  function locate(zoom=.84){
    spin(false);goal.current=zoom;
    flight.current={start:performance.now(),from:{...pose.current},zoom};
  }
  const pointers=useRef(new Map<number,{x:number;y:number}>());
  const pinch=useRef(0);
  const distance=()=>{
    const [p,q]=pointers.current.values();
    return p && q?Math.max(1,Math.hypot(p.x-q.x,p.y-q.y)):0;
  };
  const canvas=useRef<HTMLCanvasElement>(null);
  const drag=useRef<{x:number;y:number;yaw:number;pitch:number;moved:boolean}|null>(null);
  function interrupt(rotate=false){
    spin(rotate);flight.current=null;
  }
  function turn(yaw:number,pitch:number){
    pose.current={...pose.current,yaw,pitch:pitchLimit(pitch)};
  }
  const projected=useRef<Array<{x:number;y:number;z:number;r:number;node:StarNode}>>([]);
  const open=(key:string)=>onTeam(key,{query,filter,a,b,reverse:pair.reverse,pose:{...pose.current},lens:lens.current});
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
    const heading=box.querySelector<HTMLButtonElement>('[data-heading]')!;
    const badge=box.querySelector('svg')!,level=box.querySelector('[data-level]')!;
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
      magnify(goal.current*Math.exp(-e.deltaY*(e.ctrlKey?.01:e.deltaMode?.016:.001)),e.clientX,e.clientY);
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
      if(!moving){
        const delta=goal.current-pose.current.zoom;
        pose.current.zoom+=reduce.matches || Math.abs(delta)<.001?delta:delta*(1-Math.exp(-dt/88));
      }
      const depth=pose.current.zoom;
      const team=depth>1?teams.find(t=>t.key===lens.current):undefined;
      const fade=team?ease((depth-1)/.46):0;
      const view={...pose.current,zoom:Math.min(1,depth)};
      const project=(star:typeof stars[number])=>satellitePosition(star,view,w,h);
      const caption=`${team?'部门':'全景'} ${depth.toFixed(1)}×`;
      if(level.textContent!==caption)level.textContent=caption;
      badge.style.opacity=String(1-fade);
      heading.hidden=!team || depth<1.42;
      ctx.clearRect(0,0,w,h);
      const occupied:Box[]=[];
      const scale=Math.min(w/1200,h/650),zoom=view.zoom;
      const targets=[focus || undefined,positions.get(a),positions.get(b)].flatMap(t=>t?[{...project(t),node:t.node}]:[]);
      teams.forEach((t,i)=>{
        const {x,y,k}=discPosition(t.slot,view,w,h);
        labels[i].style.opacity=String(1-fade);
        labels[i].inert=fade>.1;
        const size=k*t.slot.scale*scale;
        if(!t.dust){
          ctx.save();ctx.translate(x,y);ctx.transform(1,.085*Math.sin(i*2.38+.5),0,.59+.12*(home.pitch-view.pitch),0,0);
          for(let b=0;b<t.rings;b++){
            ctx.beginPath();ctx.arc(0,0,(t.radius-14*b)*size,0,Math.PI*2);
            ctx.strokeStyle='#76baff35';ctx.lineWidth=1;ctx.stroke();
          }
          ctx.restore();
        }
        occupied.push({x,y,halfW:t.width*size/2,halfH:t.height*size/2});
        labels[i].style.transform=`translate(${x}px,${y}px) translate(-50%,-50%) scale(${size})`;
      });
      // Structural rays connect the network emblem to the canopy; only observed tasks get moving tails.
      for(const core of teams.filter(t=>!t.dust).sort((a,b)=>a.slot.y-b.slot.y).slice(0,4)){
        const {x,y}=discPosition(core.slot,view,w,h),offset=x/w-.5;
        const cx=w*(.5+offset*.62),cy=h*.10;
        ctx.beginPath();ctx.moveTo(w/2,h*.085);ctx.quadraticCurveTo(cx,cy,x,y);
        ctx.strokeStyle=offset<0?'#ffce7c8a':'#6dabfc88';ctx.lineWidth=1;ctx.stroke();
        if(Math.abs(offset)>.2){
          const t=reduce.matches?.66:.52+.19*Math.sin(time/1200+offset),u=1-t;
          const px=u*u*w/2+2*u*t*cx+t*t*x,py=u*u*h*.085+2*u*t*cy+t*t*y;
          dot(px,py,7*scale,offset<0?'#ffcc6640':'#67dbff40');
          dot(px,py,3*scale,offset<0?'#ffcf75':'#84e5ff');
        }
      }
      owners.forEach((_,i)=>{
        const theta=((i+.5)/owners.length-.5)*1.26;
        const x=w*(.5+zoom*.33*Math.sin(theta)),y=h*(.916+.036*Math.cos(theta));
        const r=14*scale*zoom;
        dot(x,y,r,'#102752');ctx.strokeStyle='#88aeebad';ctx.stroke();
        dot(x,y-r*.24,r*.26,'#c0d5f3');
        ctx.beginPath();ctx.ellipse(x,y+r*.44,r*.52,r*.35,0,Math.PI,2*Math.PI);ctx.fill();
        occupied.push({x,y,halfW:r,halfH:r});
      });
      const accepted:DrawnFlow[]=[];
      const endpoints=new Map<string,ReturnType<typeof project>>();
      for(const star of stars)endpoints.set(star.node.id,project(star));
      // At network scale a task behind a disc can leave from the facing rim of its own system.
      const systems=new Map(teams.map(t=>[t.key,t]));
      function port(id:string,towards:string){
        const t=systems.get(positions.get(id)!.team)!,other=systems.get(positions.get(towards)!.team)!;
        const p=discPosition(t.slot,view,w,h),q=discPosition(other.slot,view,w,h);
        const angle=Math.atan2((q.y-p.y)/.59,q.x-p.x),r=t.radius*p.k*t.slot.scale*scale+10;
        return {...p,x:p.x+r*Math.cos(angle),y:p.y+.59*r*Math.sin(angle)};
      }
      for(const link of links){
        let from=endpoints.get(link.from),to=endpoints.get(link.to);
        if(!from || !to)continue;
        let path=routeFlow(from,to,p=>p,occupied,accepted,{width:w,height:h});
        if(!path && !a && positions.get(link.from)?.team!==positions.get(link.to)?.team){
          from=port(link.from,link.to);to=port(link.to,link.from);
          path=routeFlow(from,to,p=>p,occupied,accepted,{width:w,height:h});
        }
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
      const all=stars.map(star=>{
        const p=endpoints.get(star.node.id)!,node=star.node,selected=node.id===a || node.id===b;
        const lit=active?matches.has(star):!a || near.has(node.id);
        return {...p,node,selected,lit,team:star.team,band:star.band,dust:star.dust,r:star.dust?1.65*scale:3.35*p.k};
      });
      const points=all.filter(p=>p.team!==team?.key).sort((p,q)=>p.z-q.z);
      projected.current=points;
      for(const p of points){
        const {x,y,r,node,selected,lit}=p;
        const color=colors[node.status ?? ''] || '#b4c5e2';
        ctx.globalAlpha=selected?1:!lit?.14:p.dust && !active && !near.has(node.id)?.18+p.band*.025:Math.min(1,.98+p.z/5200-p.band*.03);
        dot(x,y,r,color);
        if(selected || (active && lit && hits.length<=5)){
          ctx.strokeStyle='white';ctx.beginPath();ctx.arc(x,y,r+4,0,Math.PI*2);ctx.stroke();
          if(selected){ctx.fillStyle='white';ctx.font='bold 16px sans-serif';ctx.fillText(node.id===a?'A':'B',x+9,y-7);}
        }
      }
      ctx.globalAlpha=1;
      if(team){
        const members=all.filter(p=>p.team===team.key);
        const online=members.filter(p=>['working','idle','blocked','online'].includes(p.node.status ?? '')).length;
        const title=`${team.name} · 在线 ${online} / ${members.length}  ›`;
        if(heading.textContent!==title)heading.textContent=title;
        const origin=discPosition(team.slot,view,w,h),travel=ease((depth-1)/.76);
        const growth=.68*travel+.32*ease((depth-1.7)/1.2);
        const field={x:mix(origin.x,w/2,travel),y:mix(origin.y,h*.51,travel),
          rx:mix(team.width*scale/2,w*.48,growth),ry:mix(team.height*scale/2,h*.47,growth)};
        heading.style.left=`${field.x}px`;heading.style.top=`${field.y-field.ry+4}px`;
        heading.style.opacity=String(ease((depth-1.42)/.22));
        ctx.fillStyle=`rgba(3,12,32,${fade*(.62+.26*ease(depth-1.5))})`;ctx.fillRect(0,0,w,h);
        projected.current=drawLens(ctx,field,members,depth,a?edges:records,colors,a);
        return;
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
          interrupt();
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
            const [p,q]=pointers.current.values();
            magnify(goal.current*next/pinch.current,(p.x+q.x)/2,(p.y+q.y)/2);
            pinch.current=next;return;
          }
          const dx=e.clientX-d.x,dy=e.clientY-d.y;
          if(Math.hypot(dx,dy)>3)d.moved=true;
          if(d.moved)turn(d.yaw+dx*.006,d.pitch-dy*.006);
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
        onMouseEnter={()=>highlight(t.key)} onMouseLeave={()=>highlight('')} onClick={e=>{
          window.clearTimeout(pending.current);
          if(e.detail===0)open(t.key);
          else if(e.detail===1)pending.current=window.setTimeout(()=>open(t.key),310);
        }} onDoubleClick={e=>magnify(2.4,e.clientX,e.clientY,t.key)}>
        <span>{t.name} <b>{t.count}</b></span></button>)}
      <button data-heading hidden className={s.heading} onClick={()=>open(lens.current)}/>
      <div className={s.tools}>
        <small data-level/>
        <button aria-label={spinning?'暂停自旋':'恢复自旋'} onClick={()=>interrupt(!spinning)}>{spinning?'Ⅱ':'▷'}</button>
        <button aria-label="复位视角" title="复位视角" onClick={()=>locate(1)}>⟳</button>
      </div>
    </div>
    <footer>{warning || (!stars.length?'暂无可见节点':'拖动旋转 · 滚轮缩放 / 双击部门特写 · 点击星点查看往来 · 光弧为近 15 分钟任务')}</footer>
    </div>
    {a && <StarDetails key={JSON.stringify([a,b])} a={positions.get(a)!.node} b={positions.get(b)?.node} nodes={nodes}
      records={history} reverse={pair.reverse} swap={()=>setPair({...pair,reverse:!pair.reverse})} pick={pick} clear={clear} />}
  </div>;
}
