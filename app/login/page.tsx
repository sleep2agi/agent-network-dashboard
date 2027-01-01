'use client';

import { FormEvent, useState } from 'react';
import { useT } from '../lib/ui-lang';
import { BrandMark } from '../components/BrandMark';
import styles from './Login.module.css';
import { DASHBOARD_VERSION } from '../lib/version';

export default function LoginPage() {
  const t = useT();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !username.trim() || !password) return;
    setPending(true);
    setError('');

    try {
      const res = await fetch('/api/auth/v3', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: mode, username, password }),
      });
      const data = await res.json();

      if (data.ok) {
        // Store V3 auth data for client-side features
        if (data.token) {
          sessionStorage.setItem('anet_v3_auth', JSON.stringify({
            user: data.user,
            token: data.token,
            networks: data.networks || [],
            currentNetwork: data.network_id || data.networks?.[0]?.network_id || '',
          }));
        }
        window.location.assign('/');
        return;
      }

      setError(data.error || t('操作失败，请重试', 'Please try again'));
    } catch {
      setError(t('连接失败，请检查网络后重试', 'Connection failed. Please try again.'));
    }
    setPending(false);
  };

  const login = mode === 'login';
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <header>
          <BrandMark size={64} />
          <h1>{login ? t('连接你的工作区', 'Connect to your workspace') : t('创建 ANet 账号', 'Create your ANet account')}</h1>
          <p>{login ? t('登录 ANet，继续和你的 Agent 协作。', 'Sign in to ANet to continue working with your agents.')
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
          {error && <p role="alert">{error}</p>}
          <button type="submit" className={styles.submit} disabled={pending || !password || !username.trim()}>
            {pending ? (login ? t('登录中…', 'Signing in…') : t('注册中…', 'Registering…'))
              : (login ? t('登录工作区', 'Sign in') : t('创建账号', 'Create account'))}
          </button>
        </form>
        <button type="button" className={styles.mode} disabled={pending}
          onClick={() => { setMode(login ? 'register' : 'login'); setShowPassword(false); setError(''); }}>
          {login ? t('没有账号？注册', 'No account? Register') : t('已有账号？登录', 'Already registered? Sign in')}
        </button>
        <footer><a href="https://anet.sh">ANet Dashboard</a> · v{DASHBOARD_VERSION}</footer>
      </div>
    </main>
  );
}
