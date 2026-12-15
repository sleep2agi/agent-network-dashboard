import { getV3UserToken, requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const failure = (status: number) => new Response(null, { status, headers });
type Screen = { screen: string; revisions: { commit: string }[] };

export async function GET(req: Request, ctx: { params: Promise<{ source: string }> }) {
  const denied = await requireDashboardAuth();
  if (denied) return denied;
  const { source } = await ctx.params;
  if (!['snapshot', 'events', 'pages', 'page', 'page-at', 'replay-plan'].includes(source)) return failure(404);
  const query = new URL(req.url).searchParams;
  const network = query.get('network_id');
  // Local MES has no user session. Never infer its network from a client-supplied name.
  if (!network || network !== process.env.MES_LEGION_NETWORK_ID || !await getV3UserToken()) return failure(403);
  try {
    const me = await hubFetch('/api/auth/me', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4000),
    });
    if (!me.ok) return failure(403);
    const profile = await me.json();
    if (profile.current_network?.network_id !== network &&
        !profile.networks?.some((n: { network_id: string }) => n.network_id === network)) return failure(403);

    const base = process.env.MES_LEGION_URL || 'http://127.0.0.1:8811';
    const replay = source === 'events' && query.get('mode') === 'replay';
    const sixty = (key:string) => query.getAll(key).length === 1 && query.get(key) === '60';
    if (source === 'events' && (query.getAll('mode').length > 1 ||
        (replay ? !sixty('duration_minutes') : !['live',null].includes(query.get('mode')) || query.has('duration_minutes')))) return failure(400);
    if (source === 'replay-plan' && !sixty('target_minutes')) return failure(400);
    async function screenFetch(path: string, stream = false) {
      const signal = AbortSignal.any([req.signal, AbortSignal.timeout(stream ? (replay ? 4500000 : 60000) : 4000)]);
      const response = await fetch(new URL(`/api/screen/${path}`, base), { signal, cache: 'no-store', redirect: 'error' });
      if (!response.ok) throw new Error('MES unavailable');
      return response;
    }
    if (source === 'page' || source === 'page-at') {
      const screen = query.get('screen'), key = source === 'page' ? 'commit' : 'ts', value = query.get(key);
      if (!screen || !value || query.getAll('screen').length !== 1 || query.getAll(key).length !== 1 ||
          (key === 'commit' ? !/^[0-9a-f]{40}$/.test(value) : !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value)))) return failure(400);
      const { screens }: { screens: Screen[] } = await (await screenFetch('pages')).json();
      const entry = screens.find(s => s.screen === screen);
      if (!entry || (key === 'commit' && !entry.revisions.some(r => r.commit === value))) return failure(404);
      const page = await screenFetch(`${source}?${new URLSearchParams({ screen, [key]:value })}`);
      const meta: Record<string,string> = {};
      if (key === 'ts') {
        const commit = page.headers.get('X-Page-Commit'), ts = page.headers.get('X-Page-Ts');
        if (!commit || !ts || !/^[a-f0-9]{7,40}$/.test(commit) || entry.revisions.filter(r=>r.commit.startsWith(commit)).length!==1) return failure(502);
        meta['X-Page-Commit'] = commit;
        meta['X-Page-Ts'] = ts;
      }
      return new Response(page.body, { headers: { ...headers, ...meta, 'Content-Type': 'text/html; charset=utf-8',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" } });
    }
    const path = source === 'events' ? (replay ? 'events?mode=replay&duration_minutes=60' : 'events?mode=live') :
      source === 'replay-plan' ? 'replay-plan?target_minutes=60' : source;
    const result = await screenFetch(path, source === 'events');
    if (source === 'events') {
      if (!result.headers.get('content-type')?.startsWith('text/event-stream')) return failure(502);
      return new Response(result.body, { headers: { ...headers, 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' } });
    }
    return Response.json(await result.json(), { headers });
  } catch {
    return failure(502);
  }
}
