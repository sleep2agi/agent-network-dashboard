export interface ChatSendResult {
  accepted: boolean;
  messageId?: string;
  status?: string;
}

export interface ChatSendErrorInfo {
  relogin: boolean;
  message: string;
}

const AUTH_ERROR_CODES = new Set([
  'invalid_token',
  'token_expired',
  'unauthorized',
  'login required',
  'login_required',
]);

export function formatChatSendError(status: number, data: unknown): ChatSendErrorInfo {
  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const code = typeof record.error === 'string' ? record.error.trim() : '';
  const codeLower = code.toLowerCase();
  const detail = (typeof record.message === 'string' && record.message.trim())
    || (typeof record.detail === 'string' && record.detail.trim())
    || '';
  const relogin = status === 401 || record.relogin === true || AUTH_ERROR_CODES.has(codeLower);

  if (relogin) {
    return {
      relogin: true,
      message: '登录状态已失效，请重新登录',
    };
  }

  if (codeLower === 'target_never_consumes') {
    return {
      relogin: false,
      message: detail && detail !== code
        ? `目标节点连续超时未消费，Hub 已拒单（${detail}）`
        : '目标节点连续超时未消费，Hub 已暂拒派单',
    };
  }

  if (codeLower === 'node_not_active' || codeLower === 'node_already_stopping') {
    const state = typeof record.lifecycle_state === 'string' && record.lifecycle_state.trim()
      ? `（${record.lifecycle_state.trim()}）`
      : '';
    return {
      relogin: false,
      message: detail && detail !== code
        ? `目标节点未激活${state}，无法接收任务（${detail}）`
        : `目标节点未激活${state}，暂无法接收任务`,
    };
  }

  if (codeLower === 'permission_denied' || codeLower === 'access_denied' || codeLower === 'node_permission_denied') {
    return {
      relogin: false,
      message: detail && detail !== code
        ? `无权发送该消息（${detail}）`
        : '无权向该节点发送消息',
    };
  }

  if (codeLower === 'hub_rejected') {
    return {
      relogin: false,
      message: detail && detail !== code ? detail : `Hub 拒绝了发送请求（HTTP ${status}）`,
    };
  }

  if (detail && code && detail !== code && !detail.includes(code)) {
    return { relogin: false, message: `${code}: ${detail}` };
  }
  return {
    relogin: false,
    message: detail || code || `发送失败（HTTP ${status}）`,
  };
}

export function newDashboardRequestId(cryptoImpl: Crypto = globalThis.crypto): string {
  if (typeof cryptoImpl.randomUUID === 'function') {
    return `dreq_${cryptoImpl.randomUUID().replace(/-/g, '')}`;
  }
  // randomUUID is secure-context-only in some browsers/webviews, while
  // getRandomValues remains available on LAN HTTP deployments.
  const bytes = cryptoImpl.getRandomValues(new Uint8Array(16));
  return `dreq_${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function normalizeChatSendResult(data: unknown): ChatSendResult {
  if (!data || typeof data !== 'object') return { accepted: false };
  const value = data as Record<string, unknown>;
  const messageId = typeof value.message_id === 'string' && value.message_id ? value.message_id : undefined;
  if (!messageId || (value.ok !== true && value.queued !== true)) return { accepted: false };
  return {
    accepted: true,
    messageId,
    status: value.queued === true
      ? 'queued'
      : (typeof value.task_status === 'string' && value.task_status ? value.task_status : 'delivered'),
  };
}

export function requestIdFromTaskMeta(metaJson: unknown): string | null {
  if (typeof metaJson !== 'string' || !metaJson) return null;
  try {
    const parsed = JSON.parse(metaJson);
    const value = parsed?.client_request_id;
    return typeof value === 'string' && /^dreq_[A-Za-z0-9_-]{16,96}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}
