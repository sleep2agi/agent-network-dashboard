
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
export const home={yaw:0,pitch:0,zoom:1};
export function camera({yaw,pitch,zoom}:typeof home,w:number,h:number) {
  const c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch);
  return ({x,y,z}:Point)=>{
    const d=z*c-x*s,depth=d*u+y*v,k=zoom*1800/(1800-depth);
    return {x:w*(.5+(x*c+z*s)*k/1200),y:h*(.5+(y*u-d*v)*k/650),z:depth,k};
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
const noise=(i:number)=>Math.sin(i*42.731+4)*.5+.5;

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
  const count=list.filter(t=>t.rank!==2).length;
  const cols=Math.min(count,Math.ceil(Math.sqrt(count*1.65))),rows=Math.ceil(count/cols);
  // Stagger strata in the opening projection, then unproject each centre at its own depth.
  const slots=Array.from({length:count},(_,i)=>{
    const row=Math.floor(i/cols),n=Math.min(cols,count-row*cols);
    const x=((i%cols+.5)/n-.5)*1000+36*Math.sin(row*4+i*.4);
    const y=((row+.5)/rows-.5)*510+26*Math.sin(i*4.4);
    return {x,y,d:x*x+3*y*y};
  }).sort((a,b)=>a.d-b.d);
  const families=[...new Set(list.map(t=>t.family))];
  const teams=list.map((t,i)=>{
    const z=t.rank===2?-410:Math.cos(i*2.3)*180;
    const slot=slots[i] ?? {x:t.key==='ungrouped'?420:-420,y:277};
    return {...t,tint:families.indexOf(t.family),x:slot.x*(1-z/1800),y:slot.y*(1-z/1800),z};
  });
  const stars=teams.flatMap((team,j)=>groups.get(team.key)!.sort((a,b)=>compare(a.id,b.id)).map((node,i)=>{
    const angle=i*2.4+j, f=noise(i*3+j), far=team.rank===2;
    const radius=far?1:Math.min(112,28+Math.sqrt(team.count)*10)*(.21+.79*Math.sqrt(f));
    const z=team.z+(noise(i+j*7)-.5)*124;
    const x=far?Math.sin(angle)*(510+f*162):team.x+Math.cos(angle)*radius;
    const y=far?Math.cos(angle)*(290+noise(i)*90):team.y+Math.sin(angle)*radius*.63+Math.cos(angle)*radius*Math.sin(j+1)*.29;
    return {node,team:team.key,x,y,z,far,tint:team.tint};
  }));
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
