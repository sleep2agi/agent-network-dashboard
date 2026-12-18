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

export type Person = { id: string; alias: string; state: string; group: string; label: string; pct: number | null; grade?:string };
export const muted = (p: Pick<Person,'state'>) => p.state==='未上报' || /offline|error|fault|failed|replaced|stopped|离线|故障|换人/i.test(p.state);

export function nameLines(alias:string) {
  const chars=Array.from(alias);
  const rows=Math.max(1,Math.ceil(chars.length/6));
  const span=Math.ceil(chars.length/rows);
  return Array.from({length:rows},(_,i)=>chars.slice(i*span,(i+1)*span).join(''));
}

export function teamBadges(team:Person[]) {
  const badges=new Map<string,string>();
  const used=new Set<string>();
  const names=team.map(p=>Array.from(p.alias || ''));
  for(const [i,chars] of names.entries()) {
    const suffix=chars.slice(-2).join('');
    const peers=names.filter(n=>n.slice(-2).join('')===suffix);
    const at=peers.length>1 ? chars.findIndex((c,j)=>peers.every(n=>n===chars || n[j]!==c)) : -1;
    let badge=at<0 ? suffix : chars.slice(at,at+2).join('');
    let count=i+1;
    while(used.has(badge)) badge=String(count++);
    badges.set(team[i].id,badge);
    used.add(badge);
  }
  return badges;
}

export function arrange(people: Person[], compact = false, selected = '', reserveOutputs=false) {
  const groups = new Map<string, Person[]>();
  for (const p of people) {
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group)!.push(p);
  }
  const cols = Math.min(4, Math.max(1, groups.size));
  // Keep the upstream organisation order stable as live activity changes.
  const teams = [...groups.values()];
  let bottom = 0, band = 0;
  const boxes = teams.map((team,i) => {
    const col = i % cols;
    if (!col) band = bottom;
    const shown = compact && team.length > 6 ? team.slice(0,4) : team;
    const focus = team.find(p => p.id === selected);
    if (focus && !shown.includes(focus)) shown[shown.length-1] = focus;
    const rows:number[]=[];
    let h=40;
    for(let j=0;j<shown.length;j+=2){
      rows.push(h+37);
      const lines=Math.max(...shown.slice(j,j+2).map(p=>nameLines(p.alias || '').length));
      h+=112+(lines-1)*18;
    }
    bottom = Math.max(bottom, band + h + 88);
    return { team, shown, col, band, h, rows, badges:teamBadges(team), x: 308 + col * 390, y:band + 44 };
  });
  const outputBand=reserveOutputs && boxes.length>cols ? boxes[cols].band : 0;
  const height = Math.max(360, bottom);
  for (const box of boxes) {
    const next = boxes.find(b => b.band > box.band)?.band ?? height;
    const slack=(next-box.band-box.h)/2-12;
    box.y = (box.band + next - box.h)/2 + [1,-1,1,-1][box.col] * Math.min(94,slack);
    if(outputBand && box.band) box.y+=162;
  }
  if(outputBand) for(const box of boxes) if(box.band>outputBand) box.band+=162;
  const positions = boxes.flatMap(box => box.shown.map((p,i) => ({ ...p,
    x: box.x + (i === box.shown.length-1 && i%2===0 ? 116 : 60+i%2*112),
    y: box.y + box.rows[Math.floor(i/2)], badge:box.badges.get(p.id),
    left:box.x, right:box.x+232, band:box.band, col:box.col,
  })));
  return { width: 170 + cols * 390, height:height+(outputBand ? 162 : 0), positions, boxes, outputBand };
}

type Port = { left:number; right:number; y:number; band:number; col:number };

// Membership is structural, not a dispatch. A visible live edge takes precedence.
export function organisationRoots(boxes:ReturnType<typeof arrange>['boxes'], liveBands:Set<number>) {
  return boxes.filter(box=>box.col===0).slice(0,2)
    .filter(box=>!liveBands.has(box.band))
    .map(box=>({left:box.x,right:box.x+232,y:box.y+box.rows[0],col:box.col,band:box.band,label:box.team[0].label}));
}

// Each gap is independent. Equal midpoint controls preserve vertical order
// along the entire curve whenever both pairs of endpoints are ordered.
export function router() {
  const drawn:{col:number;y:number;v:number}[]=[];
  return (a:Port,b:Port) => {
    if(drawn.length>=10 || b.col!==a.col+1 || (a.col>=0 && a.band!==b.band)) return null;
    const x=a.right+4, u=b.left-4, mx=(x+u)/2;
    if(x>=u) return null;
    const col=a.col;
    for(const offset of [0,-22,22]) {
      const y=a.y+offset, v=b.y+offset;
      if(drawn.some(line=>line.col===col && ((line.y-y)*(line.v-v)<=0 || Math.min(Math.abs(line.y-y),Math.abs(line.v-v))<20))) continue;
      drawn.push({col,y,v});
      return `M${x},${y} C${mx},${y} ${mx},${v} ${u},${v}`;
    }
    return null;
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
