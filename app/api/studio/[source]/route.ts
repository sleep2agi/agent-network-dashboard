import { getV3UserToken, requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { HUB_URL, hubFetch } from '@/app/lib/hub';
import { checkMembership } from '../membership';
import { stamp } from '@/app/studio/timeline';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const failure = (status: number) => new Response(null, { status, headers });
type Screen = { screen: string; revisions: { commit: string }[] };

export async function GET(req: Request, ctx: { params: Promise<{ source: string }> }) {
  const denied = await requireDashboardAuth();
  if (denied) return denied;
  const { source } = await ctx.params;
  if (!['snapshot', 'events', 'pages', 'page', 'now', 'page-at'].includes(source)) return failure(404);
  const query = new URL(req.url).searchParams;
  const network = query.get('network_id');
  // Local MES has no user session. Never infer its network from a client-supplied name.
  const token = await getV3UserToken();
  if (!network || network !== process.env.MES_LEGION_NETWORK_ID || !token) return failure(403);
  try {
    const auth = await checkMembership(HUB_URL,token,network,source==='events',()=>hubFetch('/api/auth/me', {
      headers:{ Authorization:`Bearer ${token}` }, cache:'no-store', redirect:'manual', signal:AbortSignal.timeout(4000),
    }));
    if (auth.status!==200) return failure(auth.status);

    const base = process.env.MES_LEGION_URL || 'http://127.0.0.1:8811';
    if (source === 'events' && (query.getAll('mode').length > 1 || !['live',null].includes(query.get('mode')) ||
        [...query.keys()].some(k=>k!=='mode' && k!=='network_id'))) return failure(400);
    async function screenFetch(path: string, stream = false) {
      const signal = AbortSignal.any([req.signal, AbortSignal.timeout(stream ? 60000 : 4000)]);
      const response = await fetch(new URL(`/api/screen/${path}`, base), { signal, cache: 'no-store', redirect: 'error' });
      if (!response.ok) throw new Error('MES unavailable');
      return response;
    }
    if (source === 'page' || source === 'page-at') {
      const screen = query.get('screen'), key = source==='page' ? 'commit' : 'ts', value = query.get(key);
      if (!screen || !value || query.getAll('screen').length !== 1 || query.getAll(key).length !== 1 ||
          (key==='commit' ? !/^[0-9a-f]{40}$/.test(value) : !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(value) || !Number.isFinite(stamp(value)))) return failure(400);
      const { screens }: { screens: Screen[] } = await (await screenFetch('pages')).json();
      const entry = screens.find(s => s.screen === screen);
      if (!entry || (key==='commit' && !entry.revisions.some(r => r.commit === value))) return failure(404);
      const page = await screenFetch(`${source}?${new URLSearchParams({ screen, [key]: value })}`);
      const meta:Record<string,string> = {};
      if (key==='ts') {
        const commit = page.headers.get('X-Page-Commit'), ts = page.headers.get('X-Page-Ts');
        if (!commit || !ts || !/^[a-f0-9]{7,40}$/.test(commit) || !(stamp(ts)<=stamp(value)) ||
            entry.revisions.filter(r=>r.commit.startsWith(commit)).length!==1) return failure(502);
        meta['X-Page-Commit']=commit;
        meta['X-Page-Ts']=ts;
      }
      return new Response(page.body, { headers: { ...headers, ...meta, 'Content-Type': 'text/html; charset=utf-8',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" } });
    }
    const path = source === 'events' ? 'events?mode=live' : source;
    const result = await screenFetch(path, source === 'events');
    if (source === 'events') {
      if (!result.headers.get('content-type')?.startsWith('text/event-stream')) return failure(502);
      return new Response(result.body, { headers: { ...headers, 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' } });
    }
    return Response.json(await result.json(), { headers:auth.grace ? {...headers,'X-Studio-Auth':'grace'} : headers });
  } catch {
    return failure(502);
  }
}
