import { NextResponse } from 'next/server';
import {
  DASHBOARD_SESSION_CLEAR_COOKIE_OPTIONS,
  DASHBOARD_SESSION_COOKIE,
  getV3UserToken,
  requireDashboardAuth,
} from '@/app/lib/dashboard-auth';
import { forwardTaskFrontToHub, isValidFrontTaskId } from '@/app/lib/task-queue-front';

const HUB_URL = process.env.COMMHUB_URL || 'http://127.0.0.1:9200';

function withClearedSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(DASHBOARD_SESSION_COOKIE, '', DASHBOARD_SESSION_CLEAR_COOKIE_OPTIONS);
  return response;
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authFailure = await requireDashboardAuth();
  if (authFailure) {
    return withClearedSessionCookie(NextResponse.json(
      { ok: false, error: 'login required', detail: '登录状态已失效，请重新登录', relogin: true },
      { status: 401 },
    ));
  }

  const { id } = await params;
  if (!isValidFrontTaskId(id)) {
    return NextResponse.json(
      { ok: false, error: 'invalid_task_id', message: '无效的消息 ID' },
      { status: 400 },
    );
  }

  const userToken = await getV3UserToken();
  if (!userToken) {
    return withClearedSessionCookie(NextResponse.json(
      { ok: false, error: 'login required', detail: '登录状态已失效，请重新登录', relogin: true },
      { status: 401 },
    ));
  }

  let clientRequestId: string | null = null;
  const rawBody = await req.text().catch(() => '');
  if (rawBody.trim().length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { ok: false, error: 'invalid_json', message: '请求格式无效' },
        { status: 400 },
      );
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { ok: false, error: 'invalid_input', message: '请求格式无效' },
        { status: 400 },
      );
    }
    const rawCid = (parsed as { client_request_id?: unknown }).client_request_id;
    if (rawCid !== undefined && rawCid !== null) {
      if (typeof rawCid !== 'string' || !rawCid.trim() || rawCid.trim().length > 200) {
        return NextResponse.json(
          { ok: false, error: 'invalid_client_request_id', message: '无效的请求标识' },
          { status: 400 },
        );
      }
      clientRequestId = rawCid.trim();
    }
  }

  const result = await forwardTaskFrontToHub({
    hubUrl: HUB_URL,
    taskId: id,
    userToken,
    clientRequestId,
  });
  const response = NextResponse.json(result.body, { status: result.status });
  return result.clearCookie ? withClearedSessionCookie(response) : response;
}
