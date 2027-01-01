'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useT } from '../lib/ui-lang';
import { BrandMark } from '../components/BrandMark';
import styles from './Login.module.css';
import { DASHBOARD_VERSION } from '../lib/version';
import { extractAndStripOAuthParams, formatAuthError, formatOAuthUrlError } from '../lib/login-oauth';
import type { FeishuDomain, RegistrationMode } from '../lib/admin-auth-proxy';

interface ProvidersState {
  registration_mode: RegistrationMode;
  github: { enabled: boolean; authorize_path: string };
  feishu: { enabled: boolean; authorize_path: string; domain: FeishuDomain };
}

const DEFAULT_PROVIDERS: ProvidersState = {
  registration_mode: 'open',
  github: { enabled: false, authorize_path: '/api/auth/oauth/github' },
  feishu: { enabled: false, authorize_path: '/api/auth/oauth/feishu', domain: 'feishu' },
};

export default function LoginPage() {
  const t = useT();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [oauthNext, setOauthNext] = useState('/');
  const [providers, setProviders] = useState<ProvidersState>(DEFAULT_PROVIDERS);

  useEffect(() => {
    let cancelled = false;

    // 1. Immediately strip sensitive OAuth query params (`auth_code`, `error`) from URL.
    const { authCode, nextPath, oauthError } = extractAndStripOAuthParams(
      window.location,
      window.history,
    );

    const run = async () => {
      await Promise.resolve();
      if (cancelled) return;
      if (nextPath !== '/') setOauthNext(nextPath);
      if (oauthError) {
        setError(formatOAuthUrlError(oauthError, t));
      }
      if (authCode) {
        setPending(true);
        setError('');
        setNotice(t('正在完成第三方登录验证…', 'Completing OAuth sign-in…'));
        try {
          const res = await fetch('/api/auth/exchange', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ auth_code: authCode }),
          });
          const data = await res.json().catch(() => null);
          if (cancelled) return;
          if (res.ok && data?.ok) {
            if (data.token) {
              sessionStorage.setItem('anet_v3_auth', JSON.stringify({
                user: data.user,
                token: data.token,
                networks: data.networks || [],
                currentNetwork: data.network_id || data.networks?.[0]?.network_id || '',
              }));
            }
            window.location.assign(nextPath);
            return;
          }
          setNotice('');
          setError(formatAuthError(data?.error, t));
          setPending(false);
        } catch {
          if (cancelled) return;
          setNotice('');
          setError(t('连接失败，请检查网络后重试', 'Connection failed. Please try again.'));
          setPending(false);
        }
      }
    };
    void run();

    // 2. Load Hub auth providers & registration policy (unauthenticated, no-store).
    fetch('/api/auth/providers', { cache: 'no-store' })
      .then(async res => {
        const data = await res.json().catch(() => null);
        if (cancelled || !res.ok || !data?.ok) return;
        const regMode: RegistrationMode =
          data.registration_mode === 'approval' || data.registration_mode === 'closed'
            ? data.registration_mode
            : 'open';
        setProviders({
          registration_mode: regMode,
          github: {
            enabled: data.github?.enabled === true,
            authorize_path: typeof data.github?.authorize_path === 'string'
              ? data.github.authorize_path
              : '/api/auth/oauth/github',
          },
          feishu: {
            enabled: data.feishu?.enabled === true,
            authorize_path: typeof data.feishu?.authorize_path === 'string'
              ? data.feishu.authorize_path
              : '/api/auth/oauth/feishu',
            domain: data.feishu?.domain === 'lark' ? 'lark' : 'feishu',
          },
        });
        if (regMode === 'closed') {
          setMode('login');
        }
      })
      .catch(() => {
        // Keep default open password-only fallback when provider probe fails.
      });

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !username.trim() || !password) return;
    setPending(true);
    setError('');
    setNotice('');

    try {
      const res = await fetch('/api/auth/v3', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: mode, username, password }),
      });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.ok && data?.pending_approval) {
        setNotice(t(
          '注册申请已提交，需等待 Hub 管理员审批通过后方可登录。',
          'Registration submitted. Please wait for a Hub administrator to approve your account.',
        ));
        setMode('login');
        setPassword('');
        setPending(false);
        return;
      }

      if (res.ok && data?.ok) {
        // Store V3 auth data for client-side features
        if (data.token) {
          sessionStorage.setItem('anet_v3_auth', JSON.stringify({
            user: data.user,
            token: data.token,
            networks: data.networks || [],
            currentNetwork: data.network_id || data.networks?.[0]?.network_id || '',
          }));
        }
        window.location.assign(oauthNext || '/');
        return;
      }

      setError(formatAuthError(data?.error, t));
    } catch {
      setError(t('连接失败，请检查网络后重试', 'Connection failed. Please try again.'));
    }
    setPending(false);
  };

  const canRegister = providers.registration_mode !== 'closed';
  const login = mode === 'login' || !canRegister;
  const hasOAuth = providers.github.enabled || providers.feishu.enabled;
  const feishuLabel = providers.feishu.domain === 'lark'
    ? t('使用 Lark 登录', 'Continue with Lark')
    : t('使用飞书登录', 'Continue with Feishu');
  const nextQuery = oauthNext && oauthNext !== '/' ? `?next=${encodeURIComponent(oauthNext)}` : '';

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <header>
          <BrandMark size={64} />
          <h1>{login ? t('连接你的工作区', 'Connect to your workspace') : t('创建 ANet 账号', 'Create your ANet account')}</h1>
          <p>{login ? t('登录 ANet，继续和你的 Agent 协作。', 'Sign in to ANet to continue working with your agents.')
            : providers.registration_mode === 'approval'
              ? t('注册后需 Hub 管理员审批通过方可登录。', 'New accounts require Hub admin approval before signing in.')
              : t('使用用户名和密码注册。', 'Choose a username and password.')}</p>
        </header>
        <form onSubmit={submit} aria-busy={pending}>
          <label htmlFor="username">{t('用户名', 'Username')}</label>
          <div className={styles.field}>
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>
            </svg>
            <input id="username" name="username" type="text" autoComplete="username" autoCapitalize="none"
              value={username} onChange={e => setUsername(e.target.value)} placeholder={t('输入用户名', 'Enter your username')} />
          </div>
          <label htmlFor="password">{t('密码', 'Password')}</label>
          <div className={styles.field}>
            <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2"/>
            </svg>
            <input id="password" name="password" type={showPassword ? 'text' : 'password'}
              autoComplete={login ? 'current-password' : 'new-password'} value={password}
              onChange={e => setPassword(e.target.value)} placeholder={t('输入密码', 'Enter your password')} />
            <button type="button" onClick={() => setShowPassword(s => !s)}
              aria-label={showPassword ? t('隐藏密码', 'Hide password') : t('显示密码', 'Show password')}>
              <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z"/>
                <circle cx="12" cy="12" r="3"/>
                {showPassword && <path d="M3 3l18 18"/>}
              </svg>
            </button>
          </div>
          {notice && <div role="status" className={styles.notice}>{notice}</div>}
          {error && <p role="alert">{error}</p>}
          <button type="submit" className={styles.submit} disabled={pending || !password || !username.trim()}>
            {pending ? (login ? t('登录中…', 'Signing in…') : t('注册中…', 'Registering…'))
              : (login ? t('登录工作区', 'Sign in') : t('创建账号', 'Create account'))}
          </button>
        </form>

        {hasOAuth && (
          <>
            <div className={styles.oauthDivider}>
              <span>{t('或使用第三方账号', 'Or continue with')}</span>
            </div>
            <div className={styles.oauthList}>
              {providers.github.enabled && (
                <a
                  href={`${providers.github.authorize_path}${nextQuery}`}
                  rel="noreferrer"
                  className={styles.oauthBtn}
                  data-oauth-provider="github"
                >
                  <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.54 2.87 8.39 6.84 9.75.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.72-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.86.09-.67.35-1.12.64-1.38-2.22-.26-4.55-1.14-4.55-5.08 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.31.1-2.73 0 0 .84-.28 2.75 1.05A9.3 9.3 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.42.2 2.47.1 2.73.64.72 1.03 1.64 1.03 2.76 0 3.95-2.34 4.82-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.26C22 6.58 17.52 2 12 2Z" />
                  </svg>
                  <span>{t('使用 GitHub 登录', 'Continue with GitHub')}</span>
                </a>
              )}
              {providers.feishu.enabled && (
                <a
                  href={`${providers.feishu.authorize_path}${nextQuery}`}
                  rel="noreferrer"
                  className={styles.oauthBtn}
                  data-oauth-provider="feishu"
                >
                  <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 5l8 5 8-3-5 12-5-4-6 3V5z" />
                  </svg>
                  <span>{feishuLabel}</span>
                </a>
              )}
            </div>
          </>
        )}

        {canRegister ? (
          <button type="button" className={styles.mode} disabled={pending}
            onClick={() => { setMode(login ? 'register' : 'login'); setShowPassword(false); setError(''); setNotice(''); }}>
            {login ? t('没有账号？注册', 'No account? Register') : t('已有账号？登录', 'Already registered? Sign in')}
          </button>
        ) : (
          <div className={styles.notice} data-registration-closed>
            {t('当前 Hub 已关闭自助注册，请联系管理员创建账号。', 'Self-registration is closed on this Hub. Contact an administrator.')}
          </div>
        )}
        <footer><a href="https://anet.sh">ANet Dashboard</a> · v{DASHBOARD_VERSION}</footer>
      </div>
    </main>
  );
}
