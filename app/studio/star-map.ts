
// One authorized network per map. null means explicitly ungrouped; absent means unknown.
export type StarNode = {
  networkId: string; id: string; alias: string; status?: string;
  team?: { id: string; name: string; parent?:string; parentId?:string; order?: number; aggregate?: boolean } | null;
  path?: string; ownerId?: string;
};
export type StarFilter = 'all' | 'working' | 'error';
export type LiveFlow = { networkId: string; id: string; from: string; to: string; kind: 'task' | 'reply'; at: number };

const compare = (a = '', b = '') => a < b ? -1 : a > b ? 1 : 0;
const teamKey = (n: StarNode) => n.team ? `team:${n.team.id}` : n.team === null ? 'ungrouped' : 'unknown';

export type Point={x:number;y:number;z:number};
const deg=Math.PI/180, focal=6200;
export const home={yaw:0,pitch:-27*deg,zoom:1};
export const zoomLimit=(n:number)=>Math.max(.75,Math.min(3,n));
export const pitchLimit=(n:number)=>Math.max(-52*deg,Math.min(-20*deg,n));
export const horizon=.555;
export function camera({yaw,pitch,zoom}:typeof home,w:number,h:number) {
  const c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch);
  return ({x,y,z}:Point)=>{
    const d=z*c-x*s,depth=d*u+y*v,k=zoom*focal/(focal-depth);
    return {x:w*(.5+(x*c+z*s)*k/1200),y:h*(horizon+(y*u-d*v)*k/650),z:depth,k};
  };
}
export function hit<T extends Point & {r:number}>(points:T[],x:number,y:number) {
  // Reverse painter order: an occluded point must not steal a click.
  for(let i=points.length-1;i>=0;i--){
    const p=points[i];
    if((p.x-x)**2+(p.y-y)**2<=p.r**2) return p;
  }
}
export function arc(a:Point,b:Point,t:number){
  const bend=t*(1-t);
  return {x:a.x+(b.x-a.x)*t-(b.y-a.y)*bend*.55,
    y:a.y+(b.y-a.y)*t+(b.x-a.x)*bend*.55,z:a.z+(b.z-a.z)*t+480*bend};
}
// Keep a clear notch for the network emblem and reserve the apron for people.
function seats(count:number){
  const cols=Math.max(1,Math.ceil(Math.sqrt(count))),rows=Math.ceil(count/cols);
  const scale=Math.min(1,4/cols,4/Math.max(1,rows));
  return Array.from({length:count},(_,index)=>{
    const row=Math.floor(index/cols),i=index%cols,n=Math.min(cols,count-row*cols);
    const dx=Math.min(272,1080/n),dy=Math.min(175,552/rows);
    const x=(i-(n-1)/2)*dx+(row===0 && rows>=4?Math.sign(i-(n-1)/2)*36:(row%2?1:-1)*51)*scale;
    const y=(row-(rows-1)/2)*dy-46+scale*(13*Math.sin(2*i+row*1.72)+(row===0 && n%2 && i===(n-1)/2?64:0));
    return {x,y,scale,priority:x*x+3*y*y};
  }).sort((a,b)=>a.priority-b.priority);
}

// Keep the type upright on a shallow, camera-facing shelf while the outer field rotates freely.
export function discPosition(slot:{x:number;y:number},pose:typeof home,w:number,h:number){
  const angle=.054*Math.sin(pose.yaw),s=Math.sin(angle),c=Math.cos(angle);
  const depth=slot.y*2*c-slot.x*s;
  const k=pose.zoom*focal/(focal-depth);
  return {x:w*(.5+(slot.x*c+slot.y*2*s)*k/1200),
    y:h*(horizon+depth*.5*k*(1+(home.pitch-pose.pitch)*.11)/650),z:depth,k};
}

type Slot={x:number;y:number;scale:number};
type Satellite=Point & {slot:Slot;dust:boolean;tilt:number};
export function satellitePosition(p:Satellite,pose:typeof home,w:number,h:number){
  if(p.dust)return {x:w*(.5+p.x/1200),y:h*(.5+p.y/650),z:p.z,k:1};
  const core=discPosition(p.slot,pose,w,h),s=Math.sin(pose.yaw),c=Math.cos(pose.yaw);
  const dx=p.x*c+p.z*s,dz=p.z*c-p.x*s;
  const dy=dz*(.59+.12*(home.pitch-pose.pitch))+dx*p.tilt;
  const k=core.k*p.slot.scale*Math.min(w/1200,h/650)/(1-dz/focal);
  return {x:core.x+dx*k,y:core.y+dy*k,z:core.z+dz,k};
}

