import { requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';

const segment = /^[A-Za-z0-9_-]{1,64}$/;
const headers = { 'Cache-Control': 'private, no-store' };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });

export async function proxyGoals(req: Request, scope?: string, auth = requireDashboardAuth, forward = hubFetch) {
  const denied = await auth();
  if (denied) return json({ ok: false, error: 'login_required' }, 401);
  const ids = new URL(req.url).searchParams.getAll('network_id');
  if (ids.length !== 1 || !segment.test(ids[0]) || (scope !== undefined && !segment.test(scope))) {
    return json({ ok: false, error: 'invalid_scope' }, 400);
  }
  const path = `/api/networks/${ids[0]}/org-goals${scope ? `/${scope}` : ''}`;
  const init: RequestInit = { method: req.method, redirect: 'manual' };
  if (req.method === 'PUT') {
    const body = await req.json().catch(() => null);
    if (!scope || !body || typeof body !== 'object' || Array.isArray(body) ||
        !('goal' in body || 'doc' in body) ||
        [body.goal, body.doc].some(v => v != null && typeof v !== 'string')) {
      return json({ ok: false, error: 'invalid_goal' }, 400);
    }
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify({ goal: body.goal, doc: body.doc });
  }
  try {
    const res = await forward(path, init);
    const data = await res.json().catch(() => null);
    if ((res.status === 404 && data?.error !== 'department_not_found') || res.status === 405 || (res.ok && !data)) {
      return json({ ok: true, supported: false });
    }
    if (!data || res.status < 200 || (res.status >= 300 && res.status < 400)) {
      return json({ ok: false }, res.status >= 400 ? res.status : 502);
    }
    return json(data, res.status);
  } catch {
    return json({ ok: false, error: 'hub_unavailable' }, 502);
  }
}
