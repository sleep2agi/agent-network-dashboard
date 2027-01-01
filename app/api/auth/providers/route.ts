import { hubFetch } from '@/app/lib/hub';
import { jsonNoStore, normalizeProvidersPayload } from '@/app/lib/admin-auth-proxy';

/**
 * Unauthenticated BFF proxy for Hub `GET /api/auth/providers`.
 * Never included in `proxy.ts` matcher so `/login` can query registration_mode
 * and enabled OAuth providers before a session cookie exists.
 */
export async function GET() {
  try {
    const res = await hubFetch('/api/auth/providers', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => null);
    return jsonNoStore(normalizeProvidersPayload(data, res.status), 200);
  } catch {
    return jsonNoStore(normalizeProvidersPayload(null, 502), 200);
  }
}
