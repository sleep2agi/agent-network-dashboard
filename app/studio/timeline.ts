import type { Activity, Snapshot } from './source';

type Clock = { ts?:string; display?:string };
export type MesNow = Clock & { ok?:boolean; data?:Clock };
export function mesDisplay(payload?:MesNow) {
  return payload?.data?.display ?? payload?.display ?? '';
}

export type Screen = { screen:string; revisions:{commit:string; ts:string}[] };
export type Frame = { screen:string; commit:string; at:number; display:string };
export function previewFrame(frame:Frame, items: {screen?:string; path?:string; commit?:string; summary?:string; direction?:string}[]) {
  const item=items.find(i=>(i.screen || i.path)===frame.screen && i.commit===frame.commit);
  return {...frame,caption:item?.summary,direction:item?.direction};
}
const hour = 3600000;

// MES ledger/revision wall times are Shanghai local. Hub database times are UTC.
export function stamp(value = '', zone = '+08:00') {
  if (!/^\d{4}-\d\d-\d\d[ T]\d\d(:\d\d(:\d\d(\.\d+)?)?)?$/.test(value)) return Date.parse(value);
  return Date.parse(value.replace(' ','T') + (value.length===13 ? ':00' : '') + zone);
}
export const when = (e:Activity) => e.ts ? stamp(e.ts) : stamp(e.created_at,'Z');

// Events can arrive out of order. Only the screen directory determines the current page.
export function latestFrames(screens:Screen[],display:string) {
  const now=stamp(display);
  const current = new Map<string,Frame>();
  for (const {screen,revisions} of screens) {
    for (const {commit,ts} of revisions ?? []) {
      const at = stamp(ts);
      if (!screen || !/^[a-f0-9]{40}$/.test(commit) || !(at<=now)) continue;
      if (at >= (current.get(screen)?.at ?? -Infinity)) current.set(screen,{screen,commit,at,display});
    }
  }
  return [...current.values()].sort((a,b)=>b.at-a.at);
}

export function pulse(mes:Snapshot|null, events:Activity[], now:number) {
  const data = new Map<number,number>();
  if (mes) for (const h of mes.dev_ledger?.hourly ?? []) {
    const t = stamp(h.hour);
    if (Number.isFinite(t)) data.set(t,h.commits);
  } else for (const e of events) {
    const t = Math.floor(when(e)/hour)*hour;
    if (Number.isFinite(t)) data.set(t,(data.get(t) ?? 0)+1);
  }
  const end = Math.floor(now/hour)*hour;
  const bars = Array.from({length:8},(_,i) => {
    const at = end-(7-i)*hour;
    return {at,label:new Date(at+8*hour).toISOString().slice(11,13),value:data.get(at) ?? 0};
  });
  const peaks = bars.filter(h=>h.value>0).sort((a,b)=>b.value-a.value).slice(0,2);
  return {bars,peaks};
}
