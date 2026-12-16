import { getV3UserToken, requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';

const reply = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' },
});

export async function proxyAccounts(req: Request, id?: string) {
  // Only V3 sessions can authenticate with Hub. Skip the legacy password-file fallback.
  if (!await getV3UserToken() || await requireDashboardAuth()) return reply({ ok:false }, 401);
  const params = new URL(req.url).searchParams;
  const network = params.get('network_id')?.trim();
  const provider = params.get('provider');
  if (!network || params.getAll('network_id').length !== 1 || params.getAll('provider').length > 1 ||
      (provider !== null && !['openai','grok','antigravity'].includes(provider)) ||
      (id !== undefined && !/^sub_[a-zA-Z0-9_-]+$/.test(id))) return reply({ ok:false }, 400);
  const query = new URLSearchParams({ network_id: network });
  if (provider && !id) query.set('provider',provider);
  try {
    const res = await hubFetch(`/api/hub/subscription-accounts${id ? `/${encodeURIComponent(id)}` : ''}?${query}`, {
      method: id ? 'DELETE' : 'GET', cache:'no-store', redirect:'error', signal:AbortSignal.timeout(12000),
    });
    if (!id && res.status === 404) return reply({ ok:false, unavailable:true }, 404);
    if (!res.ok) return reply({ ok:false }, res.status);
    const data = await res.json();
    if (data?.ok !== true || (!id && (data.network_id !== network || !Array.isArray(data.accounts) ||
        data.accounts.some((a:{network_id:string})=>a.network_id !== network)))) return reply({ ok:false }, 502);
    return reply(data);
  } catch {
    return reply({ ok:false }, 502);
  }
}