export function starMap(networkId: string, nodes: readonly StarNode[]) {
  const unique = new Map(nodes.filter(n=>n.networkId===networkId && n.id).map(n=>[n.id,n]));
  const groups = new Map<string,StarNode[]>();
  for (const node of unique.values()) {
    const key=teamKey(node);
    const group=groups.get(key) ?? [];
    group.push(node);
    groups.set(key,group);
  }
  const list=Array.from(groups,([key,members])=>{
    const team=members[0].team;
    const muted=!team;
    return {key,parent:team?.parent,family:team?.parentId ?? team?.id, name:team?.name ?? (team===null?'未分组':'归属未知'), count:members.length,
      rank:muted ? 2 : team.aggregate ? 1 : 0, order:team?.order ?? 0};
  }).sort((a,b)=>a.rank-b.rank || a.order-b.order || b.count-a.count || compare(a.key,b.key));
  const slots=seats(list.filter(t=>t.rank!==2).length);
  const teams=list.map((t,i)=>{
    const dust=t.rank===2,slot=slots[i] ?? {x:t.key==='ungrouped'?-500:500,y:-321,scale:.88};
    const width=dust?124:Math.max(Array.from(t.name).length>5?126:96,96+Math.min(26,t.count));
    const rings=Math.min(3,Math.ceil(t.count/38));
    const radius=width/2+20+14*(rings-1);
    return {...t,slot,width,height:dust?38:Math.round(width*.455),radius,dust,rings};
  });
  let seed=0;
  const stars=teams.flatMap((t,j)=>{
    const members=groups.get(t.key)!.sort((a,b)=>compare(a.path,b.path)||compare(a.ownerId,b.ownerId)||compare(a.id,b.id));
    return members.map((node,i)=>{
      const base={node,team:t.key,slot:t.slot,dust:t.dust,tilt:.085*Math.sin(j*2.38+.5)};
      if(t.dust){
        // Low-discrepancy deep field. Reject the luminous cores and their orbits.
        let x=0,y=0;
        for(let trial=0;trial<128;trial++){
          seed++;
          x=((seed*.754877666)%1-.5)*1170;y=((seed*.569840291)%1-.5)*620;
          if(Math.hypot(x/570,y/310)>.69 && !(Math.abs(x)<68 && y< -208) &&
            teams.every(g=>{
              const c=discPosition(g.slot,home,1200,650),r=(g.dust?72:g.radius)*g.slot.scale*c.k;
              return Math.hypot((x+600-c.x)/(r+32),(y+325-c.y)/(.63*r+25))>1;
            }))break;
        }
        return {...base,x,y,z:-900,band:i%5};
      }
      const band=i%t.rings,n=Math.ceil((t.count-band)/t.rings),r=t.radius-14*band;
      const angle=2*Math.PI*(Math.floor(i/t.rings)+band*.48)/n+j*2.4;
      return {...base,x:r*Math.cos(angle),y:0,z:r*Math.sin(angle),band};
    });
  });
  return {stars,teams};
}

export function matchesStar(node: StarNode, query: string, filter: StarFilter) {
  const q=query.trim().toLowerCase();
  return (filter==='all' || node.status===filter) && (!q || [node.alias,node.id,node.path,node.team?.name ?? (node.team===null?'未分组':'归属未知')].some(s=>s?.toLowerCase().includes(q)));
}

// Only fresh, directed observer events. The parent supplies the live clock, never snapshot edges.
export function visibleFlows(networkId:string, ids:ReadonlySet<string>, events:readonly LiveFlow[], now:number) {
  const seen=new Set<string>();
  const flows: (LiveFlow & {count:number})[]=[];
  for (const e of [...events].sort((a,b)=>b.at-a.at)) {
    if (e.networkId!==networkId || !e.id || !(now>=e.at && now-e.at<2000) || e.from===e.to || !ids.has(e.from) || !ids.has(e.to)) continue;
    const key=`${e.kind}:${e.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const existing=flows.find(f=>f.from===e.from && f.to===e.to && f.kind===e.kind);
    if (existing) existing.count++;
    else if (flows.length<3) flows.push({...e,count:1});
  }
  return flows;
}
