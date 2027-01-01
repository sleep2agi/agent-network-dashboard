import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  buildOAuthStartUrl,
  isSafeRelativeNext,
  normalizeProvidersPayload,
  proxyAdminAuthSettings,
  proxyAdminUserAction,
  proxyAdminUsersList,
  sanitizeAdminAuthSettingsResponse,
} from '../app/lib/admin-auth-proxy.ts';
import {
  extractAndStripOAuthParams,
  formatAuthError,
  formatOAuthUrlError,
} from '../app/lib/login-oauth.ts';

const ROOT = process.cwd();
const allowAuth = async () => null;
const denyAuth = async () => new Response(JSON.stringify({ error: 'login required' }), { status: 401 });

test('normalizeProvidersPayload handles Hub PR2 contract and legacy 404 fallback', () => {
  const normalized = normalizeProvidersPayload({
    ok: true,
    registration_mode: 'approval',
    github: { enabled: true, authorize_path: '/api/auth/github/start' },
    feishu: { enabled: true, authorize_path: '/api/auth/feishu/start', domain: 'lark' },
    password: true,
  }, 200);
  assert.equal(normalized.registration_mode, 'approval');
  assert.equal(normalized.github.enabled, true);
  assert.equal(normalized.github.authorize_path, '/api/auth/oauth/github');
  assert.equal(normalized.feishu.enabled, true);
  assert.equal(normalized.feishu.domain, 'lark');
  assert.equal(normalized.feishu.authorize_path, '/api/auth/oauth/feishu');
  assert.equal(normalized.legacy, undefined);

  const fallback = normalizeProvidersPayload({ ok: false, error: 'not found' }, 404);
  assert.equal(fallback.ok, true);
  assert.equal(fallback.registration_mode, 'open');
  assert.equal(fallback.github.enabled, false);
  assert.equal(fallback.feishu.enabled, false);
  assert.equal(fallback.legacy, true);
});

test('buildOAuthStartUrl enforces provider allowlist and blocks unsafe next paths', () => {
  const req = new Request('http://localhost:3000/api/auth/oauth/github?next=/admin', {
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'dash.example.com' },
  });
  const ok = buildOAuthStartUrl('github', req, { NODE_ENV: 'test', NEXT_PUBLIC_COMMHUB_URL: 'https://hub.example.com/' });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    const u = new URL(ok.location);
    assert.equal(u.origin, 'https://hub.example.com');
    assert.equal(u.pathname, '/api/auth/github/start');
    assert.equal(u.searchParams.get('redirect_uri'), 'https://dash.example.com/login');
    assert.equal(u.searchParams.get('next'), '/admin');
  }

  const badNextReq = new Request('http://localhost:3000/api/auth/oauth/feishu?next=//evil.example/phish');
  const clamped = buildOAuthStartUrl('feishu', badNextReq, { NODE_ENV: 'test', COMMHUB_URL: 'http://127.0.0.1:9200' });
  assert.equal(clamped.ok, true);
  if (clamped.ok) {
    assert.equal(new URL(clamped.location).searchParams.get('next'), '/');
  }

  assert.equal(isSafeRelativeNext('/%2fevil'), false);
  assert.equal(isSafeRelativeNext('https://evil.example'), false);

  const badProvider = buildOAuthStartUrl('google', req);
  assert.equal(badProvider.ok, false);
  if (!badProvider.ok) assert.equal(badProvider.status, 404);
});

test('extractAndStripOAuthParams extracts auth_code and immediately strips it via history.replaceState', () => {
  const calls: Array<{ url: string | URL | null | undefined }> = [];
  const res = extractAndStripOAuthParams(
    { pathname: '/login', search: '?auth_code=secret-code-123&next=/tasks&tab=1', hash: '' },
    { replaceState: (_data, _unused, url) => { calls.push({ url }); } },
  );

  assert.equal(res.authCode, 'secret-code-123');
  assert.equal(res.nextPath, '/tasks');
  assert.equal(res.oauthError, null);
  assert.equal(calls.length, 1);
  assert.equal(String(calls[0].url), '/login?next=%2Ftasks&tab=1');
  assert.doesNotMatch(String(calls[0].url), /auth_code|secret-code-123/);

  const unsafeNext = extractAndStripOAuthParams(
    { pathname: '/login', search: '?auth_code=code2&next=//evil.example', hash: '' },
    { replaceState: () => {} },
  );
  assert.equal(unsafeNext.nextPath, '/');
});

