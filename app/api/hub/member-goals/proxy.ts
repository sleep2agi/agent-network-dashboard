import { requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';
import { goalPatch } from '@/app/org/member-goal';

const headers = { 'Cache-Control': 'private, no-store' };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });

export async function memberGoals(req: Request, user?: string, auth = requireDashboardAuth, forward = hubFetch) {
  if (await auth()) return json({ ok: false, error: 'login_required' }, 401);
  const ids = new URL(req.url).searchParams.getAll('network_id');
  if (ids.length !== 1 || !/^[A-Za-z0-9_-]{1,64}$/.test(ids[0]) ||
      (user !== undefined && !/^(me|u_[A-Za-z0-9_-]{1,64})$/.test(user))) {
    return json({ ok: false, error: 'invalid_target' }, 400);
  }
  const path = `/api/networks/${ids[0]}/member-goals${user ? `/${user}` : ''}`;
  const init: RequestInit = { method: req.method, redirect: 'manual' };
  if (req.method === 'PUT') {
    const patch = goalPatch(await req.json().catch(() => null));
    if (!user || !patch) return json({ ok: false, error: 'invalid_member_goal' }, 400);
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(patch);
  }
  try {
    const res = await forward(path, init);
    const data = await res.json().catch(() => null);
    if ((res.status === 404 && data?.error !== 'member_not_found') || res.status === 405 || (res.ok && !data)) {
      return json({ ok: true, supported: false });
    }
    if (!data || (res.status >= 300 && res.status < 400)) return json({ ok: false }, res.status >= 400 ? res.status : 502);
    return json(data, res.status);
  } catch {
    return json({ ok: false, error: 'hub_unavailable' }, 502);
  }
}
