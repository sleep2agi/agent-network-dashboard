import { buildOAuthStartUrl, jsonNoStore } from '@/app/lib/admin-auth-proxy';

/**
 * Unauthenticated redirect entry for GitHub / Feishu (Lark) OAuth.
 * Redirects the browser directly to Hub `/api/auth/<provider>/start` so the
 * Hub's browser-bound PKCE cookie (`anet_pkce_*`) is stored on Hub's origin.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params;
  const built = buildOAuthStartUrl(provider, req);
  if (!built.ok) {
    return jsonNoStore({ ok: false, error: built.error }, built.status);
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: built.location,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