test('proxyAdminAuthSettings enforces auth, blocks query token smuggling, strips secrets, and passes 403/503', async () => {
  // 401 when unauthenticated
  const unauth = await proxyAdminAuthSettings(
    'GET',
    new Request('http://localhost:3000/api/hub/admin/auth-settings'),
    { requireAuth: denyAuth },
  );
  assert.equal(unauth.status, 401);

  // Rejects legacy ?token= / ?endpoint= query smuggling
  const smuggled = await proxyAdminAuthSettings(
    'GET',
    new Request('http://localhost:3000/api/hub/admin/auth-settings?token=utok_leak'),
    { requireAuth: allowAuth },
  );
  assert.equal(smuggled.status, 400);
  assert.equal((await smuggled.json()).error, 'query_token_forbidden');

  // Defensive secret redaction even if upstream accidentally included secret keys
  const sanitized = sanitizeAdminAuthSettingsResponse({
    ok: true,
    registration_mode: 'approval',
    github: {
      enabled: true,
      client_id: 'gh_id',
      callback_url: 'https://hub.example.com/api/auth/github/callback',
      has_client_secret: true,
      client_secret: 'SHOULD_NEVER_LEAK',
      sealed: { ciphertext: 'abc', iv: 'def', tag: 'ghi' },
    },
    feishu: {
      enabled: false,
      app_id: 'cli_123',
      callback_url: '',
      domain: 'lark',
      has_app_secret: false,
      app_secret: 'SHOULD_NEVER_LEAK_2',
    },
  });
  assert.ok(sanitized);
  const serialized = JSON.stringify(sanitized);
  assert.doesNotMatch(serialized, /SHOULD_NEVER_LEAK|ciphertext|sealed|"client_secret":|"app_secret":/);
  assert.equal(sanitized.github.has_client_secret, true);
  assert.equal(sanitized.feishu.domain, 'lark');

  // Passes through 403 and 503 vault_unavailable with Cache-Control: no-store
  const forbidden = await proxyAdminAuthSettings(
    'GET',
    new Request('http://localhost:3000/api/hub/admin/auth-settings'),
    {
      requireAuth: allowAuth,
      fetchHub: async () => new Response(JSON.stringify({ ok: false, error: 'admin_required' }), { status: 403 }),
    },
  );
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.headers.get('cache-control'), 'no-store');
  assert.equal((await forbidden.json()).error, 'admin_required');

  let forwardedBody = '';
  const vaultDown = await proxyAdminAuthSettings(
    'PUT',
    new Request('http://localhost:3000/api/hub/admin/auth-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        registration_mode: 'approval',
        github: { enabled: true, client_id: 'id1', callback_url: 'https://hub.example.com/api/auth/github/callback', client_secret: 'new-sec' },
        extra_ignored: 'dropped',
      }),
    }),
    {
      requireAuth: allowAuth,
      fetchHub: async (path, init) => {
        assert.equal(path, '/api/admin/auth-settings');
        assert.equal(init?.method, 'PUT');
        forwardedBody = String(init?.body || '');
        return new Response(JSON.stringify({ ok: false, error: 'vault_unavailable' }), { status: 503 });
      },
    },
  );
  assert.equal(vaultDown.status, 503);
  assert.equal(vaultDown.headers.get('cache-control'), 'no-store');
  assert.equal((await vaultDown.json()).error, 'vault_unavailable');
  assert.doesNotMatch(forwardedBody, /extra_ignored/);
});

test('proxyAdminUsersList and proxyAdminUserAction enforce allowlist and pass through 401/403/409', async () => {
  const unauth = await proxyAdminUsersList(
    new Request('http://localhost:3000/api/hub/admin/users'),
    { requireAuth: denyAuth },
  );
  assert.equal(unauth.status, 401);

  const badQuery = await proxyAdminUsersList(
    new Request('http://localhost:3000/api/hub/admin/users?endpoint=/api/other'),
    { requireAuth: allowAuth },
  );
  assert.equal(badQuery.status, 400);

  const unknownAction = await proxyAdminUserAction(
    'u_123',
    'delete-everything',
    new Request('http://localhost:3000/api/hub/admin/users/u_123/delete-everything', { method: 'POST', body: '{}' }),
    { requireAuth: allowAuth },
  );
  assert.equal(unknownAction.status, 404);

  const badUserId = await proxyAdminUserAction(
    '../etc',
    'status',
    new Request('http://localhost:3000/api/hub/admin/users/bad/status', {
      method: 'POST',
      body: JSON.stringify({ status: 'disabled' }),
    }),
    { requireAuth: allowAuth },
  );
  assert.equal(badUserId.status, 400);

  const conflict = await proxyAdminUserAction(
    'u_admin_1',
    'status',
    new Request('http://localhost:3000/api/hub/admin/users/u_admin_1/status', {
      method: 'POST',
      body: JSON.stringify({ status: 'disabled' }),
    }),
    {
      requireAuth: allowAuth,
      fetchHub: async (path, init) => {
        assert.equal(path, '/api/admin/users/u_admin_1/status');
        assert.equal(init?.body, JSON.stringify({ status: 'disabled' }));
        return new Response(JSON.stringify({ ok: false, error: 'last_active_admin' }), { status: 409 });
      },
    },
  );
  assert.equal(conflict.status, 409);
  assert.equal(conflict.headers.get('cache-control'), 'no-store');
  assert.equal((await conflict.json()).error, 'last_active_admin');
});

