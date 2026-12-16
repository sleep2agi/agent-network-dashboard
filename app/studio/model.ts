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
  const teams = [...groups.values()].sort((a,b) => b.length - a.length);
  // Reserve horizontal gutters between bands and a vertical rail on each side of a group.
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
    return { team, shown, col, band, h, rows, badges:teamBadges(team), x: 244 + col * 328, y:band + 44 };
  });
  const outputBand=reserveOutputs && boxes.length>cols ? boxes[cols].band : 0;
  const height = Math.max(360, bottom);
  for (const box of boxes) {
    const next = boxes.find(b => b.band > box.band)?.band ?? height;
    box.y = (box.band + next - box.h)/2 + [0,-1,1,-.6][box.col] * Math.min(56,(next-box.band-box.h-88)*.34);
    if(outputBand && box.band) box.y+=162;
  }
  if(outputBand) for(const box of boxes) if(box.band>outputBand) box.band+=162;
  const positions = boxes.flatMap(box => box.shown.map((p,i) => ({ ...p,
    x: box.x + (i === box.shown.length-1 && i%2===0 ? 116 : 60+i%2*112),
    y: box.y + box.rows[Math.floor(i/2)], badge:box.badges.get(p.id), rail: box.x + (i%2 ? 280 : -48),
  })));
  return { width: 196 + cols * 328 + 40, height:height+(outputBand ? 162 : 0), positions, boxes, outputBand };
}

type Port = { x: number; y: number; rail: number };
// Output cards occupy a separate layout row outside the entire routing surface.
export function router(boxes: ReturnType<typeof arrange>['boxes'], height:number, outputBand=0) {
  const lanes = [...new Set(boxes.map(b=>b.band).filter(Boolean))];
  if (!lanes.length) lanes.push(height-40);
  const usage = new Map<string,number>();
  function offset(key:string,limit:number) {
    const n=usage.get(key) ?? 0;
    usage.set(key,n+1);
    return n ? (n%2 ? 1 : -1)*limit*(1-0.64**Math.ceil(n/2)) : 0;
  }
  return (a:Port,b:Port) => {
    const pair=a.y===b.y && Math.abs(a.x-b.x)===112;
    const port=(p:Port,other:Port)=>{
      const side=Math.sign((pair ? other.x : p.rail)-p.x);
      const dy=offset(`port:${p.x}:${p.y}:${side}`,13);
      return [p.x+side*Math.sqrt(39**2-dy**2),p.y+dy];
    };
    const start=port(a,b), end=port(b,a);
    const [x,y]=start, [u,v]=end;
    if(pair) return `M${start} C${x+(u-x)/3},${y-12} ${u-(u-x)/3},${v-12} ${end}`;
    const rail=(p:Port)=>p.rail+offset(`col:${p.rail}`,21);
    const left=rail(a), right=a.rail===b.rail ? left : rail(b);
    if (a.rail===b.rail && Math.abs(y-v)<60)
      return `M${start} C${left},${y-18} ${right},${v-18} ${end}`;
    // Vertical tangents stay in the gap between adjacent teams. The long arc
    // crosses the row in its own open band, never across a team header.
    const cost=(t:number)=>Math.abs(t-y)+Math.abs(t-v);
    const base=lanes.reduce((best,t)=>cost(t)<cost(best)?t:best);
    const lane=base+offset(`row:${base}`,29);
    const mid=(y+v)/2;
    const rise=(v-y)*.18;
    if(a.rail===b.rail) return `M${start} C${left},${y} ${left},${y+rise} ${left},${mid} C${left},${v-rise} ${right},${v} ${end}`;
    const sign=Math.sign(right-left);
    // A single sweeping cubic when the line of sight between ports is clear.
    // Guard the entire team silhouette, except for the two endpoint rows.
    const span=Math.abs(u-x);
    const crossesOutputs=outputBand && Math.min(y,v)<outputBand+162 && Math.max(y,v)>outputBand;
    if (!crossesOutputs && Math.sign(x-a.x)===sign && Math.sign(u-b.x)===-sign) {
      const cx=x+sign*span*.46, dx=u-sign*span*.46;
      const clear=boxes.every(box=>{
        if (box.x>Math.max(x,u) || box.x+232<Math.min(x,u)) return true;
        for(let i=1;i<64;i++) {
          const t=i/64,s=1-t;
          const px=s**3*x+3*s*s*t*cx+3*s*t*t*dx+t**3*u;
          const py=y+(v-y)*t*t*(3-2*t);
          if(px<box.x-6 || px>box.x+238 || py<box.y-5 || py>box.y+box.h+5) continue;
          if(Math.abs(py-a.y)<16 && Math.abs(px-a.x)<120) continue;
          if(Math.abs(py-b.y)<16 && Math.abs(px-b.x)<120) continue;
          return false;
        }
        return true;
      });
      if(clear) return `M${start} C${cx},${y} ${dx},${v} ${end}`;
    }
    // Join at a shared horizontal tangent rather than a kink in the middle.
    const mx=(left+right)/2;
    const sy=y+(lane-y)*.45, ey=v+(lane-v)*.45;
    // Keep the turn local: on long spans, a midpoint control pulls the curve
    // into the last employee row before it reaches the clear horizontal band.
    const reach=Math.min(94,Math.abs(right-left)*.36);
    const entry=left+sign*reach, exit=right-sign*reach;
    const drift=(base-lane)*.7;
    return `M${start} C${left},${y} ${left},${y+(sy-y)*.35} ${left},${sy}`+
      ` C${left},${lane} ${left+sign*reach*.26},${lane} ${entry},${lane}`+
      ` C${mx},${lane} ${mx},${lane+drift} ${exit},${lane+drift}`+
      ` C${right-sign*reach*.26},${lane+drift} ${right},${lane+drift} ${right},${ey}`+
      ` C${right},${v+(ey-v)*.35} ${right},${v} ${end}`;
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
