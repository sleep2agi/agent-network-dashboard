import { NextResponse } from 'next/server';
import {
  DASHBOARD_SESSION_CLEAR_COOKIE_OPTIONS,
  DASHBOARD_SESSION_COOKIE,
  getV3UserToken,
  requireDashboardAuth,
} from '@/app/lib/dashboard-auth';
import {
  forwardNodeLifecycleAuditGet,
  NODE_REF_REGEX,
} from '@/app/lib/node-lifecycle-grants';

const HUB_URL = process.env.COMMHUB_URL || 'http://127.0.0.1:9200';

function withClearedSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(DASHBOARD_SESSION_COOKIE, '', DASHBOARD_SESSION_CLEAR_COOKIE_OPTIONS);
  return response;
}

function unauthenticatedResponse(): NextResponse {
  return withClearedSessionCookie(
    NextResponse.json(
      { ok: false, error: 'unauthorized', relogin: true },
      { status: 401 },
    ),
  );
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ ref: string }> },
) {
  const authFailure = await requireDashboardAuth();
  if (authFailure) return unauthenticatedResponse();

  const { ref } = await params;
  if (!ref || !NODE_REF_REGEX.test(ref)) {
    return NextResponse.json({ ok: false, error: 'invalid_ref' }, { status: 400 });
  }

  const userToken = await getV3UserToken();
  if (!userToken) return unauthenticatedResponse();

  const { searchParams } = new URL(req.url);
  const rawLimit = Number(searchParams.get('limit') || '50');
  const limit = Number.isFinite(rawLimit) ? rawLimit : 50;

  const result = await forwardNodeLifecycleAuditGet({
    hubUrl: HUB_URL,
    nodeId: ref,
    userToken,
    limit,
  });
  const response = NextResponse.json(result.body, { status: result.status });
  return result.clearCookie ? withClearedSessionCookie(response) : response;
}