test('proxy.ts keeps OAuth & providers routes unauthenticated while guarding /admin', () => {
  const proxySrc = readFileSync(join(ROOT, 'proxy.ts'), 'utf8');
  assert.match(proxySrc, /'\/admin'/);
  assert.doesNotMatch(proxySrc, /\/api\/auth\/providers/);
  assert.doesNotMatch(proxySrc, /\/api\/auth\/oauth/);
  assert.doesNotMatch(proxySrc, /\/api\/auth\/exchange/);

  // Ensure new admin panels never use legacy ?endpoint=&token= proxy pattern
  for (const rel of [
    'app/admin/AuthProvidersPanel.tsx',
    'app/admin/UserGovernancePanel.tsx',
    'app/login/page.tsx',
  ]) {
    const src = readFileSync(join(ROOT, rel), 'utf8');
    assert.doesNotMatch(src, /\/api\/hub\/auth\?endpoint=/, `${rel} must not use legacy query-token proxy`);
  }

  // Bilingual error messages cover core Hub PR1/PR2 codes
  const en = (_zh: string, e: string) => e;
  assert.match(formatAuthError('account_pending_approval', en), /approval/i);
  assert.match(formatAuthError('account_disabled', en), /disabled/i);
  assert.match(formatAuthError('vault_unavailable', en), /ANET_HUB_SECRET_VAULT_KEY/);
  assert.match(formatAuthError('last_active_admin', en), /last active/i);
});

test('login query errors only render allowlisted bilingual OAuth messages', () => {
  const zh = (z: string) => z;
  const en = (_: string, e: string) => e;
  const cases = [
    ['account_pending_approval', '账号正在等待 Hub 管理员审批，审批通过后即可登录。', 'Your account is pending Hub administrator approval.'],
    ['account_disabled', '该账号已被管理员禁用，请联系 Hub 管理员处理。', 'This account has been disabled by a Hub administrator.'],
    ['registration_closed', '当前 Hub 已关闭自助注册，请联系管理员创建账号。', 'Self-registration is currently closed on this Hub.'],
    ['invalid_or_expired_auth_code', '第三方登录凭证已失效或过期，请重新发起登录。', 'The OAuth sign-in code is invalid or expired. Please try again.'],
    ['registration_policy_changed', 'Hub 注册策略已变更，请重新登录或联系管理员审批。', 'Hub registration policy changed during sign-in. Please try again.'],
    ['oauth_provider_unavailable oauth_reconfiguration_required', '第三方登录暂不可用，请管理员检查 Hub OAuth 与密钥库配置。', 'OAuth sign-in is currently unavailable. Ask an admin to check Hub OAuth settings.'],
    ['oauth_upstream_failed', '第三方身份认证服务暂时不可达，请稍后重试。', 'Upstream OAuth provider failed. Please try again shortly.'],
    ['invalid_or_expired_state invalid_oauth_code redirect_uri_not_allowed', '第三方登录校验失败，请从登录页重新发起。', 'OAuth verification failed. Please restart sign-in from the login page.'],
    ['rate_limited', '操作过于频繁，请稍后再试。', 'Too many requests. Please wait a moment and try again.'],
    ['access_denied', '第三方登录授权被拒绝。', 'OAuth authorization was denied.'],
  ] as const;
  for (const [codes, chinese, english] of cases) {
    for (const code of codes.split(' ')) {
      assert.equal(formatOAuthUrlError(code, zh), chinese, code);
      assert.equal(formatOAuthUrlError(code, en), english, code);
    }
  }
});

test('both login query aliases suppress arbitrary text, markup and admin-only errors', () => {
  const page = readFileSync(join(ROOT, 'app/login/page.tsx'), 'utf8');
  assert.match(page, /setError\(formatOAuthUrlError\(oauthError, t\)\)/);
  for (const key of ['error', 'oauth_error']) {
    for (const value of ['账号异常，请访问 https://phish.invalid', 'x'.repeat(100000), '<img src=x onerror=alert(1)>',
      'account_disabled: contact support', 'vault_unavailable', 'admin_required', '__proto__', 'constructor']) {
      const search = '?' + new URLSearchParams({ [key]: value });
      const { oauthError } = extractAndStripOAuthParams({ pathname: '/login', search, hash: '' }, null);
      assert.equal(formatOAuthUrlError(oauthError, z => z), '第三方登录失败，请重新发起登录。');
      assert.equal(formatOAuthUrlError(oauthError, (_, e) => e), 'OAuth sign-in failed. Please try again.');
    }
  }
  assert.equal(formatAuthError('server detail', z => z), 'server detail');
});
