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

export type DrawnFlow={from:Point;to:Point;path:XY[]};

// A shared node may fan out inside its visible core. Equal screen coordinates
// alone do not imply shared identity: distinct nodes can align in perspective.
function intersects(a:XY,b:XY,c:XY,d:XY,shared:XY[]){
  if(Math.max(a.x,b.x)<Math.min(c.x,d.x) || Math.max(c.x,d.x)<Math.min(a.x,b.x) ||
     Math.max(a.y,b.y)<Math.min(c.y,d.y) || Math.max(c.y,d.y)<Math.min(a.y,b.y))return false;
  const x=b.x-a.x,y=b.y-a.y,u=d.x-c.x,v=d.y-c.y;
  const dx=c.x-a.x,dy=c.y-a.y,det=x*v-y*u;
  const outside=(t:number)=>!shared.some(p=>(a.x+t*x-p.x)**2+(a.y+t*y-p.y)**2<=16);
  if(Math.abs(det)>1e-8){
    const t=(dx*v-dy*u)/det,s=(dx*y-dy*x)/det;
    return t>=-1e-8 && t<=1+1e-8 && s>=-1e-8 && s<=1+1e-8 && outside(t);
  }
  if(Math.abs(dx*y-dy*x)>1e-8)return false;
  // Collinear: check the overlap, including a shared endpoint followed by a retrace.
  const len=x*x+y*y,t0=(dx*x+dy*y)/len,t1=t0+(u*x+v*y)/len;
  const lo=Math.max(0,Math.min(t0,t1)),hi=Math.min(1,Math.max(t0,t1));
  return lo<=hi && (outside(lo) || outside(hi) || outside((lo+hi)/2));
}

// Check whole segments, including pulse clearance, rather than just the sampled vertices.
export function routeFlow(from:Point,to:Point,project:(p:Point)=>XY,labels:Box[],accepted:readonly DrawnFlow[]=[],viewport?:{width:number;height:number}){
  const a=project(from),b=project(to),dx=b.x-a.x,dy=b.y-a.y;
  if(dx*dx+dy*dy<64)return;
  const obstacles=accepted.map(edge=>{
    const shared:XY[]=[];
    if(from===edge.from || from===edge.to)shared.push(a);
    if(to===edge.from || to===edge.to)shared.push(b);
    return {path:edge.path,shared};
  });
  for(const bend of [null,.65,-.65,1.25,-1.25,0]){
    const path=[a];
    for(let i=1;i<=32;i++){
      const t=i/32,k=t*(1-t)*(bend ?? 0);
      const p=bend===null?project(arc(from,to,t)):{x:a.x+t*dx-k*dy,y:a.y+t*dy+k*dx};
      const prev=path[i-1];
      if(viewport && (p.x<4 || p.y<4 || p.x>viewport.width-4 || p.y>viewport.height-4))break;
      if((p.x-prev.x)*dx+(p.y-prev.y)*dy<=0)break;
      if(labels.some(r=>Math.min(p.x,prev.x)<=r.x+r.halfW+11 && Math.max(p.x,prev.x)>=r.x-r.halfW-11 &&
        Math.min(p.y,prev.y)<=r.y+r.halfH+11 && Math.max(p.y,prev.y)>=r.y-r.halfH-11))break;
      if(obstacles.some(edge=>edge.path.some((q,j)=>j>0 && intersects(prev,p,edge.path[j-1],q,edge.shared))))break;
      path.push(p);
    }
    if(path.length===33)return path;
  }
}
