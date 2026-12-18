type Department = { id: string; name: string; parent_id?: string | null; leader_user_id?: string };
export type Agent = { node_id: string; alias?:string; network_id?:string; department_id?: string | null; grade?:string; profile?:{grade?:string} };
export type Directory = {
  people: { user_id: string; display_name?: string; department?: { id: string }; agents: Agent[] }[];
  agents_without_owner?: Agent[]; has_more?: boolean; next_offset?: number;
};
export type Tree = { departments: Department[]; members?: { user_id: string; department_id: string | null }[] };
export type Status = { sessions: { node_id?: string; alias: string; status: string; network_id?: string }[] };
export type Activity = { id: string | number; type?: string; event_type?: string; ts?: string; created_at?: string;
  title?:string; summary?:string; message?:string; task_title?:string; subject?:string;
  screen?: string; commit?: string; source_ref?: string; artifact?: string | { screen?: string; commit?: string; path?: string; title?:string; summary?:string };
  from_node?: string; to_node?: string; from?: string; to?: string; actor?: string; task_id?: string; to_status?: string };
export type Snapshot = { nodes: { alias: string; state: string; group: string }[]; groups: { name: string }[]; hub_ok: boolean;
  artifacts?: { tests?: number }; events?: Activity[]; dev_ledger?: { commits: number; merges: number; files?: { total: number; tests?: number };
    hourly?: { hour: string; commits: number }[]; top_authors: { who: string; commits: number }[] } };
export const mesPath = 'TMAI / MES系统团队';
export function studioScope(choices: {id:string; path:string}[], selected:string) {
  const choice = choices.find(c => c.id === selected);
  const matches = choices.filter(c => c.path === mesPath);
  const mesId = matches.length === 1 ? matches[0].id : undefined;
  return { id:choice?.id ?? '', choice, mesId, requested:!!mesId && choice?.id === mesId };
}

export function matchesPath(path:string, search:string) {
  const value = path.toLowerCase();
  return search.toLowerCase().trim().split(/\s+/).every(word => value.includes(word));
}

export function options(rows: Department[]) {
  const byId = new Map(rows.map(row => [row.id, row]));
  return rows.map(row => {
    const ids = new Set<string>(), names = [];
    let item: Department | undefined = row;
    while (item && !ids.has(item.id)) {
      names.unshift(item.name);
      ids.add(item.id);
      item = byId.get(item.parent_id ?? '');
    }
    return { id: row.id, path: names.join(' / '), ids };
  }).sort((a, b) => a.path.localeCompare(b.path, 'zh'));
}

export async function read(url: string) {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(String(response.status));
  const data = await response.json();
  if (!data || data.ok === false) throw new Error('source unavailable');
  return data;
}

// A denial replaces SWR's cached value. Only transport failures may retain a snapshot.
export async function readSnapshot(url:string) {
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if (response.status===503) return {snapshot:null,recovering:true};
  if (response.status>=500) throw new Error('MES temporarily unavailable');
  if (!response.ok) return {snapshot:null,recovering:false};
  const data:Snapshot & {ok?:boolean}=await response.json();
  const valid=data?.ok!==false && data?.hub_ok && Array.isArray(data.nodes) && Array.isArray(data.groups);
  return {snapshot:valid?data:null,recovering:response.headers.get('X-Studio-Auth')==='grace'};
}

export async function directory(url: string) {
  const pages: Directory[] = [];
  let offset = 0;
  for (;;) {
    const page: Directory = await read(`${url}&limit=200&offset=${offset}`);
    pages.push(page);
    if (!page.has_more) return pages;
    if (!page.next_offset || page.next_offset <= offset) throw new Error('invalid offset');
    offset = page.next_offset;
  }
}

export function scopedNodes(status: Status, network: string, id: string, tree: Tree, pages: Directory[]) {
  const nodes = status.sessions.filter(n => !n.network_id || n.network_id === network);
  const departments = new Set(options(tree.departments).filter(row => row.ids.has(id)).map(row => row.id));
  const members = new Map(tree.members?.map(m => [m.user_id, m.department_id]));
  const placement = new Map<string, string>();
  function add(agent: Agent, owner?: string | null) {
    const dept = agent.department_id === undefined ? owner : agent.department_id;
    if (dept) placement.set(agent.node_id, dept);
  }
  for (const page of pages) {
    for (const person of page.people) {
      const dept = members.has(person.user_id) ? members.get(person.user_id) : person.department?.id;
      person.agents?.forEach(agent => add(agent, dept));
    }
    page.agents_without_owner?.forEach(agent => add(agent));
  }
  return nodes.map(node => ({ ...node, dept: placement.get(node.node_id ?? '') ?? '' }))
    .filter(node => !id || departments.has(node.dept));
}
