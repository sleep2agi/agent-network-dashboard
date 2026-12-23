'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  copyText,
  defaultLifecycleScope,
  detectDashboardLang,
  formatAuditCount,
  formatShowAllLabel,
  grantWriteErrorMessage,
  hasGrantCapability,
  lifecycleAuditRowView,
  lifecycleGrantsSupportedByServer,
  NODE_AUDIT_PREVIEW_LIMIT,
  requiresDeleteConfirmation,
  sameGrantScope,
  scopeHumanLabel,
  toggleLifecycleCapability,
  updateActiveLifecycleScope,
  type DashboardLang,
  type DeptChoice,
  type GrantDraft,
  type GrantScopeKind,
  type GrantScopeTarget,
  type LifecycleAuditRecord,
  type LifecycleCapability,
  type NodeChoice,
} from '@/app/lib/node-lifecycle-grants';

function SwitchTrack({ enabled, danger }: { enabled: boolean; danger?: boolean }) {
  const on = danger ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]';
  return (
    <span aria-hidden="true" className={`inline-flex h-5 w-9 items-center rounded-full transition-colors ${
      enabled ? on : 'bg-[var(--control-off)] inset-ring-1 inset-ring-[var(--fg-muted)]'
    }`}>
      <span className={`size-3.5 rounded-full transition-transform ${
        enabled ? 'translate-x-[19px] bg-[var(--bg)]' : 'translate-x-[3px] bg-[var(--fg)]'
      }`} />
    </span>
  );
}

interface NodeLifecycleGrantsCardProps {
  nodeId: string;
  networkId?: string;
  nodeDeptId?: string | null;
  nodeChoices?: readonly NodeChoice[];
}

export function NodeLifecycleGrantsCard(props: NodeLifecycleGrantsCardProps) {
  return <GrantsCard key={JSON.stringify([props.networkId, props.nodeId])} {...props} />;
}

