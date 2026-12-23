import { NextResponse } from 'next/server';
import {
  DASHBOARD_SESSION_CLEAR_COOKIE_OPTIONS,
  DASHBOARD_SESSION_COOKIE,
  getV3UserToken,
  requireDashboardAuth,
} from '@/app/lib/dashboard-auth';
import {
  forwardNodeGrantsGet,
  forwardNodeGrantsPut,
  NODE_REF_REGEX,
  validateGrantsPayload,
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
  _req: Request,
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

  const result = await forwardNodeGrantsGet({
    hubUrl: HUB_URL,
    nodeId: ref,
    userToken,
  });
  const response = NextResponse.json(result.body, { status: result.status });
  return result.clearCookie ? withClearedSessionCookie(response) : response;
}

export async function PUT(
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

  let parsedBody: unknown;
  try {
    parsedBody = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }
  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return NextResponse.json({ ok: false, error: 'invalid_input' }, { status: 400 });
  }

  const validated = validateGrantsPayload((parsedBody as { grants?: unknown }).grants);
  if (!validated.ok) {
    return NextResponse.json({ ok: false, error: validated.error }, { status: 400 });
  }

  const result = await forwardNodeGrantsPut({
    hubUrl: HUB_URL,
    nodeId: ref,
    userToken,
    grants: validated.grants,
  });
  const response = NextResponse.json(result.body, { status: result.status });
  return result.clearCookie ? withClearedSessionCookie(response) : response;
}
