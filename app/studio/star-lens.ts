import type {StarNode} from './star-map';

export const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
export function ease(x:number){
  const t=Math.min(1,Math.max(0,x));
  return t*t*(3-2*t);
}

// Allocate each row by its available chord, not a rectangular bounding box.
export function seats(count:number,w:number,h:number){
  const rows=Math.max(1,Math.round(Math.sqrt(count*.77)));
  const chords=Array.from({length:rows},(_,i)=>{
    const y=((i+.5)/rows-.5)*1.58;
    return {y,length:Math.sqrt(1-y*y)};
  });
  const total=chords.reduce((s,c)=>s+c.length,0);
  let used=0,sum=0;
  return chords.flatMap(({y,length})=>{
    sum+=length;
    const end=Math.round(count*sum/total),n=end-used;
    used=end;
    const dx=Math.min(152,w*.91*length/n),dy=h*.79/rows;
    return Array.from({length:n},(_,i)=>({x:(i-(n-1)/2)*dx,y:y*h/2,dx,dy}));
  });
}

type Member={x:number;y:number;z:number;r:number;node:StarNode;lit:boolean;selected:boolean};
export function drawLens(ctx:CanvasRenderingContext2D,field:{x:number;y:number;rx:number;ry:number},
  members:Member[],zoom:number,links:readonly {from:string;to:string}[],colors:Record<string,string>,a:string){
  const {x,y,rx,ry}=field,arrive=ease((zoom-1.08)/.52),detail=ease((zoom-1.65)/.48);
  ctx.save();ctx.globalAlpha=ease((zoom-1)/.36);
  const glow=ctx.createRadialGradient(x,y,0,x,y,rx);
  glow.addColorStop(0,'#18396b');glow.addColorStop(.86,'#0b2148');glow.addColorStop(1,'#143869');
  ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);
  ctx.shadowColor='#398fff99';ctx.shadowBlur=24;ctx.fillStyle=glow;ctx.fill();
  ctx.strokeStyle='#76c5ff';ctx.lineWidth=1.3;ctx.stroke();ctx.shadowBlur=0;
  const slots=seats(members.length,rx*2,ry*1.79);
  const points=members.map((m,i)=>{
    const slot=slots[i],r=Math.min(8+detail*5,slot.dx*.32,slot.dy*.28);
    return {...m,x:mix(m.x,x+slot.x,arrive),y:mix(m.y,y+ry*.055+slot.y,arrive),r:mix(m.r,r,arrive),slot};
  });
  const byId=new Map(points.map(p=>[p.node.id,p]));
  ctx.globalAlpha=detail*.65;ctx.strokeStyle='#73d9ff';ctx.lineWidth=1;
  let drawn=0;
  for(const link of links){
    const p=byId.get(link.from),q=byId.get(link.to);
    if(!p || !q || p===q)continue;
    ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.quadraticCurveTo((p.x+q.x)/2,(p.y+q.y)/2-24,q.x,q.y);ctx.stroke();
    if(++drawn===12)break;
  }
  ctx.textAlign='center';ctx.textBaseline='middle';
  for(const {node,x:px,y:py,r,selected,lit,slot} of points){
    const tone=colors[node.status ?? ''] || '#879dc1',active=node.status==='working' || node.status==='error' || selected;
    ctx.globalAlpha=selected || lit?1:.32;
    ctx.beginPath();ctx.arc(px,py,r,0,Math.PI*2);
    ctx.fillStyle=arrive<.5?tone:active?'#174367':'#183869';ctx.fill();
    ctx.strokeStyle=selected?'#ffda78':tone;ctx.lineWidth=active?2:1.25;
    ctx.shadowBlur=active?12:5;ctx.shadowColor=active?tone:'#69adff';ctx.stroke();ctx.shadowBlur=0;
    if(arrive<1 || r<6)continue;
    ctx.fillStyle='#fff';ctx.font=`600 ${Math.round(r*.94)}px sans-serif`;
    ctx.fillText(selected?(node.id===a?'A':'B'):Array.from(node.alias)[0] || '·',px,py,r*1.6);
    if(slot.dy<2*r+19 || slot.dx<36)continue;
    ctx.globalAlpha*=active?ease((zoom-1.6)/.12):detail;
    ctx.font=`${detail>.6?13:11}px sans-serif`;
    const chars=Array.from(node.alias),limit=slot.dx-8;
    let name=node.alias;
    while(chars.length && ctx.measureText(name).width>limit){chars.pop();name=chars.join('')+'…'}
    ctx.fillStyle=active?'#fff':'#c8e2ff';ctx.fillText(name,px,py+r+11,limit);
  }
  ctx.restore();return points;
}
