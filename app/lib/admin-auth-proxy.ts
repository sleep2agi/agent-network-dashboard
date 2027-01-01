export const NO_STORE_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
} as const;

export const ADMIN_USER_ACTIONS = new Set(['status', 'reset-password', 'revoke-sessions']);
export const OAUTH_PROVIDERS = new Set(['github', 'feishu']);

const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const UNSAFE_NEXT_RE = /%(?:2f|5c|0a|0d)/i;

export type RegistrationMode = 'open' | 'approval' | 'closed';
export type FeishuDomain = 'feishu' | 'lark';

export interface AuthProvidersSummary {
  ok: true;
  registration_mode: RegistrationMode;
  github: {
    enabled: boolean;
    authorize_path: string;
  };
  feishu: {
    enabled: boolean;
    authorize_path: string;
    domain: FeishuDomain;
  };
  providers: Array<{ id: string; enabled: boolean; auth_url?: string }>;
  legacy?: boolean;
}

export interface SanitizedAdminAuthSettings {
  ok: true;
  registration_mode: RegistrationMode;
  github: {
    enabled: boolean;
    client_id: string;
    callback_url: string;
    has_client_secret: boolean;
  };
  feishu: {
    enabled: boolean;
    app_id: string;
    callback_url: string;
    domain: FeishuDomain;
    has_app_secret: boolean;
  };
}

export interface AdminProxyDeps {
  requireAuth?: () => Promise<Response | null>;
  fetchHub?: (path: string, init?: RequestInit) => Promise<Response>;
}

async function getRequireAuth(deps?: AdminProxyDeps): Promise<() => Promise<Response | null>> {
  return deps?.requireAuth ?? (await import('./dashboard-auth')).requireDashboardAuth;
}

async function getFetchHub(deps?: AdminProxyDeps): Promise<(path: string, init?: RequestInit) => Promise<Response>> {
  return deps?.fetchHub ?? (await import('./hub')).hubFetch;
}

export function jsonNoStore(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: NO_STORE_HEADERS,
  });
}

export function isSafeRelativeNext(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  if (!value.startsWith('/') || value.startsWith('//')) return false;
  if (/[\x00-\x1f\x7f\\]/.test(value)) return false;
  if (UNSAFE_NEXT_RE.test(value)) return false;
  return true;
}

export function resolvePublicHubOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (
    env.NEXT_PUBLIC_COMMHUB_URL
    || env.COMMHUB_PUBLIC_URL
    || env.COMMHUB_URL
    || 'http://127.0.0.1:9200'
  ).trim();
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.origin;
    }
  } catch {
    // Fall through to safe localhost default.
  }
  return 'http://127.0.0.1:9200';
}

export function resolveDashboardOrigin(req: Request): string {
  const fallback = new URL(req.url).origin;
  const rawProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const rawHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
    || req.headers.get('host')?.split(',')[0]?.trim();
  if (!rawHost || /[\s/@\\]/.test(rawHost)) return fallback;
  const proto = rawProto === 'https' || rawProto === 'http'
    ? rawProto
    : new URL(req.url).protocol.replace(':', '');
  try {
    return new URL(`${proto}://${rawHost}`).origin;
  } catch {
    return fallback;
  }
}

