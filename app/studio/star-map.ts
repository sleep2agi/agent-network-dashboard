import { ringPath } from '../lib/legion-3d';

// One authorized network per map. null means explicitly ungrouped; absent means unknown.
export type StarNode = {
  networkId: string; id: string; alias: string; status?: string;
  team?: { id: string; name: string; order?: number; aggregate?: boolean } | null;
  path?: string; ownerId?: string;
};
export type StarFilter = 'all' | 'working' | 'error';
export type LiveFlow = { networkId: string; id: string; from: string; to: string; kind: 'task' | 'reply'; at: number };

const compare = (a = '', b = '') => a < b ? -1 : a > b ? 1 : 0;
const teamKey = (n: StarNode) => n.team ? `team:${n.team.id}` : n.team === null ? 'ungrouped' : 'unknown';

// Orthographic limit of the Legion camera. Resample the projected ellipse, not its angle.
function orbit(radius: number) {
  const points = ringPath(radius, 0, {yaw: Math.PI, pitch: Math.asin(0.7), dist: 1e9, focal: 1e9, cy: 598}, {width:1600,height:1000}, 720);
  const arc = [0];
  for (let i=1; i<points.length; i++) {
    arc.push(arc[i-1]+Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y));
  }
  return (fraction: number) => {
    const target = fraction * arc[arc.length-1];
    let lo=0, hi=arc.length-1;
    while (hi-lo>1) {
      const mid=(lo+hi)>>1;
      if (arc[mid]<target) lo=mid; else hi=mid;
    }
    const t=(target-arc[lo])/(arc[hi]-arc[lo]);
    return {x:points[lo].x*(1-t)+points[hi].x*t, y:points[lo].y*(1-t)+points[hi].y*t};
  };
}
const rings = [364,393,422,451,480].map(orbit);
const weights = [88,95,101,108,115];

export function starMap(networkId: string, nodes: readonly StarNode[]) {
  const unique = new Map(nodes.filter(n=>n.networkId===networkId && n.id).map(n=>[n.id,n]));
  const groups = new Map<string,StarNode[]>();
  for (const node of unique.values()) {
    const key=teamKey(node);
    const group=groups.get(key) ?? [];
    group.push(node);
    groups.set(key,group);
  }
  const teams=Array.from(groups,([key,members])=>{
    const team=members[0].team;
    const muted=!team || members.length===1;
    return {key, name:team?.name ?? (team===null?'未分组':'归属未知'), count:members.length,
      rank:muted ? 2 : team.aggregate ? 1 : 0, order:team?.order ?? 0};
  }).sort((a,b)=>a.rank-b.rank || a.order-b.order || b.count-a.count || compare(a.key,b.key));
  const sorted=teams.flatMap(t=>groups.get(t.key)!.sort((a,b)=>compare(a.path,b.path)||compare(a.ownerId,b.ownerId)||compare(a.id,b.id)));
  // Merge five evenly spaced sequences. Each contiguous team gets a sector on all rings.
  const total=weights.reduce((a,b)=>a+b,0);
  let cumulative=0, used=0;
  const slots=weights.flatMap((weight,ring)=>{
    cumulative+=weight;
    const end=Math.round(sorted.length*cumulative/total), count=end-used;
    used=end;
    return Array.from({length:count},(_,i)=>({ring, fraction:(i+0.5)/count}));
  }).sort((a,b)=>a.fraction-b.fraction || a.ring-b.ring);
  const stars=slots.map(({ring,fraction},i)=>({node:sorted[i],team:teamKey(sorted[i]),ring,...rings[ring](fraction)}));
  return {stars,teams,radius:Math.min(5, 2600/Math.max(1,stars.length))};
}

export function matchesStar(node: StarNode, query: string, filter: StarFilter) {
  const q=query.trim().toLowerCase();
  return (filter==='all' || node.status===filter) && (!q || [node.alias,node.id,node.path,node.team?.name].some(s=>s?.toLowerCase().includes(q)));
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
