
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
export const zoomLimit=(n:number)=>Math.max(.6,Math.min(2.5,n));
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
// The five bands share a tide, with independent local spacing and altitude.
// Allocate seats before applying live state so status changes never move a node.
function orbit(count:number){
  const weights=[88,95,101,108,115];
  let used=0,sum=0;
  return weights.flatMap((weight,band)=>{
    sum+=weight;
    const end=Math.round(count*sum/507),n=end-used;
    used=end;
    return Array.from({length:n},(_,i)=>{
      const fraction=(i+.5+band*.13)/n,phase=fraction*2*Math.PI;
      const angle=phase+.023*Math.sin(phase*4+band*.35)+.0025*Math.sin(17*i+band);
      const r=440+band*25+10*Math.sin(3*angle+.45)+6*Math.cos(7*angle)+2*Math.sin(i*2.17+band);
      return {fraction,band,x:r*Math.cos(angle),z:r*Math.sin(angle),y:1.5*Math.sin(5*angle+band)+.55*Math.cos(i*4.7)};
    });
  }).sort((a,b)=>a.fraction-b.fraction);
}

// Stagger rows inside the stage; larger departments get the central seats.
function seats(count:number){
  const cols=Math.max(1,Math.ceil(Math.sqrt(count*1.45))),rows=Math.ceil(count/cols);
  const lengths=Array.from({length:rows},()=>cols);
  for(let i=0;i<rows*cols-count;i++)lengths[i%2?rows-1:0]--;
  const scale=Math.min(1,5/cols,4/Math.max(1,rows));
  return lengths.flatMap((n,row)=>Array.from({length:n},(_,i)=>{
    const x=((i-(n-1)/2)*146+Math.sin(row*3.8)*17)*scale;
    const y=((row-(rows-1)/2)*69-9+Math.sin(i*2.3+row)*6)*scale;
    return {x,y,scale,priority:x*x+4*y*y};
  })).sort((a,b)=>a.priority-b.priority);
}

// Keep the type upright on a shallow, camera-facing shelf while the outer field rotates freely.
export function discPosition(slot:{x:number;y:number},pose:typeof home,w:number,h:number){
  const angle=.22*Math.sin(pose.yaw),s=Math.sin(angle),c=Math.cos(angle);
  const depth=slot.y*2*c-slot.x*s;
  const k=pose.zoom*focal/(focal-depth);
  return {x:w*(.5+(slot.x*c+slot.y*2*s)*k/1200),
    y:h*(horizon+depth*.5*k*(1+(home.pitch-pose.pitch)*.38)/650),z:depth,k};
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
  const slots=seats(list.length);
  const teams=list.map((t,i)=>{
    const tier=t.rank===2?1:t.count>=30?3:t.count>=12?2:0;
    const wide=Array.from(t.name).length>6;
    return {...t,slot:slots[i],width:wide?138:108+tier*10,height:wide?56:43+tier*5};
  });
  const sorted=teams.flatMap(t=>groups.get(t.key)!.sort((a,b)=>compare(a.path,b.path)||compare(a.ownerId,b.ownerId)||compare(a.id,b.id)));
  const stars=orbit(sorted.length).map((p,i)=>({...p,node:sorted[i],team:teamKey(sorted[i])}));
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