export function buildOAuthStartUrl(
  provider: string,
  req: Request,
  env: NodeJS.ProcessEnv = process.env,
): { ok: true; location: string } | { ok: false; status: number; error: string } {
  if (!OAUTH_PROVIDERS.has(provider)) {
    return { ok: false, status: 404, error: 'unsupported_oauth_provider' };
  }
  const url = new URL(req.url);
  const rawNext = url.searchParams.get('next') ?? '/';
  const safeNext = isSafeRelativeNext(rawNext) ? rawNext : '/';
  const dashboardOrigin = resolveDashboardOrigin(req);
  const redirectUri = `${dashboardOrigin}/login`;
  const hubOrigin = resolvePublicHubOrigin(env);
  const target = new URL(`/api/auth/${provider}/start`, hubOrigin);
  target.searchParams.set('redirect_uri', redirectUri);
  target.searchParams.set('next', safeNext);
  return { ok: true, location: target.toString() };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseMode(value: unknown): RegistrationMode {
  return value === 'open' || value === 'approval' || value === 'closed' ? value : 'open';
}

function parseFeishuDomain(value: unknown): FeishuDomain {
  return value === 'lark' ? 'lark' : 'feishu';
}

export function normalizeProvidersPayload(raw: unknown, status: number): AuthProvidersSummary {
  const rec = asRecord(raw);
  if (status < 200 || status >= 300 || !rec || rec.ok !== true) {
    return {
      ok: true,
      registration_mode: 'open',
      github: { enabled: false, authorize_path: '/api/auth/oauth/github' },
      feishu: { enabled: false, authorize_path: '/api/auth/oauth/feishu', domain: 'feishu' },
      providers: [{ id: 'password', enabled: true }],
      legacy: true,
    };
  }
  const githubRec = asRecord(rec.github);
  const feishuRec = asRecord(rec.feishu);
  const githubEnabled = githubRec?.enabled === true;
  const feishuEnabled = feishuRec?.enabled === true;
  const feishuDomain = parseFeishuDomain(feishuRec?.domain);
  return {
    ok: true,
    registration_mode: parseMode(rec.registration_mode),
    github: {
      enabled: githubEnabled,
      authorize_path: '/api/auth/oauth/github',
    },
    feishu: {
      enabled: feishuEnabled,
      authorize_path: '/api/auth/oauth/feishu',
      domain: feishuDomain,
    },
    providers: [
      { id: 'password', enabled: rec.password !== false },
      { id: 'github', enabled: githubEnabled, auth_url: '/api/auth/oauth/github' },
      { id: 'feishu', enabled: feishuEnabled, auth_url: '/api/auth/oauth/feishu' },
    ],
  };
}

/**
 * Strip any secret-bearing fields defensively so admin settings responses
 * can never echo plaintext client_secret / app_secret or sealed ciphertexts.
 */
export function sanitizeAdminAuthSettingsResponse(raw: unknown): SanitizedAdminAuthSettings | null {
  const rec = asRecord(raw);
  if (!rec || rec.ok !== true) return null;
  const gh = asRecord(rec.github) ?? {};
  const fs = asRecord(rec.feishu) ?? {};
  return {
    ok: true,
    registration_mode: parseMode(rec.registration_mode),
    github: {
      enabled: gh.enabled === true,
      client_id: typeof gh.client_id === 'string' ? gh.client_id : '',
      callback_url: typeof gh.callback_url === 'string' ? gh.callback_url : '',
      has_client_secret: gh.has_client_secret === true,
    },
    feishu: {
      enabled: fs.enabled === true,
      app_id: typeof fs.app_id === 'string' ? fs.app_id : '',
      callback_url: typeof fs.callback_url === 'string' ? fs.callback_url : '',
      domain: parseFeishuDomain(fs.domain),
      has_app_secret: fs.has_app_secret === true,
    },
  };
}

function rejectForbiddenQueryParams(req: Request): Response | null {
  const params = new URL(req.url).searchParams;
  if (params.has('token') || params.has('endpoint')) {
    return jsonNoStore({ ok: false, error: 'query_token_forbidden' }, 400);
  }
  return null;
}

function pickProviderPatch(
  name: 'github' | 'feishu',
  raw: unknown,
): Record<string, unknown> | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const out: Record<string, unknown> = {};
  if (typeof rec.enabled === 'boolean') out.enabled = rec.enabled;
  if (typeof rec.callback_url === 'string') out.callback_url = rec.callback_url;
  if (typeof rec.clear_secret === 'boolean') out.clear_secret = rec.clear_secret;
  if (name === 'github') {
    if (typeof rec.client_id === 'string') out.client_id = rec.client_id;
    if (typeof rec.client_secret === 'string' && rec.client_secret.length > 0) {
      out.client_secret = rec.client_secret;
    }
  } else {
    if (typeof rec.app_id === 'string') out.app_id = rec.app_id;
    if (rec.domain === 'feishu' || rec.domain === 'lark') out.domain = rec.domain;
    if (typeof rec.app_secret === 'string' && rec.app_secret.length > 0) {
      out.app_secret = rec.app_secret;
    }
  }
  return out;
}

