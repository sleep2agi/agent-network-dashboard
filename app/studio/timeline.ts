import type { Activity, Snapshot } from './source';

export type Screen = { screen: string; path: string; revisions: { commit: string; ts: string }[] };
export type Frame = { screen: string; commit: string; at: number };
export const hour = 3600000;
// MES ledger and revision wall times use Shanghai time. Hub timestamps include their zone.
export function stamp(value = '') {
  return Date.parse(/^\d{4}-\d\d-\d\d \d\d(:\d\d)?$/.test(value)
    ? value.replace(' ', 'T') + (value.length === 13 ? ':00' : '') + ':00+08:00' : value);
}
export const when = (e: Activity) => stamp(e.ts || e.created_at);
export const wallTime = (at:number) => Number.isFinite(at) ? new Date(at+8*hour).toISOString().slice(0,16).replace('T',' ') : '—';
export type ReplayPlan = { span_hours:number; active_hours:number; suggested_speed_by_active:number };
export type ReplayStart = { first_ts:string; planned_seconds:number; count:number };
export function replayStart(value: ReplayStart) {
  if (!Number.isFinite(stamp(value.first_ts)) || !Number.isFinite(value.planned_seconds) || value.planned_seconds<=0 ||
      !Number.isInteger(value.count) || value.count<1) throw Error('回放计划无效');
  return value;
}
export function versions(screens: Screen[]) {
  return screens.flatMap(s => s.revisions.filter(r => /^[a-f0-9]{40}$/.test(r.commit) && Number.isFinite(stamp(r.ts)))
    .map(r => ({ screen: s.screen, commit: r.commit, at: stamp(r.ts) }))).sort((a,b) => b.at-a.at);
}
export function previews(screens: Screen[], events: Activity[], until: number) {
  const list = versions(screens).filter(r => r.at <= until);
  const recent = events.flatMap(e => {
    const artifact = typeof e.artifact === 'object' ? e.artifact : undefined;
    const name = e.screen || artifact?.screen || artifact?.path || e.artifact;
    const page = screens.find(s => s.screen === name || (s.path && s.path === name));
    const commit = e.commit || artifact?.commit || e.source_ref?.match(/[0-9a-f]{40}/)?.[0];
    const row = list.find(r => r.screen === page?.screen && (commit ? r.commit === commit : r.at <= when(e)));
    return row ? [row] : [];
  });
  const candidates = [...recent,...list];
  return candidates.filter((r,i) => candidates.findIndex(v => v.screen === r.screen) === i).slice(0,2);
}

export function pulse(mes: Snapshot | null, events: Activity[], now: number) {
  const data = new Map<number,number>();
  if (mes) for (const h of mes.dev_ledger?.hourly ?? []) {
    const t = stamp(h.hour);
    if (Number.isFinite(t)) data.set(t,h.commits);
  } else for (const e of events) {
    const t = Math.floor(when(e)/hour)*hour;
    if (Number.isFinite(t)) data.set(t,(data.get(t) ?? 0)+1);
  }
  const end = mes && data.size ? Math.max(...data.keys()) : Math.floor(now/hour)*hour;
  const bars = Array.from({length:8},(_,i) => {
    const at = end-(7-i)*hour;
    return { at, label: new Date(at+8*hour).toISOString().slice(11,13), value:data.get(at) ?? 0 };
  });
  const peaks = bars.filter(h => h.value>0).sort((a,b) => b.value-a.value).slice(0,2);
  return { bars, peaks, start:bars[0].at, end:end+hour-1 };
}