function GrantsCard({
  nodeId,
  networkId,
  nodeDeptId = null,
  nodeChoices = [],
}: NodeLifecycleGrantsCardProps) {
  const [lang] = useState<DashboardLang>(() => detectDashboardLang());
  const [grants, setGrants] = useState<GrantDraft[] | null>(null);
  const [serverCaps, setServerCaps] = useState<readonly string[] | null>(null);
  const [loadStatus, setLoadStatus] = useState<number | null>(null);
  const [depts, setDepts] = useState<DeptChoice[]>([]);
  const [scope, setScope] = useState<GrantScopeTarget>({ scope_kind: 'network', scope_id: '' });
  const [scopeTouched, setScopeTouched] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [reloginNeeded, setReloginNeeded] = useState(false);
  const [okMsg, setOkMsg] = useState('');
  const [pending, setPending] = useState<{ before: GrantDraft[]; target: GrantScopeTarget; next: GrantDraft[] } | null>(null);

  // Collapsible audit section ("它做过的操作"), collapsed by default
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditRecords, setAuditRecords] = useState<LifecycleAuditRecord[] | null>(null);
  const [auditError, setAuditError] = useState('');
  const [auditErrorStatus, setAuditErrorStatus] = useState<number | null>(null);
  const [showAllAudit, setShowAllAudit] = useState(false);

  // Load departments (best-effort; 404 on legacy Hubs silently falls back to [])
  useEffect(() => {
    if (!nodeId) return;
    let alive = true;
    const q = networkId ? `?network_id=${encodeURIComponent(networkId)}` : '';
    void fetch(`/api/hub/departments${q}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!alive || !res.ok) return;
        const data = (await res.json().catch(() => ({}))) as { departments?: Array<{ id?: string; department_id?: string; name?: string }> };
        if (!alive || !Array.isArray(data.departments)) return;
        const parsed: DeptChoice[] = [];
        for (const d of data.departments) {
          const id = typeof d.id === 'string' ? d.id : typeof d.department_id === 'string' ? d.department_id : '';
          const name = typeof d.name === 'string' ? d.name : '';
          if (id && name) parsed.push({ id, name });
        }
        setDepts(parsed);
      })
      .catch(() => { /* ignore optional department fetch errors */ });
    return () => { alive = false; };
  }, [nodeId, networkId]);

  // Load current node grants + server capabilities
  useEffect(() => {
    if (!nodeId) {
      setLoadStatus(null);
      setGrants(null);
      setServerCaps(null);
      return;
    }
    let alive = true;
    setErrorMsg('');
    setOkMsg('');
    setReloginNeeded(false);
    setPending(null);
    setAuditOpen(false);
    setAuditRecords(null);
    setAuditError('');
    setAuditErrorStatus(null);
    setShowAllAudit(false);
    setScopeTouched(false);

    void fetch(`/api/hub/nodes/${encodeURIComponent(nodeId)}/grants`, { cache: 'no-store' })
      .then(async (res) => {
        if (!alive) return;
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          grants?: GrantDraft[];
          capabilities?: string[];
          relogin?: boolean;
        };
        setLoadStatus(res.status);
        if (res.ok && data.ok !== false) {
          const loaded = Array.isArray(data.grants) ? data.grants : [];
          setGrants(loaded);
          setServerCaps(Array.isArray(data.capabilities) ? data.capabilities : []);
          setScope(defaultLifecycleScope(nodeDeptId, [], loaded));
        } else {
          setGrants([]);
          setServerCaps([]);
          if (res.status === 401 || data.relogin) setReloginNeeded(true);
        }
      })
      .catch(() => {
        if (!alive) return;
        setLoadStatus(502);
        setGrants([]);
        setServerCaps([]);
      });
    return () => { alive = false; };
  }, [nodeId, nodeDeptId]);

  useEffect(() => {
    if (scopeTouched || grants === null) return;
    setScope(defaultLifecycleScope(nodeDeptId, depts, grants));
  }, [depts, grants, nodeDeptId, scopeTouched]);

  const loadAudits = useCallback(async () => {
    if (!nodeId) return;
    setAuditLoading(true);
    setAuditError('');
    setAuditErrorStatus(null);
    try {
      const res = await fetch(`/api/hub/nodes/${encodeURIComponent(nodeId)}/lifecycle-audit?limit=50`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        audits?: LifecycleAuditRecord[];
        relogin?: boolean;
      };
      if (res.ok && data.ok !== false) {
        setAuditRecords(Array.isArray(data.audits) ? data.audits : []);
      } else {
        setAuditErrorStatus(res.status);
        if (res.status === 401 || data.relogin) {
          setReloginNeeded(true);
          setAuditError(copyText('errAuthExpired', lang));
        } else if (res.status === 403) {
          setAuditError(copyText('auditForbidden', lang));
        } else {
          setAuditError(copyText('auditError', lang));
        }
      }
    } catch {
      setAuditErrorStatus(502);
      setAuditError(copyText('auditError', lang));
    } finally {
      setAuditLoading(false);
    }
  }, [nodeId, lang]);

  useEffect(() => {
    if (auditOpen && auditRecords === null && !auditLoading && !auditError) {
      void loadAudits();
    }
  }, [auditOpen, auditRecords, auditLoading, auditError, loadAudits]);

  const auditRows = useMemo(
    () => (auditRecords ?? []).map((r) => lifecycleAuditRowView(r, depts, nodeChoices, lang)),
    [auditRecords, depts, nodeChoices, lang],
  );

  // Legacy Hub / unsupported / missing nodeId: hide gracefully without crashing
  const visible = lifecycleGrantsSupportedByServer({ grantsStatus: loadStatus, serverCaps });
  if (!nodeId || !visible) return null;

  const createEnabled = hasGrantCapability(grants, 'node_lifecycle');
  const deleteEnabled = hasGrantCapability(grants, 'node_delete');
  const scopeComplete = scope.scope_kind === 'network' || Boolean(scope.scope_id.trim());
  const scopeDirty = grants?.some(g => (g.capability === 'node_lifecycle' || g.capability === 'node_delete') && !sameGrantScope(g, scope));
  const deleteScopes = grants?.filter(g => g.capability === 'node_delete') ?? [];
  const confirmDeleteOpen = pending && pending.before === grants && pending.target === scope;

  const persistGrants = async (nextGrants: GrantDraft[]): Promise<boolean> => {
    setBusy(true);
    setErrorMsg('');
    setOkMsg('');
    setReloginNeeded(false);
    try {
      const res = await fetch(`/api/hub/nodes/${encodeURIComponent(nodeId)}/grants`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grants: nextGrants }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        grants?: GrantDraft[];
        error?: string;
        relogin?: boolean;
      };
      if (!res.ok || data.ok === false) {
        if (res.status === 401 || data.relogin) setReloginNeeded(true);
        setErrorMsg(grantWriteErrorMessage(res.status, data.error, lang));
        return false;
      }
      const savedGrants = Array.isArray(data.grants) ? data.grants : nextGrants;
      setGrants(savedGrants);
      setOkMsg(copyText('saved', lang));
      if (auditOpen) void loadAudits();
      return true;
    } catch {
      setErrorMsg(copyText('errGeneric', lang));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const requestChange = (next: GrantDraft[]) => {
    if (busy || !grants) return;
    setErrorMsg('');
    setOkMsg('');
    if (requiresDeleteConfirmation(grants, next)) {
      setScopeTouched(true);
      setPending({ before: grants, target: scope, next });
      return;
    }
    setPending(null);
    void persistGrants(next);
  };

  const applyToggle = (cap: LifecycleCapability, nextVal: boolean) => {
    if (busy || grants === null) return;
    if (nextVal && !scopeComplete) return;
    requestChange(toggleLifecycleCapability(grants, cap, nextVal, scope));
  };

  const handleCreateToggle = () => {
    applyToggle('node_lifecycle', !createEnabled);
  };

  const handleDeleteToggle = () => {
    applyToggle('node_delete', !deleteEnabled);
  };

  const handleConfirmDelete = () => {
    if (!pending || !confirmDeleteOpen || busy || !scopeComplete) return;
    setPending(null);
    void persistGrants(pending.next);
  };

  const handleScopeKindChange = (kind: GrantScopeKind) => {
    setScopeTouched(true);
    setPending(null);
    if (kind === 'network') {
      setScope({ scope_kind: 'network', scope_id: '' });
    } else if (kind === 'department') {
      const nextId = (nodeDeptId && depts.some((d) => d.id === nodeDeptId) ? nodeDeptId : depts[0]?.id) || '';
      setScope({ scope_kind: 'department', scope_id: nextId });
    } else {
      const nextId = nodeChoices[0]?.id || '';
      setScope({ scope_kind: 'node', scope_id: nextId });
    }
  };

  const handleApplyScope = () => {
    if (busy || !grants || !scopeComplete) return;
    requestChange(updateActiveLifecycleScope(grants, scope));
  };

  const shownAuditRows = showAllAudit ? auditRows : auditRows.slice(0, NODE_AUDIT_PREVIEW_LIMIT);

  return (
    <section data-testid="node-lifecycle-grants-card" className="space-y-2.5">
      <div className="text-[11px] font-semibold text-[var(--fg-muted)] tracking-wider">
        {copyText('cardTitle', lang)}
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] divide-y divide-[var(--border)]">
        <div className="px-3 py-2.5 text-[11px] text-[var(--fg-muted)] leading-relaxed">
          {copyText('cardHint', lang)}
        </div>

        {/* Switch 1: Allow creating & starting/stopping agents */}
        <div className="px-3 py-2.5 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium text-[var(--fg)]">
              {copyText('createTitle', lang)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--fg-muted)] leading-relaxed">
              {copyText('createDesc', lang)}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={createEnabled}
            aria-label={copyText('createTitle', lang)}
            data-testid="node-lifecycle-create-switch"
            disabled={busy || (!createEnabled && !scopeComplete)}
            onClick={handleCreateToggle}
            className="inline-flex size-[44px] shrink-0 items-center justify-center disabled:opacity-50"
          >
            <SwitchTrack enabled={createEnabled} />
          </button>
        </div>

        {/* Switch 2: Allow deleting agents it created (high risk + 2nd confirmation) */}
        <div className="px-3 py-2.5 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[12px] font-medium text-[var(--fg)]">
                  {copyText('deleteTitle', lang)}
                </span>
                <span
                  data-testid="node-lifecycle-high-risk-badge"
                  className="inline-flex items-center rounded-full border border-[var(--danger)] px-1.5 py-0.5 text-[11px] leading-none text-[var(--danger)]"
                >
                  {copyText('highRiskBadge', lang)}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--fg-muted)] leading-relaxed">
                {copyText('deleteDesc', lang)}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={deleteEnabled}
              aria-label={copyText('deleteTitle', lang)}
              data-testid="node-lifecycle-delete-switch"
              disabled={busy || (!deleteEnabled && !scopeComplete)}
              onClick={handleDeleteToggle}
              className="inline-flex size-[44px] shrink-0 items-center justify-center disabled:opacity-50"
            >
              <SwitchTrack enabled={deleteEnabled} danger />
            </button>
          </div>

          {confirmDeleteOpen && (
            <div
              role="alertdialog"
              aria-labelledby="node-delete-confirm-title"
              data-testid="node-delete-confirm-dialog"
              className="rounded-lg border border-[var(--danger)] bg-[var(--bg)] p-3 space-y-2"
            >
              <div id="node-delete-confirm-title" className="text-[12px] font-semibold text-[var(--danger)]">
                {copyText(deleteEnabled ? 'changeDeleteTitle' : 'deleteConfirmTitle', lang)}
              </div>
              <p className="break-words text-xs font-medium text-[var(--fg)]">
                {deleteScopes.map(g => scopeHumanLabel(g, depts, nodeChoices, lang)).join('、') || copyText('noDeleteAccess', lang)}
                {' → '}{scopeHumanLabel(scope, depts, nodeChoices, lang)}
              </p>
              <p className="text-[11px] text-[var(--fg)] leading-relaxed">
                {copyText('deleteConfirmBody', lang)}
              </p>
              <p className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
                {copyText('deleteWarning', lang)}
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  data-testid="node-delete-confirm-cancel"
                  disabled={busy}
                  onClick={() => setPending(null)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1 text-[11px] text-[var(--fg)] hover:bg-[var(--hover-tint)] disabled:opacity-50"
                >
                  {copyText('deleteConfirmCancel', lang)}
                </button>
                <button
                  type="button"
                  data-testid="node-delete-confirm-ok"
                  disabled={busy || !scopeComplete}
                  onClick={() => void handleConfirmDelete()}
                  className="rounded-lg border border-[var(--danger)] bg-[var(--danger)] px-2.5 py-1 text-[11px] font-medium text-[var(--bg)] hover:opacity-90 disabled:opacity-50"
                >
                  {busy ? copyText('saving', lang) : copyText(deleteEnabled ? 'changeDeleteOk' : 'deleteConfirmOk', lang)}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Grant scope selector */}
        <div className="px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--fg-muted)]">{copyText('scopeLabel', lang)}</span>
            {scopeDirty && (
              <button
                type="button"
                data-testid="node-lifecycle-scope-apply"
                disabled={busy || !scopeComplete}
                onClick={handleApplyScope}
                className="rounded-lg border border-[var(--accent)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-text)] hover:bg-[var(--hover-tint)] disabled:opacity-50"
              >
                {copyText('scopeApply', lang)}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap" role="radiogroup" aria-label={copyText('scopeLabel', lang)}>
            {(['network', 'department', 'node'] as const).map((kind) => {
              const selected = scope.scope_kind === kind;
              const label =
                kind === 'network'
                  ? copyText('scopeNetwork', lang)
                  : kind === 'department'
                    ? copyText('scopeDepartment', lang)
                    : copyText('scopeNode', lang);
              return (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={`node-lifecycle-scope-${kind}`}
                  disabled={busy}
                  onClick={() => handleScopeKindChange(kind)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors disabled:opacity-50 ${
                    selected
                      ? 'border-[var(--accent)] text-[var(--accent-text)] bg-[var(--bg)] font-medium'
                      : 'border-[var(--border)] text-[var(--fg-muted)] hover:bg-[var(--hover-tint)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {scope.scope_kind === 'department' && (
            <select
              data-testid="node-lifecycle-dept-select"
              value={scope.scope_id}
              disabled={busy}
              onChange={(e) => { setPending(null); setScopeTouched(true); setScope({ scope_kind: 'department', scope_id: e.target.value }); }}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)] disabled:opacity-50"
            >
              <option value="">{copyText('scopeDeptPlaceholder', lang)}</option>
              {depts.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          )}

          {scope.scope_kind === 'node' && (
            <>
              <select
                data-testid="node-lifecycle-node-select"
                value={scope.scope_id}
                disabled={busy}
                onChange={(e) => { setPending(null); setScopeTouched(true); setScope({ scope_kind: 'node', scope_id: e.target.value }); }}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)] disabled:opacity-50"
              >
                <option value="">{copyText('scopeNodePlaceholder', lang)}</option>
                {nodeChoices.map((n) => (
                  <option key={n.id} value={n.id}>{n.label}</option>
                ))}
              </select>
              <div className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
                {copyText('nodeScopeCreateNote', lang)}
              </div>
            </>
          )}
        </div>

        {/* Feedback banners */}
        {(errorMsg || okMsg) && (
          <div className="px-3 py-2 text-[11px] flex items-center justify-between gap-2">
            <span
              data-testid="node-lifecycle-grants-msg"
              className={errorMsg ? 'text-[var(--danger)]' : 'text-[var(--success)]'}
            >
              {errorMsg || okMsg}
            </span>
            {reloginNeeded && (
              <Link
                href="/login"
                className="shrink-0 font-medium text-[var(--accent-text)] underline"
              >
                {copyText('reloginLink', lang)}
              </Link>
            )}
          </div>
        )}

        {/* Collapsible audit log: "它做过的操作" (collapsed by default) */}
        <div data-testid="node-lifecycle-audit-section">
          <button
            type="button"
            aria-expanded={auditOpen}
            data-testid="node-lifecycle-audit-toggle"
            onClick={() => setAuditOpen((v) => !v)}
            className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--hover-tint)] transition-colors"
          >
            <span className="text-[12px] font-medium text-[var(--fg)]">
              {copyText('auditTitle', lang)}
            </span>
            <span className="flex items-center gap-2 text-[11px] text-[var(--fg-muted)]">
              {auditRecords && auditRecords.length > 0 && (
                <span>{formatAuditCount(auditRecords.length, lang)}</span>
              )}
              <span aria-hidden="true">{auditOpen ? '▴' : '▾'}</span>
            </span>
          </button>

          {auditOpen && (
            <div data-testid="node-lifecycle-audit-body" className="px-3 pb-3 space-y-2 border-t border-[var(--border)] pt-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
                  {copyText('auditHint', lang)}
                </span>
                <button
                  type="button"
                  data-testid="node-lifecycle-audit-refresh"
                  disabled={auditLoading}
                  onClick={() => void loadAudits()}
                  className="shrink-0 rounded-lg border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--accent-text)] hover:bg-[var(--hover-tint)] disabled:opacity-50"
                >
                  {copyText('auditRefresh', lang)}
                </button>
              </div>

              {auditLoading ? (
                <div data-testid="node-lifecycle-audit-loading" className="text-[11px] text-[var(--fg-muted)]">
                  {copyText('auditLoading', lang)}
                </div>
              ) : auditError ? (
                <div
                  data-testid="node-lifecycle-audit-error"
                  className={`text-[11px] ${auditErrorStatus === 403 ? 'text-[var(--fg-muted)]' : 'text-[var(--danger)]'}`}
                >
                  {auditError}
                </div>
              ) : auditRows.length === 0 ? (
                <div data-testid="node-lifecycle-audit-empty" className="text-[11px] text-[var(--fg-muted)]">
                  {copyText('auditEmpty', lang)}
                </div>
              ) : (
                <div data-testid="node-lifecycle-audit-list" className="space-y-1.5">
                  {shownAuditRows.map((row) => (
                    <div
                      key={row.key}
                      className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[var(--fg)]">
                          {row.operationLabel}
                        </span>
                        <span
                          className={`text-[11px] font-medium ${
                            row.outcomeTone === 'blocked'
                              ? 'text-[var(--danger)]'
                              : row.outcomeTone === 'adopted'
                                ? 'text-[var(--warning)]'
                                : 'text-[var(--success)]'
                          }`}
                        >
                          {row.outcomeLabel}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--fg)] break-words">
                        {row.actorTargetLine}
                      </div>
                      {row.reasonLine && (
                        <div className="text-[11px] text-[var(--danger)] break-words">
                          {row.reasonLine}
                        </div>
                      )}
                      {row.granterLine && (
                        <div className="text-[11px] text-[var(--fg-muted)]">
                          {row.granterLine}
                        </div>
                      )}
                      {row.grantSummary && (
                        <div className="text-[11px] text-[var(--fg-muted)]">
                          {row.grantSummary}
                        </div>
                      )}
                      <div className="text-[11px] text-[var(--fg-muted)]">
                        {row.timeText}
                      </div>
                    </div>
                  ))}

                  {auditRows.length > NODE_AUDIT_PREVIEW_LIMIT && (
                    <button
                      type="button"
                      data-testid="node-lifecycle-audit-show-all"
                      onClick={() => setShowAllAudit((v) => !v)}
                      className="pt-0.5 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                    >
                      {showAllAudit
                        ? copyText('auditShowLess', lang)
                        : formatShowAllLabel(auditRows.length, lang)}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
