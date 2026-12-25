import { requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';

const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});
const identifier = /^[A-Za-z0-9_-]{1,128}$/;

export async function proxyChatUsage(req: Request, task?: string, auth = requireDashboardAuth, forward = hubFetch) {
  if (await auth()) return json({ ok: false, error: 'login_required' }, 401);
  const params = new URL(req.url).searchParams;
  const one = (key: string) => params.getAll(key).length === 1 ? params.get(key)! : '';
  const network = one('network_id');
  const node = one('node_id');
  const session = one('session_key');
  if (!identifier.test(network) || network === 'all' || (task !== undefined
    ? !identifier.test(task) : !identifier.test(node) || !session.trim())) {
    return json({ ok: false, error: 'invalid_scope' }, 400);
  }
  const query = new URLSearchParams({ network_id: network });
  if (task && one('include_session') === '1') query.set('include_session', '1');
  if (!task) {
    query.set('node_id', node);
    query.set('session_key', session);
  }
  const path = task ? `/api/tasks/${task}/token-usage` : '/api/sessions/token-usage';
  try {
    const res = await forward(`${path}?${query}`, { redirect: 'manual', signal: req.signal });
    if (res.status === 404 || res.status === 405) return json({ ok: true, supported: false, has_turn_usage: false });
    if (!res.ok) return json({ ok: false }, res.status >= 400 ? res.status : 502);
    const data = await res.json();
    if (!data?.ok || data.network_id !== network || (task
      ? data.task_id !== task
      : data.node_id !== node || data.session_key !== session)) return json({ ok: false }, 502);
    return json(data);
  } catch {
    return json({ ok: false }, 502);
  }
}
