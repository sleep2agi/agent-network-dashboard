export class HubDeliveryUnknownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HubDeliveryUnknownError';
  }
}

export class HubDefinitiveError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly payload?: Record<string, unknown>;

  constructor(status: number, message: string, code?: string, payload?: Record<string, unknown>) {
    super(message);
    this.name = 'HubDefinitiveError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export interface ParsedHubError {
  code?: string;
  detail: string;
  payload?: Record<string, unknown>;
}

const AUTH_REJECTION_CODES = new Set([
  'invalid_token',
  'token_expired',
  'unauthorized',
  'login required',
  'login_required',
]);

export function isHubAuthRejection(status: number, code?: string): boolean {
  if (status === 401) return true;
  if (!code) return false;
  return AUTH_REJECTION_CODES.has(code.trim().toLowerCase());
}

export function extractHubErrorDetail(payload: Record<string, unknown>, fallback: string): string {
  const message = typeof payload.message === 'string' ? payload.message.trim() : '';
  if (message) return message;
  const detail = typeof payload.detail === 'string' ? payload.detail.trim() : '';
  if (detail) return detail;
  const reason = typeof payload.reason === 'string' ? payload.reason.trim() : '';
  const hint = typeof payload.hint === 'string' ? payload.hint.trim() : '';
  if (reason && hint) return `${reason} (${hint})`;
  if (reason) return reason;
  if (hint) return hint;
  if (payload.error && typeof payload.error === 'object') {
    const nested = payload.error as Record<string, unknown>;
    const nestedMessage = typeof nested.message === 'string' ? nested.message.trim() : '';
    if (nestedMessage) return nestedMessage;
  }
  const code = typeof payload.error === 'string' ? payload.error.trim() : '';
  if (code) return code;
  return fallback;
}

export function parseHubErrorPayload(raw: string, status: number): ParsedHubError {
  const fallback = `hub HTTP ${status}`;
  const trimmed = raw.trim();
  if (!trimmed) return { detail: fallback };
  try {
    const frames = trimmed.split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trim())
      .filter(Boolean);
    const parsed = frames.length ? JSON.parse(frames.at(-1)!) : JSON.parse(trimmed);
    const content = parsed?.result?.content?.[0]?.text;
    const obj = content ? JSON.parse(content) : parsed;
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      const record = obj as Record<string, unknown>;
      const code = typeof record.error === 'string' && record.error.trim()
        ? record.error.trim()
        : undefined;
      return {
        code,
        detail: extractHubErrorDetail(record, fallback),
        payload: record,
      };
    }
  } catch {
    // Non-JSON text body (e.g. proxy error text)
  }
  return { detail: trimmed.slice(0, 300) || fallback };
}

export interface HubSendFailureResponseSpec {
  status: number;
  clearCookie: boolean;
  body: Record<string, unknown>;
}

const KNOWN_BUSINESS_STATUS: Record<string, number> = {
  target_never_consumes: 409,
  node_not_active: 409,
  node_already_stopping: 409,
  permission_denied: 403,
  access_denied: 403,
  node_permission_denied: 403,
};

export function buildHubSendFailure(input: {
  status: number;
  code?: string;
  detail?: string;
  payload?: Record<string, unknown>;
  requestId: string;
}): HubSendFailureResponseSpec {
  const code = input.code?.trim() || (typeof input.payload?.error === 'string' ? input.payload.error.trim() : '');
  const authExpired = isHubAuthRejection(input.status, code);
  const rawDetail = (input.detail?.trim())
    || (input.payload ? extractHubErrorDetail(input.payload, '') : '')
    || '';

  if (authExpired) {
    const genericHttp401 = !rawDetail || rawDetail === 'hub HTTP 401';
    return {
      status: 401,
      clearCookie: true,
      body: {
        ok: false,
        error: code || 'invalid_token',
        detail: genericHttp401 ? '登录状态已失效，请重新登录' : rawDetail,
        request_id: input.requestId,
        retryable: false,
        relogin: true,
      },
    };
  }

  const status = input.status >= 400 && input.status < 500
    ? input.status
    : (KNOWN_BUSINESS_STATUS[code] ?? 400);
  const resolvedCode = code || 'hub_rejected';
  const extras: Record<string, unknown> = {};
  if (input.payload) {
    for (const key of ['alias', 'lifecycle_state', 'expiries', 'window_since', 'last_reply_at', 'reason', 'hint']) {
      if (input.payload[key] !== undefined) extras[key] = input.payload[key];
    }
  }
  return {
    status,
    clearCookie: false,
    body: {
      ok: false,
      error: resolvedCode,
      detail: rawDetail || `hub HTTP ${status}`,
      ...(typeof input.payload?.message === 'string' && input.payload.message.trim()
        ? { message: input.payload.message.trim() }
        : {}),
      ...extras,
      request_id: input.requestId,
      retryable: false,
    },
  };
}

export async function withAbortTimeout<T>(
  timeoutMs: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await operation(controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

export function parseMcpResponse(raw: string): Record<string, unknown> {
  const frames = raw.split(/\r?\n/)
    .filter(line => line.startsWith('data:'))
    .map(line => line.slice(5).trim())
    .filter(Boolean);
  const parsed = frames.length ? JSON.parse(frames.at(-1)!) : JSON.parse(raw);
  const content = parsed?.result?.content?.[0]?.text;
  const result = content ? JSON.parse(content) : parsed;
  if (!result || typeof result !== 'object') throw new Error('invalid hub response');
  return result as Record<string, unknown>;
}

export async function sendWithIdempotentRecovery(options: {
  hubUrl: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<Record<string, unknown>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const once = async () => withAbortTimeout(timeoutMs, async signal => {
      const res = await fetchImpl(`${options.hubUrl}/mcp`, {
        method: 'POST', headers: options.headers, body: options.body, signal,
      });
      const raw = await res.text();
      if (!res.ok) {
        const parsed = parseHubErrorPayload(raw, res.status);
        if (res.status >= 400 && res.status < 500) {
          throw new HubDefinitiveError(res.status, parsed.detail, parsed.code, parsed.payload);
        }
        throw new Error(parsed.detail);
      }
      return parseMcpResponse(raw);
  });

  try {
    return await once();
  } catch (firstError: unknown) {
    // A received 4xx is a definitive rejection, not an ambiguous delivery.
    // Retrying it only doubles login/permission latency.
    if (firstError instanceof HubDefinitiveError) throw firstError;
    try {
      return { ...(await once()), recovered: true };
    } catch (error: unknown) {
      throw new HubDeliveryUnknownError(error instanceof Error ? error.message : String(error));
    }
  }
}
