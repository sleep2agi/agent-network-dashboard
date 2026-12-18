import { createHash } from 'node:crypto';

type Entry = { until: number };
type Profile = { ok?: boolean; current_network?: {network_id:string}; networks?: {network_id:string}[] };

// Shared by the snapshot and screen route bundles in this Node process only.
const runtime = globalThis as typeof globalThis & { studioMembership?: Map<string,Entry> };
const entries = runtime.studioMembership ??= new Map<string,Entry>();
const limit = 512;

function transient(error:unknown) {
  if (!(error instanceof Error)) return false;
  const code = (error.cause as {code?:string} | undefined)?.code;
  return error.name==='TimeoutError' || !!code && [
    'ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','EAI_AGAIN','ENOTFOUND',
    'UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT',
  ].includes(code);
}

export async function checkMembership(hub:string, token:string, network:string, stream:boolean,
  request:()=>Promise<Response>, now=()=>performance.now()) {
  const key=JSON.stringify([hub,createHash('sha256').update(token).digest('hex'),network]);
  let entry=entries.get(key);
  if (!entry) {
    if (entries.size>=limit) entries.delete(entries.keys().next().value!);
    entry={until:0};
    entries.set(key,entry);
  }
  // Identity also fences outstanding checks: a late success cannot undo a revocation.
  const deny=(status:number)=>{
    entries.delete(key);
    return {status,grace:false};
  };
  const unavailable=()=>{
    const grace=!stream && entries.get(key)===entry && entry.until>now();
    return {status:grace?200:503,grace};
  };
  try {
    const me=await request();
    if (me.status>=500 && me.status<600) return unavailable();
    if (me.status!==200) return deny(me.status===401?401:403);
    const profile:Profile=await me.json();
    if (!profile || profile.ok===false || (profile.current_network?.network_id!==network &&
      !(Array.isArray(profile.networks) && profile.networks.some(n=>n?.network_id===network)))) return deny(403);
    if (entries.get(key)!==entry) return {status:403,grace:false};
    entry.until=now()+30_000;
    return {status:200,grace:false};
  } catch (error) {
    return transient(error) ? unavailable() : deny(403);
  }
}
