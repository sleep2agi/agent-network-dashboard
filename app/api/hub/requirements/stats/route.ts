import { requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';

// Keep the viewer's identity and network scope, just like the requirement list.
export async function GET(req: Request) {
  const denied = await requireDashboardAuth();
  if (denied) return denied;

  const input = new URL(req.url).searchParams;
  const network = input.get('network_id')?.trim();
  if (!network) return Response.json({ ok: false, error: 'network_required' }, { status: 400 });
  const params = new URLSearchParams({ network_id: network, days: '371', recent: '20' });
  for (const key of ['tz', 'from', 'project_id']) {
    const value = input.get(key);
    if (value) params.set(key, value);
  }

  try {
    const res = await hubFetch(`/api/requirements/stats?${params}`, { signal: req.signal });
    if (!res.ok) return Response.json({ ok: false }, { status: res.status });
    const data = await res.json();
    if (data?.network_id && data.network_id !== network) {
      return Response.json({ ok: false, error: 'network_mismatch' }, { status: 502 });
    }
    return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ ok: false, error: 'stats_unavailable' }, { status: 502 });
  }
}
