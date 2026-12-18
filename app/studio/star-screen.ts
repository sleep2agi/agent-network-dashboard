import {arc,type Point} from './star-map';

type XY={x:number;y:number};
export type Box=XY & {halfW:number;halfH:number};
export function placeLabel(core:XY,width:number,height:number,w:number,h:number,occupied:Box[],cores:XY[],channel:XY[]=[]){
  const halfW=width/2,halfH=height/2;
  if(core.x<0 || core.y<0 || core.x>w || core.y>h || width+16>w)return;
  for(const [dx,dy] of [[0,1],[0,-1],[1,0],[-1,0],[.65,1],[-.65,1],[.65,-1],[-.65,-1],[0,2],[0,-2],[1,2],[-1,2],[1,-2],[-1,-2]]){
    const x=Math.min(w-halfW-8,Math.max(halfW+8,core.x+dx*(halfW+26)));
    const y=Math.abs(dy)===2?(dy>0?h-halfH-8:halfH+8):core.y+dy*(halfH+26);
    if(Math.abs(y-core.y)>Math.max(112,h*.48))continue;
    if(y-halfH<8 || y+halfH>h-8)continue;
    if(occupied.some(p=>Math.abs(x-p.x)<halfW+p.halfW+16 && Math.abs(y-p.y)<halfH+p.halfH+16))continue;
    if(cores.some(p=>Math.abs(x-p.x)<halfW+23 && Math.abs(y-p.y)<halfH+23))continue;
    if(channel.some(p=>Math.abs(x-p.x)<halfW+12 && Math.abs(y-p.y)<halfH+12))continue;
    return {x,y,halfW,halfH};
  }
}

// Check whole segments, including pulse clearance, rather than just the sampled vertices.
export function routeFlow(from:Point,to:Point,project:(p:Point)=>XY,labels:Box[]){
  const a=project(from),b=project(to),dx=b.x-a.x,dy=b.y-a.y;
  if(dx*dx+dy*dy<64)return;
  for(const bend of [null,.65,-.65,1.25,-1.25,0]){
    const path=[a];
    for(let i=1;i<=32;i++){
      const t=i/32,k=t*(1-t)*(bend ?? 0);
      const p=bend===null?project(arc(from,to,t)):{x:a.x+t*dx-k*dy,y:a.y+t*dy+k*dx};
      const prev=path[i-1];
      if((p.x-prev.x)*dx+(p.y-prev.y)*dy<=0)break;
      if(labels.some(r=>Math.min(p.x,prev.x)<=r.x+r.halfW+11 && Math.max(p.x,prev.x)>=r.x-r.halfW-11 &&
        Math.min(p.y,prev.y)<=r.y+r.halfH+11 && Math.max(p.y,prev.y)>=r.y-r.halfH-11))break;
      path.push(p);
    }
    if(path.length===33)return path;
  }
}
