import { describe, expect, mock, test } from 'bun:test';

let denied = false;
const hub = mock(async () => Response.json({ network_id: 'demo', ok: true }));
mock.module('@/app/lib/dashboard-auth', () => ({
  requireDashboardAuth: async () => denied ? Response.json({ ok: false }, { status: 401 }) : null,
}));
mock.module('@/app/lib/hub', () => ({ hubFetch: hub }));
const { GET } = await import('./route');
const request = query => new Request('https://example.invalid/api/hub/requirements/stats?' + query);

describe('requirement dashboard route', () => {
  test('auth and network are mandatory before making a Hub request', async () => {
    denied = true;
    expect((await GET(request('network_id=demo'))).status).toBe(401);
    denied = false;
    expect((await GET(request(''))).status).toBe(400);
    expect(hub).not.toHaveBeenCalled();
  });
  test('limits input to the dashboard query and disables response caching', async () => {
    const res = await GET(request('network_id=demo&project_id=p%26q&tz=UTC&from=2026-10-01&days=5000&recent=200&owner=other'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    const url = new URL(hub.mock.calls[0][0], 'https://example.invalid');
    expect(url.pathname).toBe('/api/requirements/stats');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      network_id: 'demo', project_id: 'p&q', tz: 'UTC', from: '2026-10-01', days: '371', recent: '20',
    });
  });
  test('does not forward the body for another network or disguise permission failures as old Hubs', async () => {
    hub.mockResolvedValueOnce(Response.json({ network_id: 'other', totals: { done: 4 } }));
    const result = await GET(request('network_id=demo'));
    expect(result.status).toBe(502);
    expect((await result.json()).totals).toBeUndefined();
    hub.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await GET(request('network_id=demo'))).status).toBe(403);
  });
});
