import { NextResponse } from 'next/server';
import { DASHBOARD_SESSION_COOKIE } from '@/app/lib/dashboard-auth';
import { hubFetch } from '@/app/lib/hub';
import { jsonNoStore } from '@/app/lib/admin-auth-proxy';

/**
 * Unauthenticated BFF exchange endpoint for one-time OAuth `auth_code`.
 * Exchanges `auth_code` server-to-server with Hub `POST /api/auth/exchange`
 * and stores the resulting V3 user token in the HttpOnly session cookie.
 */
export async function POST(req: Request) {
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonNoStore({ ok: false, error: 'invalid_json' }, 400);
    }
    const rawCode = body && typeof body === 'object' && typeof (body as Record<string, unknown>).auth_code === 'string'
      ? ((body as Record<string, unknown>).auth_code as string).trim()
      : '';
    if (!rawCode) {
      return jsonNoStore({ ok: false, error: 'invalid_or_expired_auth_code' }, 400);
    }

    const res = await hubFetch('/api/auth/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auth_code: rawCode }),
    });
    const data = await res.json().catch(() => null);

    if (!res.ok || !data?.ok || !data?.token) {
      return jsonNoStore(
        { ok: false, error: data?.error || 'invalid_or_expired_auth_code' },
        res.ok ? 401 : res.status,
      );
    }

    let networks: unknown[] = [];
    let currentNetwork: string | null = data.network_id || null;
    try {
      const meRes = await hubFetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${data.token}` },
      });
      const meContentType = meRes.headers.get('content-type') || '';
      if (meRes.ok && meContentType.includes('application/json')) {
        const meData = await meRes.json();
        networks = meData.networks || [];
        currentNetwork = meData.current_network?.network_id || meData.networks?.[0]?.network_id || currentNetwork;
      }
    } catch {
      // Login remains valid even if profile enrichment fails.
    }

    const response = NextResponse.json(
      {
        ok: true,
        user: data.user,
        token: data.token,
        network_id: currentNetwork,
        networks,
        provider: data.provider || null,
        is_new_user: Boolean(data.is_new_user),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );

    const proto = req.headers.get('x-forwarded-proto') || new URL(req.url).protocol.replace(':', '');
    const isHttps = proto === 'https';
    response.cookies.set(DASHBOARD_SESSION_COOKIE, `v3:${data.token}`, {
      httpOnly: true,
      secure: isHttps && process.env.COOKIE_INSECURE !== '1',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24,
    });
    return response;
  } catch (e: unknown) {
    return jsonNoStore(
      { ok: false, error: 'hub_unreachable', detail: e instanceof Error ? e.message : String(e) },
      502,
    );
  }
}
