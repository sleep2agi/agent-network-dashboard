import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { config as proxyConfig, proxy } from '../proxy.ts';
import { formatChatSendError } from '../app/lib/chat-send-state.ts';
import { buildHubSendFailure, parseHubErrorPayload } from '../app/lib/hub-send-recovery.ts';

const ROOT = join(import.meta.dirname, '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

test('proxy.ts matcher protects /legion, /org, /studio, /providers and their subroutes', () => {
  const matcher = new Set(proxyConfig.matcher);
  for (const required of [
    '/',
    '/nodes',
    '/nodes/:path*',
    '/tasks',
    '/tasks/:path*',
    '/messages',
    '/legion',
    '/legion/:path*',
    '/org',
    '/org/:path*',
    '/studio',
    '/studio/:path*',
    '/providers',
    '/providers/:path*',
  ]) {
    assert.ok(matcher.has(required), `proxy.ts matcher missing ${required}`);
  }
});

test('proxy() redirects unauthenticated visitors on /legion, /org, /studio, /providers to /login and lets cookie holders pass', () => {
  const paths = ['/legion', '/legion/3d', '/legion/org', '/legion/plaza', '/org', '/studio', '/providers'];
  for (const path of paths) {
    const anonReq = new NextRequest(`http://localhost:3000${path}`);
    const anonRes = proxy(anonReq);
    assert.equal(anonRes.status, 307, `no-cookie ${path} must redirect`);
    assert.equal(new URL(anonRes.headers.get('location') || '').pathname, '/login');

    const authedReq = new NextRequest(`http://localhost:3000${path}`, {
      headers: { cookie: 'anet_dashboard_session=v3:utok_sample_session_token' },
    });
    const authedRes = proxy(authedReq);
    assert.notEqual(authedRes.status, 307, `with-cookie ${path} must not be redirected`);
  }
});

test('buildHubSendFailure clears dashboard cookie on 401 and passes through structured 409/403 rejections', () => {
  const auth401 = buildHubSendFailure({
    status: 401,
    code: 'invalid_token',
    detail: 'invalid_token',
    requestId: 'dreq_1234567890abcdef',
  });
  assert.equal(auth401.status, 401);
  assert.equal(auth401.clearCookie, true);
  assert.equal(auth401.body.ok, false);
  assert.equal(auth401.body.error, 'invalid_token');
  assert.equal(auth401.body.relogin, true);

  const expired401 = buildHubSendFailure({
    status: 200,
    code: 'token_expired',
    detail: 'login session expired after inactivity; sign in again',
    requestId: 'dreq_1234567890abcdef',
  });
  assert.equal(expired401.status, 401);
  assert.equal(expired401.clearCookie, true);
  assert.equal(expired401.body.relogin, true);

  const neverConsumes = buildHubSendFailure({
    status: 409,
    code: 'target_never_consumes',
    detail: 'this target has 3 expired task(s) with no reply',
    payload: {
      ok: false,
      error: 'target_never_consumes',
      alias: 'worker-a',
      expiries: 3,
      message: 'this target has 3 expired task(s) with no reply',
    },
    requestId: 'dreq_1234567890abcdef',
  });
  assert.equal(neverConsumes.status, 409);
  assert.equal(neverConsumes.clearCookie, false);
  assert.equal(neverConsumes.body.error, 'target_never_consumes');
  assert.equal(neverConsumes.body.detail, 'this target has 3 expired task(s) with no reply');
  assert.equal(neverConsumes.body.message, 'this target has 3 expired task(s) with no reply');
  assert.equal(neverConsumes.body.alias, 'worker-a');

  const mcp200NeverConsumes = buildHubSendFailure({
    status: 200,
    code: 'target_never_consumes',
    detail: 'target has 3 expired tasks',
    payload: { ok: false, error: 'target_never_consumes', message: 'target has 3 expired tasks' },
    requestId: 'dreq_1234567890abcdef',
  });
  assert.equal(mcp200NeverConsumes.status, 409);
  assert.equal(mcp200NeverConsumes.clearCookie, false);
  assert.equal(mcp200NeverConsumes.body.error, 'target_never_consumes');

  const notActive = buildHubSendFailure({
    status: 200,
    code: 'node_not_active',
    payload: { ok: false, error: 'node_not_active', lifecycle_state: 'stopped', alias: 'worker-b' },
    requestId: 'dreq_1234567890abcdef',
  });
  assert.equal(notActive.status, 409);
  assert.equal(notActive.clearCookie, false);
  assert.equal(notActive.body.error, 'node_not_active');
  assert.equal(notActive.body.lifecycle_state, 'stopped');

  const permDenied = buildHubSendFailure({
    status: 403,
    code: 'permission_denied',
    detail: 'Viewer role cannot send tasks',
    payload: { ok: false, error: 'permission_denied', message: 'Viewer role cannot send tasks' },
    requestId: 'dreq_1234567890abcdef',
  });
  assert.equal(permDenied.status, 403);
  assert.equal(permDenied.clearCookie, false);
  assert.equal(permDenied.body.error, 'permission_denied');
  assert.equal(permDenied.body.detail, 'Viewer role cannot send tasks');
});

test('parseHubErrorPayload extracts code and detail from JSON, SSE, and plain text 4xx bodies', () => {
  const fromJson = parseHubErrorPayload(
    JSON.stringify({ ok: false, error: 'target_never_consumes', message: '3 expired tasks' }),
    409,
  );
  assert.equal(fromJson.code, 'target_never_consumes');
  assert.equal(fromJson.detail, '3 expired tasks');

  const fromUnauthorized = parseHubErrorPayload(
    JSON.stringify({ error: 'unauthorized', reason: 'membership_revoked', hint: 're-login' }),
    401,
  );
  assert.equal(fromUnauthorized.code, 'unauthorized');
  assert.equal(fromUnauthorized.detail, 'membership_revoked (re-login)');

  const fromText = parseHubErrorPayload('forbidden', 403);
  assert.equal(fromText.code, undefined);
  assert.equal(fromText.detail, 'forbidden');
});

test('formatChatSendError flags 401 for relogin and formats business rejections readably', () => {
  for (const sample of [
    { status: 401, body: { ok: false, error: 'login required' } },
    { status: 401, body: { ok: false, error: 'invalid_token', relogin: true } },
    { status: 401, body: { ok: false, error: 'hub_rejected', detail: 'hub HTTP 401' } },
    { status: 200, body: { ok: false, error: 'token_expired' } },
  ]) {
    const info = formatChatSendError(sample.status, sample.body);
    assert.equal(info.relogin, true);
    assert.match(info.message, /登录/);
  }

  const neverConsumes = formatChatSendError(409, {
    ok: false,
    error: 'target_never_consumes',
    detail: 'this target has 3 expired task(s)',
  });
  assert.equal(neverConsumes.relogin, false);
  assert.equal(neverConsumes.message, '对方多次未响应，请稍后再试');
  assert.ok(!neverConsumes.message.includes('hub_rejected'));

  const notActive = formatChatSendError(409, {
    ok: false,
    error: 'node_not_active',
    lifecycle_state: 'stopped',
  });
  assert.equal(notActive.relogin, false);
  assert.equal(notActive.message, '对方暂时无法接收消息，请稍后再试');

  const denied = formatChatSendError(403, {
    ok: false,
    error: 'permission_denied',
    message: 'Viewer role cannot send tasks',
  });
  assert.equal(denied.relogin, false);
  assert.match(denied.message, /无权/);
  assert.doesNotMatch(denied.message, /Viewer/);

  const customCode = formatChatSendError(403, { ok: false, error: 'fixture-send-denied' });
  assert.equal(customCode.relogin, false);
  assert.equal(customCode.message, '无权向该节点发送消息');

  const legacyHubRejected = formatChatSendError(409, { ok: false, error: 'hub_rejected', detail: 'queue full' });
  assert.equal(legacyHubRejected.relogin, false);
  assert.equal(legacyHubRejected.message, '发送失败，请稍后重试');
  assert.deepEqual(formatChatSendError(429, {error:'rate_limited', message:'rate_limited: 请稍后再试'}),
    { relogin: false, message: '发送太频繁，请稍后再试' });
  for (const body of [null, { error: 'hub_rejected', detail: 'hub HTTP 409' }, { error: 'unknown_code' }]) {
    assert.deepEqual(formatChatSendError(409, body), { relogin: false, message: '发送失败，请稍后重试' });
  }
});

test('/api/hub/send clears session cookie on 401 and TaskChatPanel/LegionChat guide user to /login', () => {
  const sendRoute = read('app/api/hub/send/route.ts');
  assert.match(sendRoute, /withClearedSessionCookie/);
  assert.match(sendRoute, /DASHBOARD_SESSION_CLEAR_COOKIE_OPTIONS/);
  assert.match(sendRoute, /failure\.clearCookie \? withClearedSessionCookie\(response\) : response/);

  const panel = read('app/components/TaskChatPanel.tsx');
  assert.match(panel, /formatChatSendError\(res\.status,\s*data\)/);
  assert.match(panel, /data-testid="chat-auth-expired-banner"/);
  assert.match(panel, /data-testid="chat-relogin-btn"/);
  assert.match(panel, /href="\/login"/);

  const legionChat = read('app/legion/LegionChat.tsx');
  assert.match(legionChat, /<TaskChatPanel\b/);
});

test('/messages page exposes an explicit start-chat entry linking directly to /nodes', () => {
  const messagesPage = read('app/messages/page.tsx');
  assert.match(messagesPage, /from 'next\/link'/);
  assert.match(messagesPage, /data-testid="messages-start-chat"/);
  assert.match(messagesPage, /href="\/nodes"/);
  assert.match(messagesPage, /发起对话/);
});
