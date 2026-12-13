import { getV3UserToken, requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { projectEmployee } from '@/app/lib/employee-profile';

const HUB_URL = process.env.COMMHUB_URL || 'http://127.0.0.1:9200';
const headers = { 'Cache-Control': 'private, no-store' };
const fail = (status: number) => Response.json({ok:false}, {status,headers});

export async function GET(req: Request, {params}: {params: Promise<{ref:string}>}) {
  const denied = await requireDashboardAuth();
  if (denied) return denied;
  const token = await getV3UserToken();
  if (!token) return fail(401);
  const { ref } = await params;
  const network = new URL(req.url).searchParams.get('network_id')?.trim();
  if (!network || !ref.trim() || ref === '.' || ref === '..' || !/^[^\x00-\x1f/\\]{1,120}$/.test(ref)) return fail(400);
  try {
    const url = new URL(`/api/nodes/${encodeURIComponent(ref)}/profile-card`, HUB_URL);
    url.searchParams.set('network_id', network);
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` }, cache:'no-store', redirect:'error',
      signal:AbortSignal.any([req.signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) return fail(response.status);
    const profile = projectEmployee(await response.json(),ref,network);
    return profile ? Response.json({ok:true,profile},{headers}) : fail(502);
  } catch {
    return fail(502);
  }
}
