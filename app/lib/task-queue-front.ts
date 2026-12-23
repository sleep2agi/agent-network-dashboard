import { isRecalledTask } from './message-recall';
import { withAbortTimeout } from './hub-send-recovery';

export interface TaskQueueInfo {
  bumpable?: boolean;
  position?: 'front' | 'queued';
  phase?: string;
  [key: string]: unknown;
}

export interface QueueFrontTaskShape {
  task_id: string;
  status: string;
  result?: string | null;
  meta_json?: string | null;
  meta?: Record<string, unknown> | null;
  queue?: TaskQueueInfo | null;
}

export type QueueFrontUiState = 'hidden' | 'bumpable' | 'front';

const NON_BUMPABLE_STATUSES = new Set([
  'replied',
  'failed',
  'expired',
  'cancelled',
  'acked',
  'running',
]);

/**
 * #5379 Phase 1 — Strict backward-compatibility gate for older Hubs (<= 0.9.17).
 * Only renders bump controls or front-position copy when the Hub explicitly returns
 * `queue.bumpable === true` (or `queue.position === 'front'` on a still-queued task).
 * When an older Hub omits `queue` / `bumpable`, returns 'hidden' so no 404 button appears.
 */
export function resolveQueueFrontUiState(task: QueueFrontTaskShape): QueueFrontUiState {
  if (!task || !task.task_id || task.task_id.startsWith('tmp-')) return 'hidden';
  if (NON_BUMPABLE_STATUSES.has(task.status)) return 'hidden';
  if (isRecalledTask(task)) return 'hidden';
  if (typeof task.result === 'string' && task.result.trim().length > 0) return 'hidden';

  const queue = task.queue;
  if (!queue || typeof queue !== 'object') return 'hidden';

  if (queue.position === 'front' && queue.bumpable !== false) {
    return 'front';
  }
  if (queue.bumpable === true) {
    return 'bumpable';
  }
  return 'hidden';
}

export function applyQueueFrontSuccess<T extends QueueFrontTaskShape>(task: T): T {
  return {
    ...task,
    queue: {
      ...(task.queue && typeof task.queue === 'object' ? task.queue : {}),
      bumpable: true,
      position: 'front' as const,
    },
  };
}

export function applyQueueFrontConflict<T extends QueueFrontTaskShape>(task: T): T {
  if (!task.queue || typeof task.queue !== 'object') return task;
  return {
    ...task,
    queue: {
      ...task.queue,
      bumpable: false,
    },
  };
}

export const QUEUE_FRONT_COPY = {
  busyPrefix: { zh: '对方正在忙 · ', en: 'Busy right now · ' },
  bumpAction: { zh: '让它先做这条', en: 'Do this next' },
  bumpingAction: { zh: '置顶中…', en: 'Moving…' },
  movedToFront: {
    zh: '已排到最前 · 对方做完手上这件就做这条',
    en: 'Moved to front · Next up after the current task',
  },
  alreadyStarted: {
    zh: '对方已经开始做这条了',
    en: 'The assistant has already started this task',
  },
  notQueued: {
    zh: '这条已经结束了',
    en: 'This task has already finished',
  },
  authExpired: {
    zh: '登录状态已失效，请重新登录',
    en: 'Session expired. Please sign in again.',
  },
  permissionDenied: {
    zh: '无权调整这条消息的顺序',
    en: 'You do not have permission to reorder this message',
  },
  notFound: {
    zh: '这条消息不存在或已失效',
    en: 'This message no longer exists',
  },
  genericFailed: {
    zh: '置顶失败，请稍后重试',
    en: 'Could not move to front. Please try again.',
  },
} as const;

export interface QueueFrontErrorOutcome {
  kind: 'relogin' | 'already_started' | 'not_queued' | 'error';
  hideButton: boolean;
  message: string;
}

const FRONT_AUTH_ERRORS = new Set([
  'invalid_token',
  'token_expired',
  'unauthorized',
  'login required',
  'login_required',
]);

