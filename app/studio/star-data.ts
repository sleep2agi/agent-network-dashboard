import { options, type Agent, type Directory, type Status, type Tree } from './source';
import type { StarNode } from './star-map';
import type { Task } from './model';
import { stamp } from './timeline';

export type Member = StarNode & { group:string; label:string; grade?:string };
export function roster(networkId:string, tree:Tree, pages:Directory[], sessions:Status['sessions']) {
  const departments=new Map(tree.departments.map(d=>[d.id,d]));
  const paths=new Map(options(tree.departments).map(d=>[d.id,d]));
  const owners=new Map(tree.members?.map(m=>[m.user_id,m.department_id]));
  const nodes=new Map<string,Member>();
  function add(agent:Agent, ownerId?:string, inherited?:string|null) {
    const id=agent.node_id;
    if (!id || (agent.network_id && agent.network_id!==networkId)) return;
    const dept=agent.department_id===undefined ? inherited : agent.department_id;
    const path=paths.get(dept || '');
    const root=path && departments.get(Array.from(path.ids).at(-1)!);
    const team=root ? {id:root.id,name:root.name} : dept===null ? null : undefined;
    const grade=/^D[1-4](?!\d)/.exec(agent.grade || agent.profile?.grade || '')?.[0];
    nodes.set(id,{networkId,id,alias:agent.alias || id,ownerId,team,path:path?.path,grade,
      group:path?.id || '', label:departments.get(path?.id || '')?.name || (team===null?'未分组':'归属未知')});
  }
  for (const page of pages) {
    for (const p of page.people) for (const agent of p.agents ?? [])
      add(agent,p.user_id,owners.has(p.user_id)?owners.get(p.user_id):p.department?.id);
    for (const agent of page.agents_without_owner ?? []) add(agent);
  }
  for (const session of sessions) {
    const id=session.node_id;
    if (!id || (session.network_id && session.network_id!==networkId)) continue;
    if (!nodes.has(id)) add({...session,node_id:id});
    const member=nodes.get(id)!;
    member.alias=session.alias || member.alias;
    member.status=session.status;
  }
  // Count occupied first-level branches only after deduplication and network isolation.
  const children=new Map<string,Set<string>>();
  const branch=(n:Member)=>Array.from(paths.get(n.group)?.ids ?? []).at(-2);
  for (const n of nodes.values()) {
    const child=branch(n);
    if (!child || !n.team) continue;
    const occupied=children.get(n.team.id) ?? new Set<string>();
    occupied.add(child);
    children.set(n.team.id,occupied);
  }
  for (const n of nodes.values()) {
    const root=n.team;
    if (!root || (children.get(root.id)?.size ?? 0)<2) continue;
    const child=departments.get(branch(n) ?? '');
    n.team={id:child?.id ?? root.id,name:child?.name ?? `${root.name}直属`,parent:root.name,parentId:root.id};
  }
  return [...nodes.values()].sort((a,b)=>(a.path||'').localeCompare(b.path||'','zh') ||
    (b.grade||'').localeCompare(a.grade||'') || a.id.localeCompare(b.id));
}

type FileInfo = {name?:string};
type Row = Task & {network_id?:string; from_node_id?:string; to_node_id?:string; created_at?:string;
  attachments?:FileInfo[]; meta?:{attachments?:FileInfo[]}; attachment_summary?:{files?:FileInfo[]}};
export type Exchange = {id:string; from:string; to:string; at:number; files:string[]};

export function recent(nodes:readonly StarNode[], tasks:Row[], now:number) {
  const ids=new Set(nodes.map(n=>n.id)), aliases=new Map<string,string | undefined>();
  for (const n of nodes) aliases.set(n.alias,aliases.has(n.alias)?undefined:n.id);
  const seen=new Set<string>();
  return tasks.flatMap(t=>{
    const at=stamp(t.created_at,'Z');
    if (!t.task_id || seen.has(t.task_id) || (t.network_id && t.network_id!==nodes[0]?.networkId) || !(at<=now && now-at<=900000)) return [];
    const from=t.from_node_id || aliases.get(t.from_name), to=t.to_node_id || aliases.get(t.to_name);
    if (!from || !to || from===to || !ids.has(from) || !ids.has(to)) return [];
    seen.add(t.task_id);
    const files=t.attachments ?? t.meta?.attachments ?? t.attachment_summary?.files;
    return [{id:t.task_id,from,to,at,files:Array.isArray(files)?files.flatMap(f=>typeof f?.name==='string'?[f.name]:[]):[]}];
  }).sort((a,b)=>b.at-a.at);
}

export function relations(rows:Exchange[], a:string, b:string) {
  const records=rows.filter(r=>(r.from===a && (!b || r.to===b)) || (r.to===a && (!b || r.from===b)));
  const seen=new Set<string>();
  const edges=records.filter(r=>{
    const key=b?r.from:r.from===a?r.to:r.from;
    if (seen.has(key) || seen.size>=5) return false;
    seen.add(key);
    return true;
  });
  return {records,edges};
}

export function verdict(status:unknown) {
  return status==='allowed' || status==='restricted' ? status : 'unverified';
}
