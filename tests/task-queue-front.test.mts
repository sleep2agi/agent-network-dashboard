import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  QUEUE_FRONT_COPY,
  applyQueueFrontConflict,
  applyQueueFrontSuccess,
  formatQueueFrontError,
  forwardTaskFrontToHub,
  isValidFrontTaskId,
  resolveQueueFrontUiState,
} from '../app/lib/task-queue-front.ts';

const ROOT = join(import.meta.dirname, '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

test('legacy Hub compatibility: tasks without queue or queue.bumpable stay hidden (no 404 button)', () => {
  // Hub <= 0.9.17 omits `queue` or only returns receipt snapshot without `bumpable`.
  assert.equal(resolveQueueFrontUiState({ task_id: 't1', status: 'delivered' }), 'hidden');
  assert.equal(resolveQueueFrontUiState({ task_id: 't2', status: 'delivered', queue: null }), 'hidden');
  assert.equal(resolveQueueFrontUiState({ task_id: 't3', status: 'delivered', queue: { phase: 'waiting' } }), 'hidden');
  assert.equal(resolveQueueFrontUiState({ task_id: 't4', status: 'delivered', queue: { bumpable: false, position: 'queued' } }), 'hidden');
  const first = { task_id: 't5', status: 'delivered', queue: { bumpable: false, position: 'front' as const } };
  assert.equal(resolveQueueFrontUiState(first), 'front');
  assert.equal(resolveQueueFrontUiState({ ...first, status: 'queued' }), 'front');
  for (const status of ['running', 'acked', 'replied', 'failed', 'expired', 'cancelled']) {
    assert.equal(resolveQueueFrontUiState({ ...first, status }), 'hidden');
  }
  // Optimistic, terminal, started, or recalled tasks are never bumpable.
  assert.equal(resolveQueueFrontUiState({ task_id: 'tmp-1', status: 'created', queue: { bumpable: true, position: 'queued' } }), 'hidden');
  assert.equal(resolveQueueFrontUiState({ task_id: 't6', status: 'running', queue: { bumpable: true, position: 'queued' } }), 'hidden');
  assert.equal(resolveQueueFrontUiState({ task_id: 't7', status: 'replied', queue: { bumpable: true, position: 'queued' } }), 'hidden');
  assert.equal(
    resolveQueueFrontUiState({
      task_id: 't8',
      status: 'delivered',
      meta_json: JSON.stringify({ recalled: true }),
      queue: { bumpable: true, position: 'queued' },
    }),
    'hidden',
  );
});

test('queued tasks with explicit bumpable/position transition cleanly across bump, front, and conflict states', () => {
  const queued = {
    task_id: 'task_abc',
    status: 'delivered',
    queue: { bumpable: true, position: 'queued' as const, phase: 'waiting' },
  };
  assert.equal(resolveQueueFrontUiState(queued), 'bumpable');

  const bumped = applyQueueFrontSuccess(queued);
  assert.equal(resolveQueueFrontUiState(bumped), 'front');
  assert.equal(bumped.queue?.phase, 'waiting');
  assert.equal(bumped.queue?.position, 'front');
  assert.equal(bumped.queue?.bumpable, true);

  // Explicit position='front' directly from Hub also renders 'front' without button.
  assert.equal(
    resolveQueueFrontUiState({
      task_id: 'task_direct_front',
      status: 'delivered',
      queue: { bumpable: true, position: 'front' },
    }),
    'front',
  );

  // On 409 already_started / not_queued conflict, button hides cleanly.
  const conflicted = applyQueueFrontConflict(queued);
  assert.equal(resolveQueueFrontUiState(conflicted), 'hidden');
  assert.equal(conflicted.queue?.bumpable, false);
});

test('Phase 1 copy matches contract (ZH & EN) and contains zero forbidden internal jargon or false stop promises', () => {
  assert.equal(`${QUEUE_FRONT_COPY.busyPrefix.zh}${QUEUE_FRONT_COPY.bumpAction.zh}`, '对方正在忙 · 让它先做这条');
  assert.equal(`${QUEUE_FRONT_COPY.busyPrefix.en}${QUEUE_FRONT_COPY.bumpAction.en}`, 'Busy right now · Do this next');
  assert.equal(QUEUE_FRONT_COPY.movedToFront.zh, '已排到最前 · 对方做完手上这件就做这条');
  assert.equal(QUEUE_FRONT_COPY.movedToFront.en, 'Moved to front · Next up after the current task');
  assert.equal(QUEUE_FRONT_COPY.alreadyStarted.zh, '对方已经开始做这条了');
  assert.equal(QUEUE_FRONT_COPY.notQueued.zh, '这条已经结束了');

  const allCopy = Object.values(QUEUE_FRONT_COPY).flatMap((v) => [v.zh, v.en]).join('\n');
  for (const forbidden of [/interrupt/i, /priority/i, /queue_mode/i, /front_rank/i, /先让对方停下/, /停下当前/]) {
    assert.ok(!forbidden.test(allCopy), `Phase 1 UI copy must not contain forbidden pattern ${forbidden}`);
  }
});

test('formatQueueFrontError maps 409 already_started, 409 not_queued, 401 relogin, and 403/404 accurately', () => {
  const started = formatQueueFrontError(409, { ok: false, error: 'already_started', message: '对方已经开始做这条了' }, true);
  assert.equal(started.kind, 'already_started');
  assert.equal(started.hideButton, true);
  assert.equal(started.message, '对方已经开始做这条了');

  const finished = formatQueueFrontError(409, { ok: false, error: 'not_queued', message: '这条已经结束了' }, true);
  assert.equal(finished.kind, 'not_queued');
  assert.equal(finished.hideButton, true);
  assert.equal(finished.message, '这条已经结束了');

  const expired = formatQueueFrontError(401, { ok: false, error: 'invalid_token', relogin: true }, true);
  assert.equal(expired.kind, 'relogin');
  assert.equal(expired.hideButton, false);
  assert.match(expired.message, /登录/);

  const denied = formatQueueFrontError(403, { ok: false, error: 'permission_denied' }, true);
  assert.equal(denied.kind, 'error');
  assert.equal(denied.hideButton, false);

  const missing = formatQueueFrontError(404, { ok: false, error: 'task_not_found' }, true);
  assert.equal(missing.kind, 'error');
  assert.equal(missing.hideButton, true);
});

test('forwardTaskFrontToHub forwards auth + client_request_id, clears cookie on 401, and preserves 200/409/403/404', async () => {
  assert.equal(isValidFrontTaskId('task_abc-123'), true);
  assert.equal(isValidFrontTaskId('../escape'), false);
  assert.equal(isValidFrontTaskId(''), false);

  // 200 success (already: false & already: true)
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody = '';
  const okRes = await forwardTaskFrontToHub({
    hubUrl: 'http://hub.test',
    taskId: 'task_1',
    userToken: 'utok_human_sample',
    clientRequestId: 'qfront_req_1',
    fetchImpl: async (url, init) => {
      capturedUrl = String(url);
      capturedAuth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
      capturedBody = String(init?.body ?? '');
      return new Response(
        JSON.stringify({ ok: true, task_id: 'task_1', queue_position: 'front', already: false }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });
  assert.equal(capturedUrl, 'http://hub.test/api/tasks/task_1/front');
  assert.equal(capturedAuth, 'Bearer utok_human_sample');
  assert.deepEqual(JSON.parse(capturedBody), { client_request_id: 'qfront_req_1' });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.clearCookie, false);
  assert.deepEqual(okRes.body, { ok: true, task_id: 'task_1', queue_position: 'front', already: false });

  // 200 idempotent replay (already: true)
  const replayRes = await forwardTaskFrontToHub({
    hubUrl: 'http://hub.test',
    taskId: 'task_1',
    userToken: 'utok_human_sample',
    fetchImpl: async () => new Response(
      JSON.stringify({ ok: true, task_id: 'task_1', queue_position: 'front', already: true }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ),
  });
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.body.already, true);

  // 401 invalid_token -> clearCookie: true & relogin: true
  const res401 = await forwardTaskFrontToHub({
    hubUrl: 'http://hub.test',
    taskId: 'task_1',
    userToken: 'utok_revoked',
    fetchImpl: async () => new Response(
      JSON.stringify({ ok: false, error: 'invalid_token', message: 'token revoked' }),
      { status: 401, headers: { 'content-type': 'application/json' } },
    ),
  });
  assert.equal(res401.status, 401);
  assert.equal(res401.clearCookie, true);
  assert.equal(res401.body.relogin, true);
  assert.equal(res401.body.error, 'invalid_token');

  // 409 already_started -> status 409 preserved, cookie NOT cleared
  const res409Started = await forwardTaskFrontToHub({
    hubUrl: 'http://hub.test',
    taskId: 'task_1',
    userToken: 'utok_human_sample',
    fetchImpl: async () => new Response(
      JSON.stringify({ ok: false, error: 'already_started', message: '对方已经开始做这条了', task_id: 'task_1' }),
      { status: 409, headers: { 'content-type': 'application/json' } },
    ),
  });
  assert.equal(res409Started.status, 409);
  assert.equal(res409Started.clearCookie, false);
  assert.equal(res409Started.body.error, 'already_started');
  assert.equal(res409Started.body.message, '对方已经开始做这条了');

  // 409 not_queued -> status 409 preserved, cookie NOT cleared
  const res409Terminal = await forwardTaskFrontToHub({
    hubUrl: 'http://hub.test',
    taskId: 'task_1',
    userToken: 'utok_human_sample',
    fetchImpl: async () => new Response(
      JSON.stringify({ ok: false, error: 'not_queued', message: '这条已经结束了', task_id: 'task_1' }),
      { status: 409, headers: { 'content-type': 'application/json' } },
    ),
  });
  assert.equal(res409Terminal.status, 409);
  assert.equal(res409Terminal.clearCookie, false);
  assert.equal(res409Terminal.body.error, 'not_queued');

  // 403 / 404 preserved verbatim without clearing cookie
  for (const [status, error] of [[403, 'permission_denied'], [404, 'task_not_found']] as const) {
    const r = await forwardTaskFrontToHub({
      hubUrl: 'http://hub.test',
      taskId: 'task_1',
      userToken: 'utok_human_sample',
      fetchImpl: async () => new Response(
        JSON.stringify({ ok: false, error }),
        { status, headers: { 'content-type': 'application/json' } },
      ),
    });
    assert.equal(r.status, status);
    assert.equal(r.clearCookie, false);
    assert.equal(r.body.error, error);
  }
});

test('route handler and TaskChatPanel/LegionChat wire proxy cookie-clear and bump controls', () => {
  const routeSrc = read('app/api/hub/tasks/[id]/front/route.ts');
  assert.match(routeSrc, /requireDashboardAuth/);
  assert.match(routeSrc, /DASHBOARD_SESSION_CLEAR_COOKIE_OPTIONS/);
  assert.match(routeSrc, /forwardTaskFrontToHub/);
  assert.match(routeSrc, /result\.clearCookie \? withClearedSessionCookie\(response\) : response/);

  const panelSrc = read('app/components/TaskChatPanel.tsx');
  assert.match(panelSrc, /\/api\/hub\/tasks\/\$\{encodeURIComponent\(m\.task_id\)\}\/front/);
  assert.match(panelSrc, /data-testid="chat-queue-bump-row"/);
  assert.match(panelSrc, /data-testid="chat-queue-bump-btn"/);
  assert.match(panelSrc, /data-testid="chat-queue-front-status"/);
  assert.match(panelSrc, /data-testid="chat-queue-front-notice"/);
  assert.match(panelSrc, /resolveQueueFrontUiState\(m\)/);

  const legionSrc = read('app/legion/LegionChat.tsx');
  assert.match(legionSrc, /<TaskChatPanel\b/);
});
