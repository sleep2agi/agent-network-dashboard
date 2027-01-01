'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useT } from '../lib/ui-lang';
import { formatAuthError } from '../lib/login-oauth';

export interface AdminUserRow {
  user_id: string;
  username: string;
  display_name?: string | null;
  role: string;
  status: 'active' | 'pending' | 'disabled' | string;
  created_at?: string;
  networks?: Array<{ network_id: string; network_name?: string | null; role: string }>;
  identities?: Array<{ provider: string }>;
  active_sessions?: number;
}

type FilterStatus = 'all' | 'pending' | 'active' | 'disabled';

const PROVIDER_LABELS: Record<string, string> = {
  github: 'GitHub',
  feishu: '飞书 / Lark',
  google: 'Google',
  phone: 'Phone',
};

export function UserGovernancePanel() {
  const t = useT();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessNote, setAccessNote] = useState('');
  const [filter, setFilter] = useState<FilterStatus>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [resetTarget, setResetTarget] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmDisableId, setConfirmDisableId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setAccessNote('');
    try {
      const res = await fetch('/api/hub/admin/users', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        setAccessNote(t('登录已失效，请重新登录。', 'Session expired. Please sign in again.'));
        return;
      }
      if (res.status === 403) {
        setAccessNote(t(
          '当前账号不是 Hub 管理员，无权管理用户列表与审批队列。',
          'Hub administrator privileges are required to govern users.',
        ));
        return;
      }
      if (res.status === 404) {
        setAccessNote(t(
          '当前 Hub 版本尚未支持管理员用户治理接口，请升级 Hub。',
          'This Hub version does not support admin user governance yet.',
        ));
        return;
      }
      if (!res.ok || !Array.isArray(data?.users)) {
        setAccessNote(formatAuthError(data?.error, t));
        return;
      }
      setUsers(data.users);
    } catch {
      setAccessNote(t('无法连接到 Hub，请检查服务状态。', 'Unable to reach Hub.'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadUsers(); }, 0);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  const runAction = async (
    userId: string,
    action: 'status' | 'reset-password' | 'revoke-sessions',
    body: Record<string, unknown>,
    successMsg: (data: Record<string, unknown>) => string,
  ) => {
    setBusyId(userId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/hub/admin/users/${encodeURIComponent(userId)}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setFeedback({ kind: 'err', text: formatAuthError(data?.error, t) });
        return;
      }
      setFeedback({ kind: 'ok', text: successMsg(data) });
      setConfirmDisableId(null);
      if (action === 'reset-password') {
        setResetTarget(null);
        setNewPassword('');
      }
      await loadUsers();
    } catch {
      setFeedback({ kind: 'err', text: t('操作失败：Hub 不可达。', 'Action failed: Hub unreachable.') });
    } finally {
      setBusyId(null);
    }
  };

  const counts = useMemo(() => {
    let pending = 0;
    let active = 0;
    let disabled = 0;
    for (const u of users) {
      if (u.status === 'pending') pending++;
      else if (u.status === 'disabled') disabled++;
      else active++;
    }
    return { all: users.length, pending, active, disabled };
  }, [users]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter(u => {
      const st = u.status === 'pending' || u.status === 'disabled' ? u.status : 'active';
      if (filter !== 'all' && st !== filter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q)
        || (u.display_name || '').toLowerCase().includes(q)
        || u.user_id.toLowerCase().includes(q)
      );
    });
  }, [users, filter, query]);

  if (loading && users.length === 0) {
    return (
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-sm text-[var(--fg-muted)]">
        {t('正在加载用户治理列表…', 'Loading user governance list…')}
      </section>
    );
  }

  if (accessNote) {
    return (
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 space-y-2">
        <h2 className="text-sm font-semibold text-[var(--fg)]">{t('用户治理与注册审批', 'User Governance & Approval')}</h2>
        <p className="text-sm text-[var(--fg-muted)]">{accessNote}</p>
      </section>
    );
  }

  const statusChip = (status: string) => {
    if (status === 'pending') {
      return {
        label: t('待审批', 'Pending'),
        cls: 'border-[var(--warning)] text-[var(--warning)] bg-[var(--bg)]',
      };
    }
    if (status === 'disabled') {
      return {
        label: t('已禁用', 'Disabled'),
        cls: 'border-[var(--danger)] text-[var(--danger)] bg-[var(--bg)]',
      };
    }
    return {
      label: t('正常', 'Active'),
      cls: 'border-[var(--success)] text-[var(--success)] bg-[var(--bg)]',
    };
  };

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--fg)]">
            {t('用户治理与注册审批', 'User Governance & Approval')}
            <span className="ml-2 text-xs font-normal text-[var(--fg-muted)]">
              ({counts.all})
            </span>
          </h2>
          <p className="mt-1 text-xs text-[var(--fg-muted)]">
            {t(
              '支持审批新用户、启用/禁用（内置防自锁与最后管理员保护）、重置密码及一键强制下线。',
              'Approve pending signups, enable/disable accounts (self-lock & last-admin protected), reset passwords, and revoke active sessions.',
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={loadUsers}
          disabled={loading}
          className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg)]"
        >
          {loading ? t('刷新中…', 'Refreshing…') : t('刷新列表', 'Refresh')}
        </button>
      </div>

      {/* Filters + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: t(`全部 (${counts.all})`, `All (${counts.all})`) },
              { id: 'pending', label: t(`待审批 (${counts.pending})`, `Pending (${counts.pending})`) },
              { id: 'active', label: t(`正常 (${counts.active})`, `Active (${counts.active})`) },
              { id: 'disabled', label: t(`已禁用 (${counts.disabled})`, `Disabled (${counts.disabled})`) },
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              aria-pressed={filter === tab.id}
              className={`min-h-9 rounded-lg border px-3 py-1 text-xs transition-colors ${
                filter === tab.id
                  ? 'border-[var(--accent)] bg-[var(--tonal-bg)] text-[var(--accent-text)] font-medium'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('搜索用户名 / 昵称 / ID…', 'Search username / display name / ID…')}
          aria-label={t('搜索用户', 'Search users')}
          className="w-full sm:w-64 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus:border-[var(--accent)] focus:outline-none"
        />
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`rounded-xl border px-3 py-2 text-xs ${
            feedback.kind === 'ok'
              ? 'border-[var(--success)] bg-[var(--bg)] text-[var(--success)]'
              : 'border-[var(--danger)] bg-[var(--bg)] text-[var(--danger)]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] py-6 text-center text-xs text-[var(--fg-muted)]">
          {t('当前筛选条件下暂无用户。', 'No users match the current filter.')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map(u => {
            const chip = statusChip(u.status);
            const busy = busyId === u.user_id;
            const providers = Array.isArray(u.identities) ? u.identities : [];
            const activeSessions = typeof u.active_sessions === 'number' ? u.active_sessions : 0;
            const netCount = Array.isArray(u.networks) ? u.networks.length : 0;
            return (
              <div
                key={u.user_id}
                data-admin-user-row={u.user_id}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--fg)]">{u.username}</span>
                      {u.display_name && u.display_name !== u.username && (
                        <span className="text-xs text-[var(--fg-muted)]">({u.display_name})</span>
                      )}
                      <span className={`rounded-lg border px-2 py-0.5 text-xs ${chip.cls}`}>
                        {chip.label}
                      </span>
                      <span className="rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--fg-muted)]">
                        {u.role === 'admin' ? t('Hub 管理员', 'Hub Admin') : t('成员', 'User')}
                      </span>
                      {providers.map((ident, idx) => (
                        <span
                          key={`${ident.provider}-${idx}`}
                          className="rounded-lg bg-[var(--tonal-bg)] px-2 py-0.5 text-xs text-[var(--accent-text)]"
                        >
                          {PROVIDER_LABELS[ident.provider] || ident.provider}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-[var(--fg-dim)]">
                      <span className="font-mono">{u.user_id}</span>
                      <span>{t(`活跃会话：${activeSessions}`, `Active sessions: ${activeSessions}`)}</span>
                      <span>{t(`所属网络：${netCount}`, `Networks: ${netCount}`)}</span>
                    </div>
                  </div>

                  {/* Governance actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {u.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runAction(
                            u.user_id,
                            'status',
                            { status: 'active' },
                            () => t(`已批准 ${u.username} 并启用账号。`, `Approved ${u.username}.`),
                          )}
                          className="min-h-9 rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          {t('批准通过', 'Approve')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runAction(
                            u.user_id,
                            'status',
                            { status: 'disabled' },
                            () => t(`已拒绝并禁用 ${u.username}。`, `Rejected & disabled ${u.username}.`),
                          )}
                          className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1 text-xs text-[var(--danger)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                        >
                          {t('拒绝', 'Reject')}
                        </button>
                      </>
                    )}

                    {u.status === 'disabled' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runAction(
                          u.user_id,
                          'status',
                          { status: 'active' },
                          () => t(`已重新启用 ${u.username}。`, `Re-enabled ${u.username}.`),
                        )}
                        className="min-h-9 rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {t('重新启用', 'Enable')}
                      </button>
                    )}

                    {u.status !== 'pending' && u.status !== 'disabled' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setResetTarget(resetTarget === u.user_id ? null : u.user_id);
                            setNewPassword('');
                            setConfirmDisableId(null);
                          }}
                          className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1 text-xs text-[var(--fg)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                        >
                          {t('重置密码', 'Reset Password')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runAction(
                            u.user_id,
                            'revoke-sessions',
                            {},
                            d => t(
                              `已强制下线 ${u.username}（吊销会话：${Number(d.revoked ?? 0)}）。`,
                              `Revoked ${Number(d.revoked ?? 0)} session(s) for ${u.username}.`,
                            ),
                          )}
                          className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1 text-xs text-[var(--fg)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                        >
                          {t('强制下线', 'Revoke Sessions')}
                        </button>
                        {confirmDisableId === u.user_id ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => runAction(
                              u.user_id,
                              'status',
                              { status: 'disabled' },
                              d => t(
                                `已禁用 ${u.username} 并吊销 ${Number(d.revoked ?? 0)} 条凭证。`,
                                `Disabled ${u.username} (revoked ${Number(d.revoked ?? 0)} token(s)).`,
                              ),
                            )}
                            className="min-h-9 rounded-lg border border-[var(--danger)] bg-[var(--bg-secondary)] px-3 py-1 text-xs font-medium text-[var(--danger)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                          >
                            {t('确认禁用', 'Confirm Disable')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setConfirmDisableId(u.user_id);
                              setResetTarget(null);
                            }}
                            className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1 text-xs text-[var(--danger)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                          >
                            {t('禁用', 'Disable')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {resetTarget === u.user_id && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5">
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder={t('输入新密码（重置后将立即吊销该用户现有会话）', 'New password (revokes existing sessions)')}
                      aria-label={t('新密码', 'New password')}
                      className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy || !newPassword}
                      onClick={() => runAction(
                        u.user_id,
                        'reset-password',
                        { new_password: newPassword },
                        d => t(
                          `已重置 ${u.username} 密码并吊销 ${Number(d.revoked ?? 0)} 个会话。`,
                          `Reset password for ${u.username} (revoked ${Number(d.revoked ?? 0)} session(s)).`,
                        ),
                      )}
                      className="min-h-9 rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-medium text-[var(--accent-fg)] disabled:opacity-50"
                    >
                      {t('确认重置', 'Confirm Reset')}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setResetTarget(null); setNewPassword(''); }}
                      className="min-h-9 rounded-lg border border-[var(--border)] px-3 py-1 text-xs text-[var(--fg-muted)]"
                    >
                      {t('取消', 'Cancel')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