export async function proxyAdminAuthSettings(
  method: 'GET' | 'PUT',
  req: Request,
  deps?: AdminProxyDeps,
): Promise<Response> {
  const requireAuth = await getRequireAuth(deps);
  const authFailure = await requireAuth();
  if (authFailure) return authFailure;

  const queryFailure = rejectForbiddenQueryParams(req);
  if (queryFailure) return queryFailure;

  try {
    const fetchHub = await getFetchHub(deps);
    if (method === 'GET') {
      const res = await fetchHub('/api/admin/auth-settings', { method: 'GET' });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        const sanitized = sanitizeAdminAuthSettingsResponse(data);
        if (sanitized) return jsonNoStore(sanitized, res.status);
        return jsonNoStore({ ok: false, error: 'invalid_hub_response' }, 502);
      }
      return jsonNoStore(
        asRecord(data) ?? { ok: false, error: `hub_status_${res.status}` },
        res.status,
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonNoStore({ ok: false, error: 'invalid_json' }, 400);
    }
    const rec = asRecord(rawBody);
    if (!rec) return jsonNoStore({ ok: false, error: 'invalid_json' }, 400);

    const payload: Record<string, unknown> = {};
    if (rec.registration_mode !== undefined) {
      if (
        rec.registration_mode !== 'open'
        && rec.registration_mode !== 'approval'
        && rec.registration_mode !== 'closed'
      ) {
        return jsonNoStore({ ok: false, error: 'invalid_registration_mode' }, 400);
      }
      payload.registration_mode = rec.registration_mode;
    }
    if (rec.github !== undefined) {
      const patch = pickProviderPatch('github', rec.github);
      if (!patch) return jsonNoStore({ ok: false, error: 'invalid_github' }, 400);
      payload.github = patch;
    }
    if (rec.feishu !== undefined) {
      const patch = pickProviderPatch('feishu', rec.feishu);
      if (!patch) return jsonNoStore({ ok: false, error: 'invalid_feishu' }, 400);
      payload.feishu = patch;
    }

    const res = await fetchHub('/api/admin/auth-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) {
      const sanitized = sanitizeAdminAuthSettingsResponse(data);
      if (sanitized) return jsonNoStore(sanitized, res.status);
      return jsonNoStore({ ok: false, error: 'invalid_hub_response' }, 502);
    }
    return jsonNoStore(
      asRecord(data) ?? { ok: false, error: `hub_status_${res.status}` },
      res.status,
    );
  } catch (e: unknown) {
    return jsonNoStore(
      { ok: false, error: 'hub_unreachable', detail: e instanceof Error ? e.message : String(e) },
      502,
    );
  }
}

export async function proxyAdminUsersList(req: Request, deps?: AdminProxyDeps): Promise<Response> {
  const requireAuth = await getRequireAuth(deps);
  const authFailure = await requireAuth();
  if (authFailure) return authFailure;

  const queryFailure = rejectForbiddenQueryParams(req);
  if (queryFailure) return queryFailure;

  try {
    const fetchHub = await getFetchHub(deps);
    const res = await fetchHub('/api/admin/users', { method: 'GET' });
    const text = await res.text();
    let data: unknown = null;
    try { data = JSON.parse(text); } catch { /* non-json fallback */ }
    if (data && typeof data === 'object') {
      return jsonNoStore(data, res.status);
    }
    return jsonNoStore({ ok: false, error: `hub_status_${res.status}` }, res.status);
  } catch (e: unknown) {
    return jsonNoStore(
      { ok: false, error: 'hub_unreachable', detail: e instanceof Error ? e.message : String(e) },
      502,
    );
  }
}

export async function proxyAdminUserAction(
  userId: string,
  action: string,
  req: Request,
  deps?: AdminProxyDeps,
): Promise<Response> {
  const requireAuth = await getRequireAuth(deps);
  const authFailure = await requireAuth();
  if (authFailure) return authFailure;

  const queryFailure = rejectForbiddenQueryParams(req);
  if (queryFailure) return queryFailure;

  if (!SAFE_USER_ID_RE.test(userId)) {
    return jsonNoStore({ ok: false, error: 'invalid_user_id' }, 400);
  }
  if (!ADMIN_USER_ACTIONS.has(action)) {
    return jsonNoStore({ ok: false, error: 'unsupported_admin_action' }, 404);
  }

  let rawBody: unknown = {};
  const rawText = await req.text().catch(() => '');
  if (rawText.trim().length > 0) {
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return jsonNoStore({ ok: false, error: 'invalid_json' }, 400);
    }
  }
  const rec = asRecord(rawBody);
  if (!rec) return jsonNoStore({ ok: false, error: 'invalid_json' }, 400);

  let forwardBody: Record<string, unknown> = {};
  if (action === 'status') {
    if (rec.status !== 'active' && rec.status !== 'disabled') {
      return jsonNoStore({ ok: false, error: 'invalid_status' }, 400);
    }
    forwardBody = { status: rec.status };
  } else if (action === 'reset-password') {
    const newPassword = typeof rec.new_password === 'string' ? rec.new_password : '';
    if (!newPassword) {
      return jsonNoStore({ ok: false, error: 'invalid_password' }, 400);
    }
    forwardBody = { new_password: newPassword };
  } else {
    forwardBody = {};
  }

  try {
    const fetchHub = await getFetchHub(deps);
    const res = await fetchHub(`/api/admin/users/${encodeURIComponent(userId)}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(forwardBody),
    });
    const text = await res.text();
    let data: unknown = null;
    try { data = JSON.parse(text); } catch { /* non-json */ }
    if (data && typeof data === 'object') {
      return jsonNoStore(data, res.status);
    }
    return jsonNoStore({ ok: false, error: `hub_status_${res.status}` }, res.status);
  } catch (e: unknown) {
    return jsonNoStore(
      { ok: false, error: 'hub_unreachable', detail: e instanceof Error ? e.message : String(e) },
      502,
    );
  }
}
