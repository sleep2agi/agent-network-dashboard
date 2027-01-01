'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '../lib/ui-lang';
import { formatAuthError } from '../lib/login-oauth';
import type { FeishuDomain, RegistrationMode } from '../lib/admin-auth-proxy';

interface SettingsSnapshot {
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

const EMPTY_SETTINGS: SettingsSnapshot = {
  registration_mode: 'open',
  github: { enabled: false, client_id: '', callback_url: '', has_client_secret: false },
  feishu: { enabled: false, app_id: '', callback_url: '', domain: 'feishu', has_app_secret: false },
};

export function AuthProvidersPanel() {
  const t = useT();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [accessNote, setAccessNote] = useState('');
  const [vaultError, setVaultError] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [settings, setSettings] = useState<SettingsSnapshot>(EMPTY_SETTINGS);
  const [githubSecret, setGithubSecret] = useState('');
  const [clearGithubSecret, setClearGithubSecret] = useState(false);
  const [feishuSecret, setFeishuSecret] = useState('');
  const [clearFeishuSecret, setClearFeishuSecret] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setAccessNote('');
    setVaultError(false);
    try {
      const res = await fetch('/api/hub/admin/auth-settings', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        setAccessNote(t('登录已失效，请重新登录。', 'Session expired. Please sign in again.'));
        return;
      }
      if (res.status === 403) {
        setAccessNote(t(
          '当前账号不是 Hub 管理员，无权查看或修改全局认证与 OAuth 配置。',
          'Hub administrator privileges are required to view or edit global auth settings.',
        ));
        return;
      }
      if (res.status === 404) {
        setAccessNote(t(
          '当前 Hub 版本尚未支持管理员认证与 OAuth 配置接口，请升级 Hub。',
          'This Hub version does not support admin auth settings yet. Please upgrade Hub.',
        ));
        return;
      }
      if (res.status === 503 && data?.error === 'vault_unavailable') {
        setVaultError(true);
        setAccessNote(formatAuthError('vault_unavailable', t));
        return;
      }
      if (!res.ok || !data?.ok) {
        setAccessNote(formatAuthError(data?.error, t));
        return;
      }
      setSettings({
        registration_mode: data.registration_mode,
        github: {
          enabled: data.github?.enabled === true,
          client_id: data.github?.client_id || '',
          callback_url: data.github?.callback_url || '',
          has_client_secret: data.github?.has_client_secret === true,
        },
        feishu: {
          enabled: data.feishu?.enabled === true,
          app_id: data.feishu?.app_id || '',
          callback_url: data.feishu?.callback_url || '',
          domain: data.feishu?.domain === 'lark' ? 'lark' : 'feishu',
          has_app_secret: data.feishu?.has_app_secret === true,
        },
      });
      setGithubSecret('');
      setClearGithubSecret(false);
      setFeishuSecret('');
      setClearFeishuSecret(false);
    } catch {
      setAccessNote(t('无法连接到 Hub，请检查服务状态。', 'Unable to reach Hub.'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadSettings(); }, 0);
    return () => clearTimeout(timer);
  }, [loadSettings]);

  const saveSettings = async () => {
    setSaving(true);
    setFeedback(null);
    setVaultError(false);

    const payload = {
      registration_mode: settings.registration_mode,
      github: {
        enabled: settings.github.enabled,
        client_id: settings.github.client_id.trim(),
        callback_url: settings.github.callback_url.trim(),
        ...(clearGithubSecret
          ? { clear_secret: true }
          : githubSecret.trim()
            ? { client_secret: githubSecret.trim() }
            : {}),
      },
      feishu: {
        enabled: settings.feishu.enabled,
        app_id: settings.feishu.app_id.trim(),
        callback_url: settings.feishu.callback_url.trim(),
        domain: settings.feishu.domain,
        ...(clearFeishuSecret
          ? { clear_secret: true }
          : feishuSecret.trim()
            ? { app_secret: feishuSecret.trim() }
            : {}),
      },
    };

    try {
      const res = await fetch('/api/hub/admin/auth-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 503 && data?.error === 'vault_unavailable') {
        setVaultError(true);
        setFeedback({ kind: 'err', text: formatAuthError('vault_unavailable', t) });
        return;
      }
      if (!res.ok || !data?.ok) {
        setFeedback({ kind: 'err', text: formatAuthError(data?.error, t) });
        return;
      }
      setSettings({
        registration_mode: data.registration_mode,
        github: {
          enabled: data.github?.enabled === true,
          client_id: data.github?.client_id || '',
          callback_url: data.github?.callback_url || '',
          has_client_secret: data.github?.has_client_secret === true,
        },
        feishu: {
          enabled: data.feishu?.enabled === true,
          app_id: data.feishu?.app_id || '',
          callback_url: data.feishu?.callback_url || '',
          domain: data.feishu?.domain === 'lark' ? 'lark' : 'feishu',
          has_app_secret: data.feishu?.has_app_secret === true,
        },
      });
      // Immediately scrub secrets from browser memory after save.
      setGithubSecret('');
      setClearGithubSecret(false);
      setFeishuSecret('');
      setClearFeishuSecret(false);
      setFeedback({ kind: 'ok', text: t('认证与 OAuth 配置已加密保存。', 'Authentication & OAuth settings saved.') });
    } catch {
      setFeedback({ kind: 'err', text: t('保存失败：Hub 不可达。', 'Save failed: Hub unreachable.') });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-sm text-[var(--fg-muted)]">
        {t('正在加载认证与 OAuth 配置…', 'Loading auth & OAuth settings…')}
      </section>
    );
  }

