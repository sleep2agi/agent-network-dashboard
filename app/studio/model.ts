import { read, type Activity } from './source';
import { when } from './timeline';

export type Card = { id: string; seq: number; name: string; priority: string; column: string; external_ref?: string;
  agent_owner?: { id: string }; checklist_count?: { done: number; total: number } };
export async function delivery(url: string) {
  const rows: Card[] = [], seen = new Set<string>();
  let cursor = '';
  do {
    const page = await read(url + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''));
    rows.push(...page.requirements);
    if (!page.has_more) break;
    cursor = page.next_cursor;
    if (!cursor || seen.has(cursor)) throw new Error('invalid cursor');
    seen.add(cursor);
  } while (cursor);
  return rows.filter(c => ['pool', 'doing', 'done'].includes(c.column));
}

export function progress(cards: Card[]) {
  if (!cards.length) return null;
  const sum = cards.reduce((score, { column, checklist_count: list }) => score + (column === 'done' ? 1 :
    list && list.total > 0 && list.done >= 0 ? Math.min(1, list.done / list.total) : 0), 0);
  return Math.round(sum * 100 / cards.length);
}

export type Person = { id: string; alias: string; state: string; group: string; label: string; pct: number | null };
export const muted = (p: Person) => /offline|error|fault|failed|replaced|stopped|离线|故障|换人/i.test(p.state);

export function arrange(people: Person[], compact = false, selected = '') {
  const groups = new Map<string, Person[]>();
  for (const p of people) {
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group)!.push(p);
  }
  const cols = Math.min(4, Math.max(1, groups.size));
  const teams = [...groups.values()].sort((a,b) => b.length - a.length);
  // Reserve horizontal gutters between bands and a vertical rail on each side of a group.
  let bottom = 0, band = 0;
  const boxes = teams.map((team,i) => {
    const col = i % cols;
    if (!col) band = bottom;
    const shown = compact && team.length > 6 ? team.slice(0,4) : team;
    const focus = team.find(p => p.id === selected);
    if (focus && !shown.includes(focus)) shown[shown.length-1] = focus;
    const h = 40 + Math.ceil(shown.length / 2) * 132;
    bottom = Math.max(bottom, band + h + 52);
    return { team, shown, col, band, h, x: 214 + col * 284, y:band + 26 };
  });
  const height = Math.max(360, bottom);
  for (const box of boxes) {
    const next = boxes.find(b => b.band > box.band)?.band ?? height;
    box.y = (box.band + next - box.h)/2;
  }
  const positions = boxes.flatMap(box => box.shown.map((p,i) => ({ ...p,
    x: box.x + (i === box.shown.length-1 && i%2===0 ? 116 : 60+i%2*112),
    y: box.y + 77 + Math.floor(i/2)*132, rail: box.x + (i%2 ? 258 : -26),
  })));
  return { width: 188 + cols * 284 + 24, height, positions, boxes };
}

type Port = { x: number; y: number; rail: number };
// Output cards occupy a separate layout row outside the entire routing surface.
export function router(boxes: {band:number}[], height:number) {
  const lanes = [...new Set([14,height-14,...boxes.map(b=>b.band).filter(Boolean)])];
  const usage = new Map<string,number>();
  function offset(key:string,limit:number) {
    const n=usage.get(key) ?? 0;
    usage.set(key,n+1);
    return n ? (n%2 ? 1 : -1)*limit*(1-0.64**Math.ceil(n/2)) : 0;
  }
  return (a:Port,b:Port) => {
  const cost = (y:number) => Math.abs(a.y-y)+Math.abs(b.y-y);
  const base = lanes.reduce((best,y) => cost(y)<cost(best) ? y : best);
  const lane = base+offset(`row:${base}`,base===14 || base===height-14 ? 6 : 18);
  const left=a.rail+offset(`col:${a.rail}`,17);
  const right=a.rail===b.rail ? left : b.rail+offset(`col:${b.rail}`,17);
  const direct=a.y===b.y && Math.abs(a.x-b.x)===112;
  const port=(p:Port,other:Port)=>{
    const side=Math.sign((direct ? other.x : p.rail)-p.x);
    const dy=offset(`port:${p.x}:${p.y}:${side}`,16);
    return [p.x+side*Math.sqrt(38**2-dy**2),p.y+dy];
  };
  const start=port(a,b), end=port(b,a);
  const turns = direct ? [] : left===right ? [[left,start[1]],[right,end[1]]] :
    [[left,start[1]],[left,lane],[right,lane],[right,end[1]]];
  const points = [start,...turns,end];
  const towards = (v:number,w:number) => v+Math.sign(w-v)*Math.min(28,Math.abs(w-v)/2);
  return `M${start}`+turns.map(([x,y],i) => {
    const [px,py]=points[i], [nx,ny]=points[i+2];
    return ` L${towards(x,px)},${towards(y,py)} Q${x},${y} ${towards(x,nx)},${towards(y,ny)}`;
  }).join('')+` L${end}`;
  };
}

export type Task = { task_id: string; from_name: string; to_name: string; title?:string; summary?:string; task?:string };
export function endpoints(tasks: Task[], people: Person[], hub: Person) {
  const byId = new Map(people.concat(hub).map(p => [p.id, p]));
  const byName = new Map<string, Person | undefined>();
  for (const p of byId.values()) byName.set(p.alias, byName.has(p.alias) ? undefined : p);
  const find = (key?: string) => key ? byId.get(key) ?? byName.get(key) : undefined;
  return (event: Activity) => {
    const type = event.type || event.event_type || event.to_status || '';
    const task = event.task_id ? tasks.find(t => t.task_id === event.task_id) : undefined;
    const action = /git\.merge/.test(type) ? '合并' : /git\.push|branch\.push|artifact\.ready/.test(type) ? '产出' :
      /(?:^|[._])(ack|acknowledged|deliver|delivered|progress|working|running|accept|accepted)$/.test(type) ? '回执' :
      /(?:^|[._])(dispatch|dispatched|created|assign|assigned|sent)$/.test(type) ? '派工' : '';
    const output = action === '合并' || action === '产出';
    const a = find(event.from_node || event.from || task?.from_name || (action && !output ? undefined : event.actor));
    const target=event.to_node || event.to || task?.to_name;
    const b = output && !target ? hub : find(target);
    return { a, b, action, task };
  };
}

export function links(events: Activity[], tasks: Task[], people: Person[], hub: Person) {
  const resolve = endpoints(tasks,people,hub);
  const paths = new Map<string, { a: string; b: string; weight: number; action: string; event: Activity }>();
  for (const event of new Map(events.map(e => [e.id, e])).values()) {
    const { a, b, action } = resolve(event);
    if (!action) continue;
    if (!a || !b || a === b) continue;
    const key = JSON.stringify([a.id,b.id]), prev = paths.get(key);
    if (prev && (when(prev.event)||0) > (when(event)||0)) prev.weight++;
    else paths.set(key, { a: a.id, b: b.id, action, weight: (prev?.weight ?? 0) + 1, event });
  }
  return [...paths.values()];
}