export function formatQueueFrontError(
  status: number,
  body: unknown,
  zh: boolean = true,
): QueueFrontErrorOutcome {
  const rec = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const code = typeof rec.error === 'string' ? rec.error.trim().toLowerCase() : '';
  const lang = zh ? 'zh' : 'en';

  if (status === 401 || rec.relogin === true || FRONT_AUTH_ERRORS.has(code)) {
    return {
      kind: 'relogin',
      hideButton: false,
      message: QUEUE_FRONT_COPY.authExpired[lang],
    };
  }
  if (code === 'already_started') {
    return {
      kind: 'already_started',
      hideButton: true,
      message: QUEUE_FRONT_COPY.alreadyStarted[lang],
    };
  }
  if (code === 'not_queued') {
    return {
      kind: 'not_queued',
      hideButton: true,
      message: QUEUE_FRONT_COPY.notQueued[lang],
    };
  }
  if (status === 403 || code === 'permission_denied') {
    return {
      kind: 'error',
      hideButton: false,
      message: QUEUE_FRONT_COPY.permissionDenied[lang],
    };
  }
  if (status === 404 || code === 'task_not_found') {
    return {
      kind: 'error',
      hideButton: true,
      message: QUEUE_FRONT_COPY.notFound[lang],
    };
  }
  return {
    kind: 'error',
    hideButton: false,
    message: QUEUE_FRONT_COPY.genericFailed[lang],
  };
}

export interface ForwardTaskFrontResult {
  status: number;
  clearCookie: boolean;
  body: Record<string, unknown>;
}

const TASK_ID_REGEX = /^[A-Za-z0-9._:-]{1,200}$/;

export function isValidFrontTaskId(id: string): boolean {
  return Boolean(id) && TASK_ID_REGEX.test(id);
}

/**
 * Pure server-side forwarding helper for `POST /api/hub/tasks/[id]/front`.
 * Preserves Hub 200 / 409 (`already_started` / `not_queued`) / 403 / 404 payloads
 * and marks 401 responses for Dashboard session cookie clearing (`relogin: true`).
 */
export async function forwardTaskFrontToHub(opts: {
  hubUrl: string;
  taskId: string;
  userToken: string;
  clientRequestId?: string | null;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<ForwardTaskFrontResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 12_000;
  const payload = opts.clientRequestId ? { client_request_id: opts.clientRequestId } : {};

  let hubRes: Response;
  try {
    hubRes = await withAbortTimeout(timeoutMs, (signal) =>
      fetchImpl(`${opts.hubUrl}/api/tasks/${encodeURIComponent(opts.taskId)}/front`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${opts.userToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal,
      }),
    );
  } catch (e: unknown) {
    return {
      status: 502,
      clearCookie: false,
      body: {
        ok: false,
        error: 'hub_unreachable',
        message: '服务端不可达，请稍后重试',
        detail: e instanceof Error ? e.message : String(e),
      },
    };
  }

  let hubBody: Record<string, unknown>;
  try {
    const parsed = await hubRes.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('non-object JSON');
    }
    hubBody = parsed as Record<string, unknown>;
  } catch {
    if (hubRes.status === 401) {
      return {
        status: 401,
        clearCookie: true,
        body: {
          ok: false,
          error: 'invalid_token',
          detail: '登录状态已失效，请重新登录',
          relogin: true,
        },
      };
    }
    return {
      status: 502,
      clearCookie: false,
      body: {
        ok: false,
        error: 'hub_bad_response',
        message: `服务端返回异常 (${hubRes.status})`,
      },
    };
  }

  const errCode = typeof hubBody.error === 'string' ? hubBody.error.trim().toLowerCase() : '';
  if (hubRes.status === 401 || FRONT_AUTH_ERRORS.has(errCode)) {
    return {
      status: 401,
      clearCookie: true,
      body: {
        ...hubBody,
        ok: false,
        error: typeof hubBody.error === 'string' && hubBody.error.trim() ? hubBody.error.trim() : 'invalid_token',
        detail: (typeof hubBody.message === 'string' && hubBody.message.trim())
          || (typeof hubBody.detail === 'string' && hubBody.detail.trim())
          || '登录状态已失效，请重新登录',
        relogin: true,
      },
    };
  }

  if (hubRes.ok && hubBody.ok === true) {
    return {
      status: 200,
      clearCookie: false,
      body: {
        ok: true,
        task_id: typeof hubBody.task_id === 'string' && hubBody.task_id ? hubBody.task_id : opts.taskId,
        queue_position: hubBody.queue_position === 'front' ? 'front' : 'front',
        already: Boolean(hubBody.already),
      },
    };
  }

  return {
    status: hubRes.status >= 400 ? hubRes.status : 502,
    clearCookie: false,
    body: {
      ...hubBody,
      ok: false,
      error: typeof hubBody.error === 'string' && hubBody.error.trim() ? hubBody.error.trim() : `hub_${hubRes.status}`,
    },
  };
}
