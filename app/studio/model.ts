import { read, type Activity } from './source';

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
export function arrange(people: Person[]) {
  const groups = new Map<string, Person[]>();
  for (const p of people) {
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group)!.push(p);
  }
  const cols = Math.min(4, Math.max(1, Math.ceil(groups.size / 2)));
  const heights = Array<number>(cols).fill(0);
  const boxes = [...groups.values()].sort((a,b) => b.length - a.length).map(team => {
    const col = heights.indexOf(Math.min(...heights)), top = heights[col];
    const h = 38 + Math.ceil(team.length / 2) * 104;
    heights[col] += h + 24;
    return { team, col, top, h, x: 194 + col * 256 };
  });
  const height = Math.max(360, ...heights);
  const positions = boxes.flatMap(box => {
    const y = box.top + (height - heights[box.col]) / 2 + 12;
    return box.team.map((person, i) => ({ ...person, x: box.x + (i === box.team.length - 1 && i % 2 === 0 ? 116 : 60 + i % 2 * 112),
      y: y + 63 + Math.floor(i / 2) * 104 }));
  });
  return { width: 184 + cols * 256, height, positions,
    boxes: boxes.map(b => ({ ...b, y: b.top + (height - heights[b.col]) / 2 + 12 })) };
}

export type Task = { task_id: string; from_name: string; to_name: string };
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
    const b = output ? hub : find(event.to_node || event.to || task?.to_name);
    return { a, b, action };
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
    const time = (e: Activity) => Date.parse(e.ts || e.created_at || '') || 0;
    if (prev && time(prev.event) > time(event)) prev.weight++;
    else paths.set(key, { a: a.id, b: b.id, action, weight: (prev?.weight ?? 0) + 1, event });
  }
  return [...paths.values()];
}
