import { getV3UserToken, requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';

const reply = (data: unknown, status: number) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

async function signedIn() {
  return !(await requireDashboardAuth()) && !!(await getV3UserToken());
}

// Only forward the user's session. The Hub decides which nodes and tariffs
// this person may see or change, even for a previously opened editor.
export async function proxyPrice(req: Request, auth = signedIn, forward = hubFetch) {
  if (!await auth()) return reply({ ok: false }, 401);
  const url = new URL(req.url);
  const q = url.searchParams;
  const one = (k: string) => q.getAll(k).length === 1 ? q.get(k)!.trim() : '';
  const network = one('network_id'), node = one('node_id'), model = one('model');
  const list = req.method === 'GET' && one('models') === '1' && !q.has('model');
  if (!network || network === 'all' || network.length > 200 || !node || node.length > 200 ||
    (!list && (!model || model.length > 100 || q.has('models'))) || /[\x00-\x1f\x7f]/.test(network + node + model)) {
    return reply({ ok: false }, 400);
  }
  const query = new URLSearchParams({ network_id: network, node_id: node });
  if (list) query.set('models', '1');
  else query.set('model', model);
  const init: RequestInit = { method: req.method, redirect: 'error', cache: 'no-store' };
  if (req.method === 'PUT') {
    const origin = req.headers.get('origin');
    const site = req.headers.get('sec-fetch-site');
    if (!origin || !URL.canParse(origin) || new URL(origin).host !== (req.headers.get('host') || url.host)
        || (site && site !== 'same-origin')) return reply({ ok: false }, 403);
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reply({ ok: false }, 415);
    if (Number(req.headers.get('content-length')) > 8192) return reply({ ok: false }, 413);
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength > 8192) return reply({ ok: false }, 413);
    init.headers = { 'Content-Type': 'application/json' };
    init.body = bytes;
  } else if (req.method !== 'GET') return reply({ ok: false }, 405);
  try {
    const response = await forward('/api/token-usage/pricing?' + query, init);
    if (!response.ok) return reply({ ok: false }, response.status);
    const data = await response.json();
    if (!data?.ok) return reply({ ok: false }, 502);
    return reply(list ? { ok: true, configured: data.configured, models: data.models }
      : { ok: true, revision: data.revision, rule: data.rule }, 200);
  } catch {
    return reply({ ok: false }, 502);
  }
}
