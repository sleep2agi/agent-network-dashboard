const UNSAFE_NEXT_RE = /%(?:2f|5c|0a|0d)/i;

export function isSafeRelativeNextPath(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  if (!value.startsWith('/') || value.startsWith('//')) return false;
  if (/[\x00-\x1f\x7f\\]/.test(value)) return false;
  if (UNSAFE_NEXT_RE.test(value)) return false;
  return true;
}

export interface BrowserLocationLike {
  pathname: string;
  search: string;
  hash: string;
}

export interface BrowserHistoryLike {
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

export interface OAuthCallbackExtraction {
  authCode: string | null;
  nextPath: string;
  oauthError: string | null;
}

/**
 * Extract one-time `auth_code` / `error` from `/login` query params and
 * IMMEDIATELY strip sensitive OAuth parameters via `history.replaceState`
 * so `auth_code` is never retained in browser history or leaked via Referer.
 */
export function extractAndStripOAuthParams(
  location: BrowserLocationLike,
  history: BrowserHistoryLike | null | undefined,
): OAuthCallbackExtraction {
  const params = new URLSearchParams(location.search || '');
  const rawCode = params.get('auth_code')?.trim() || '';
  const rawError = params.get('error')?.trim() || params.get('oauth_error')?.trim() || '';
  const rawNext = params.get('next');
  const nextPath = isSafeRelativeNextPath(rawNext) ? rawNext : '/';

  if (params.has('auth_code') || params.has('error') || params.has('oauth_error')) {
    params.delete('auth_code');
    params.delete('error');
    params.delete('oauth_error');
    const qs = params.toString();
    const cleanUrl = `${location.pathname}${qs ? `?${qs}` : ''}${location.hash || ''}`;
    try {
      history?.replaceState(null, '', cleanUrl);
    } catch {
      // Non-fatal in restricted browser environments.
    }
  }

  return {
    authCode: rawCode || null,
    nextPath,
    oauthError: rawError || null,
  };
}

export type TranslateFn = (zh: string, en: string) => string;

function knownOAuthError(key: unknown, t: TranslateFn): string | undefined {
  switch (key) {
    case 'account_pending_approval':
      return t(
        '账号正在等待 Hub 管理员审批，审批通过后即可登录。',
        'Your account is pending Hub administrator approval.',
      );
    case 'account_disabled':
      return t(
        '该账号已被管理员禁用，请联系 Hub 管理员处理。',
        'This account has been disabled by a Hub administrator.',
      );
    case 'registration_closed':
      return t(
        '当前 Hub 已关闭自助注册，请联系管理员创建账号。',
        'Self-registration is currently closed on this Hub.',
      );
    case 'invalid_or_expired_auth_code':
      return t(
        '第三方登录凭证已失效或过期，请重新发起登录。',
        'The OAuth sign-in code is invalid or expired. Please try again.',
      );
    case 'registration_policy_changed':
      return t(
        'Hub 注册策略已变更，请重新登录或联系管理员审批。',
        'Hub registration policy changed during sign-in. Please try again.',
      );
    case 'oauth_provider_unavailable':
    case 'oauth_reconfiguration_required':
      return t(
        '第三方登录暂不可用，请管理员检查 Hub OAuth 与密钥库配置。',
        'OAuth sign-in is currently unavailable. Ask an admin to check Hub OAuth settings.',
      );
    case 'oauth_upstream_failed':
      return t(
        '第三方身份认证服务暂时不可达，请稍后重试。',
        'Upstream OAuth provider failed. Please try again shortly.',
      );
    case 'invalid_or_expired_state':
    case 'invalid_oauth_code':
    case 'redirect_uri_not_allowed':
      return t(
        '第三方登录校验失败，请从登录页重新发起。',
        'OAuth verification failed. Please restart sign-in from the login page.',
      );
    case 'rate_limited':
      return t(
        '操作过于频繁，请稍后再试。',
        'Too many requests. Please wait a moment and try again.',
      );
  }
}

// Query parameters are public input. Never use the server error formatter's raw fallback.
export function formatOAuthUrlError(code: unknown, t: TranslateFn): string {
  if (code === 'access_denied') return t('第三方登录授权被拒绝。', 'OAuth authorization was denied.');
  return knownOAuthError(code, t) ?? t('第三方登录失败，请重新发起登录。', 'OAuth sign-in failed. Please try again.');
}

export function formatAuthError(code: unknown, t: TranslateFn): string {
  const key = typeof code === 'string' ? code.trim() : '';
  const known = knownOAuthError(key, t);
  if (known !== undefined) return known;
  switch (key) {
    case 'vault_unavailable':
      return t(
        'Hub 密钥库未就绪（请确认已配置 64 位十六进制 ANET_HUB_SECRET_VAULT_KEY 环境变量）。',
        'Hub secret vault is unavailable (configure 64-hex ANET_HUB_SECRET_VAULT_KEY on the Hub).',
      );
    case 'last_active_admin':
      return t(
        '禁止禁用最后一名活跃的 Hub 管理员。',
        'Cannot disable the last active Hub administrator.',
      );
    case 'cannot_disable_self':
      return t(
        '不能禁用当前正在操作的管理员账号自身。',
        'Cannot disable your own active administrator account.',
      );
    case 'admin_required':
    case 'admin required':
      return t(
        '需要 Hub 管理员权限才能执行此操作。',
        'Hub administrator privileges are required for this action.',
      );
    case 'invalid_password':
      return t(
        '密码不符合复杂度要求（至少 8 位且满足 Hub 安全校验）。',
        'Password does not meet Hub strength requirements.',
      );
    default:
      return key || t('操作失败，请重试', 'Please try again');
  }
}