  if (accessNote) {
    return (
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 space-y-2">
        <h2 className="text-sm font-semibold text-[var(--fg)]">{t('注册策略与第三方 OAuth 绑定', 'Registration Policy & OAuth')}</h2>
        <p className="text-sm text-[var(--fg-muted)]">{accessNote}</p>
        {vaultError && (
          <p className="text-xs text-[var(--warning)]">
            {t(
              '提示：请在 Hub 环境变量中设置 64 位十六进制 ANET_HUB_SECRET_VAULT_KEY 后重启 Hub，再保存 OAuth Secret。',
              'Hint: configure a 64-hex ANET_HUB_SECRET_VAULT_KEY env var on the Hub before saving OAuth secrets.',
            )}
          </p>
        )}
      </section>
    );
  }

  const inputCls = 'w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus:border-[var(--accent)] focus:outline-none';

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--fg)]">{t('账号注册策略', 'Registration Policy')}</h2>
            <p className="mt-1 text-xs text-[var(--fg-muted)]">
              {t(
                '控制密码注册及首次第三方 OAuth 登录的准入方式（若 Hub 启动环境变量 COMMHUB_REGISTRATION=closed 则强制关闭）。',
                'Controls self-registration and first-time OAuth provisioning.',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={loadSettings}
            disabled={saving}
            className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg)]"
          >
            {t('刷新', 'Refresh')}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('注册策略', 'Registration mode')}>
          {(
            [
              { id: 'open', title: t('开放注册 (open)', 'Open'), desc: t('新用户注册后立即生效', 'Accounts activate immediately') },
              { id: 'approval', title: t('审批注册 (approval)', 'Approval'), desc: t('新用户进入待审批队列', 'Requires admin approval') },
              { id: 'closed', title: t('关闭注册 (closed)', 'Closed'), desc: t('仅允许管理员后台创建', 'Admin-created accounts only') },
            ] as const
          ).map(opt => {
            const active = settings.registration_mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSettings(prev => ({ ...prev, registration_mode: opt.id }))}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--tonal-bg)] text-[var(--fg)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <div className="text-sm font-semibold">{opt.title}</div>
                <div className="mt-1 text-xs text-[var(--fg-muted)]">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* GitHub OAuth */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--fg)]">GitHub OAuth</h3>
              <span className={`mt-1 inline-block rounded-lg px-2 py-0.5 text-xs ${
                settings.github.has_client_secret
                  ? 'bg-[var(--tonal-bg)] text-[var(--success)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--fg-muted)]'
              }`}>
                {settings.github.has_client_secret
                  ? t('Client Secret：已加密保存', 'Client Secret: configured')
                  : t('Client Secret：未配置', 'Client Secret: not set')}
              </span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[var(--fg)] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.github.enabled}
                onChange={e => setSettings(prev => ({ ...prev, github: { ...prev.github, enabled: e.target.checked } }))}
              />
              <span>{t('启用', 'Enable')}</span>
            </label>
          </div>

          <div className="space-y-2">
            <label className="block text-xs text-[var(--fg-muted)]" htmlFor="gh-client-id">Client ID</label>
            <input
              id="gh-client-id"
              type="text"
              value={settings.github.client_id}
              onChange={e => setSettings(prev => ({ ...prev, github: { ...prev.github, client_id: e.target.value } }))}
              placeholder="Ov23li..."
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs text-[var(--fg-muted)]" htmlFor="gh-callback">
              {t('Callback URL（必须以 /api/auth/github/callback 结尾）', 'Callback URL (must end with /api/auth/github/callback)')}
            </label>
            <input
              id="gh-callback"
              type="url"
              value={settings.github.callback_url}
              onChange={e => setSettings(prev => ({ ...prev, github: { ...prev.github, callback_url: e.target.value } }))}
              placeholder="https://hub.example.com/api/auth/github/callback"
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs text-[var(--fg-muted)]" htmlFor="gh-secret">
              {t('Client Secret（留空保留原密文，永不回显明文）', 'Client Secret (leave blank to keep existing)')}
            </label>
            <input
              id="gh-secret"
              type="password"
              autoComplete="new-password"
              disabled={clearGithubSecret}
              value={githubSecret}
              onChange={e => setGithubSecret(e.target.value)}
              placeholder={settings.github.has_client_secret ? '••••••••' : t('输入新的 Client Secret', 'Enter Client Secret')}
              className={inputCls}
            />
            {settings.github.has_client_secret && (
              <label className="inline-flex items-center gap-2 text-xs text-[var(--fg-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearGithubSecret}
                  onChange={e => {
                    setClearGithubSecret(e.target.checked);
                    if (e.target.checked) setGithubSecret('');
                  }}
                />
                <span>{t('清空已保存的 Client Secret', 'Clear saved Client Secret')}</span>
              </label>
            )}
          </div>
        </section>

        {/* Feishu / Lark OAuth */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--fg)]">{t('飞书 / Lark OAuth', 'Feishu / Lark OAuth')}</h3>
              <span className={`mt-1 inline-block rounded-lg px-2 py-0.5 text-xs ${
                settings.feishu.has_app_secret
                  ? 'bg-[var(--tonal-bg)] text-[var(--success)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--fg-muted)]'
              }`}>
                {settings.feishu.has_app_secret
                  ? t('App Secret：已加密保存', 'App Secret: configured')
                  : t('App Secret：未配置', 'App Secret: not set')}
              </span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[var(--fg)] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.feishu.enabled}
                onChange={e => setSettings(prev => ({ ...prev, feishu: { ...prev.feishu, enabled: e.target.checked } }))}
              />
              <span>{t('启用', 'Enable')}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs text-[var(--fg-muted)]" htmlFor="fs-domain">{t('服务区域', 'Domain')}</label>
              <select
                id="fs-domain"
                value={settings.feishu.domain}
                onChange={e => setSettings(prev => ({
                  ...prev,
                  feishu: { ...prev.feishu, domain: e.target.value === 'lark' ? 'lark' : 'feishu' },
                }))}
                className={inputCls}
              >
                <option value="feishu">{t('飞书（feishu.cn）', 'Feishu (feishu.cn)')}</option>
                <option value="lark">{t('Lark 国际版（larksuite.com）', 'Lark (larksuite.com)')}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs text-[var(--fg-muted)]" htmlFor="fs-app-id">App ID</label>
              <input
                id="fs-app-id"
                type="text"
                value={settings.feishu.app_id}
                onChange={e => setSettings(prev => ({ ...prev, feishu: { ...prev.feishu, app_id: e.target.value } }))}
                placeholder="cli_a..."
                className={inputCls}
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs text-[var(--fg-muted)]" htmlFor="fs-callback">
              {t('Callback URL（必须以 /api/auth/feishu/callback 结尾）', 'Callback URL (must end with /api/auth/feishu/callback)')}
            </label>
            <input
              id="fs-callback"
              type="url"
              value={settings.feishu.callback_url}
              onChange={e => setSettings(prev => ({ ...prev, feishu: { ...prev.feishu, callback_url: e.target.value } }))}
              placeholder="https://hub.example.com/api/auth/feishu/callback"
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs text-[var(--fg-muted)]" htmlFor="fs-secret">
              {t('App Secret（留空保留原密文，永不回显明文）', 'App Secret (leave blank to keep existing)')}
            </label>
            <input
              id="fs-secret"
              type="password"
              autoComplete="new-password"
              disabled={clearFeishuSecret}
              value={feishuSecret}
              onChange={e => setFeishuSecret(e.target.value)}
              placeholder={settings.feishu.has_app_secret ? '••••••••' : t('输入新的 App Secret', 'Enter App Secret')}
              className={inputCls}
            />
            {settings.feishu.has_app_secret && (
              <label className="inline-flex items-center gap-2 text-xs text-[var(--fg-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearFeishuSecret}
                  onChange={e => {
                    setClearFeishuSecret(e.target.checked);
                    if (e.target.checked) setFeishuSecret('');
                  }}
                />
                <span>{t('清空已保存的 App Secret', 'Clear saved App Secret')}</span>
              </label>
            )}
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] px-5 py-4">
        <div className="min-w-0 flex-1 text-xs">
          {feedback ? (
            <span className={feedback.kind === 'ok' ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>
              {feedback.text}
            </span>
          ) : (
            <span className="text-[var(--fg-muted)]">
              {t(
                '启用 OAuth 前需同时填好 Client/App ID、有效 HTTPS Callback URL 与 Secret；Secret 仅加密存储于 Hub Vault。',
                'Enabling OAuth requires ID, valid HTTPS callback URL, and encrypted Secret in Hub Vault.',
              )}
            </span>
          )}
          {vaultError && (
            <p className="mt-1 text-xs text-[var(--warning)]">
              {t(
                '请在 Hub 服务器设置 64 位十六进制环境变量 ANET_HUB_SECRET_VAULT_KEY 后重试。',
                'Set a 64-hex ANET_HUB_SECRET_VAULT_KEY environment variable on the Hub and retry.',
              )}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={saveSettings}
          disabled={saving}
          className="min-h-10 shrink-0 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:bg-[var(--bg-elevated)] disabled:text-[var(--fg-dim)]"
        >
          {saving ? t('保存中…', 'Saving…') : t('保存认证配置', 'Save Auth Settings')}
        </button>
      </div>
    </div>
  );
}
