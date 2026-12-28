import { requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';

const segment = /^[A-Za-z0-9_-]{1,64}$/;
const headers = { 'Cache-Control': 'private, no-store' };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });

export async function proxyGoals(req: Request, scope?: string, auth = requireDashboardAuth, forward = hubFetch) {
  return proxy(req, scope, false, auth, forward);
}

export async function proxyGoalHistory(req: Request, scope: string, auth = requireDashboardAuth, forward = hubFetch) {
  return proxy(req, scope, true, auth, forward);
}

async function proxy(req: Request, scope: string | undefined, history: boolean, auth: typeof requireDashboardAuth, forward: typeof hubFetch) {
  const denied = await auth();
  if (denied) return json({ ok: false, error: 'login_required' }, 401);
  const params = new URL(req.url).searchParams;
  const ids = params.getAll('network_id');
  if (ids.length !== 1 || !segment.test(ids[0]) || (scope !== undefined && !segment.test(scope))) {
    return json({ ok: false, error: 'invalid_scope' }, 400);
  }
  let path = `/api/networks/${ids[0]}/org-goals${scope ? `/${scope}` : ''}`;
  if (history) {
    if (req.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405);
    const page = new URLSearchParams();
    for (const key of ['limit', 'offset']) {
      const values = params.getAll(key);
      if (!values.length) continue;
      if (values.length !== 1 || !/^\d+$/.test(values[0]) || !Number.isSafeInteger(Number(values[0]))) {
        return json({ ok: false, error: 'invalid_pagination' }, 400);
      }
      page.set(key, values[0]);
    }
    path += `/history${page.size ? `?${page}` : ''}`;
  }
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
    if ((res.status === 404 && (history || data?.error !== 'department_not_found')) || res.status === 405 ||
        (history && res.status === 501) || (res.ok && !data)) {
      return json({ ok: true, supported: false });
    }
    if (history && res.ok && data?.ok && data.supported !== false &&
        (data.network_id !== ids[0] || data.scope_id !== scope || !Array.isArray(data.history))) {
      return json({ ok: false, error: 'invalid_history' }, 502);
    }
    if (!data || res.status < 200 || (res.status >= 300 && res.status < 400)) {
      return json({ ok: false }, res.status >= 400 ? res.status : 502);
    }
    return json(data, res.status);
  } catch {
    return json({ ok: false, error: 'hub_unavailable' }, 502);
  }
}
