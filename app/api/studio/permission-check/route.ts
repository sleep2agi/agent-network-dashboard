import { getV3UserToken, requireDashboardAuth } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';
import { verdict } from '@/app/studio/star-data';

const headers={'Cache-Control':'private, no-store'};
const failure=(status:number)=>new Response(null,{status,headers});

export async function GET(req:Request) {
  const denied=await requireDashboardAuth();
  if (denied || !await getV3UserToken()) return failure(401);
  const params=new URL(req.url).searchParams;
  const query=new URLSearchParams();
  for (const key of ['from','to','network_id']) {
    const value=params.get(key);
    if (!value?.trim() || value.length>200 || params.getAll(key).length!==1) return failure(400);
    query.set(key,value);
  }
  if (query.get('from')===query.get('to')) return failure(400);
  try {
    const upstream=await hubFetch(`/api/studio/permission-check?${query}`,{
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000),
    });
    if (!upstream.ok) return failure([400,401,403,404].includes(upstream.status)?upstream.status:502);
    const result=await upstream.json();
    if (result?.ok!==true) return failure(502);
    return Response.json({ok:true,forward:{status:verdict(result.forward?.status)},reverse:{status:verdict(result.reverse?.status)}},{headers});
  } catch { return failure(502); }
}
