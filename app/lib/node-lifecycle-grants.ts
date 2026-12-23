// #5975 PR 3 (Dashboard) — Pure model, bilingual copy, 12-code denial / orphan handoff
// mappers, incremental grants preservation helpers, and Hub proxy forwarders.
// Zero React / Next.js runtime imports so unit tests run directly under node/bun.

import { withAbortTimeout } from './hub-send-recovery';

export type DashboardLang = 'zh' | 'en';

export type GrantScopeKind = 'network' | 'department' | 'node';
export type GrantLevel = 'read' | 'edit';
export type LifecycleCapability = 'node_lifecycle' | 'node_delete';

export interface GrantDraft {
  capability: string;
  scope_kind: GrantScopeKind;
  scope_id: string;
  level: GrantLevel;
}

export interface GrantScopeTarget {
  scope_kind: GrantScopeKind;
  scope_id: string;
}

export interface DeptChoice {
  id: string;
  name: string;
}

export interface NodeChoice {
  id: string;
  label: string;
}

export interface LifecycleAuditRecord {
  id: number | string;
  action: string;
  target_id?: string | null;
  created_at?: string | null;
  actor_node_id?: string | null;
  actor_alias?: string | null;
  granted_by_user_id?: string | null;
  granted_by_username?: string | null;
  grant_capability?: string | null;
  grant_scope_kind?: string | null;
  grant_scope_id?: string | null;
  operation?: string | null;
  target_node_id?: string | null;
  target_alias?: string | null;
  daemon_node_id?: string | null;
  department_id?: string | null;
  request_id?: string | null;
  outcome?: string | null;
  reason?: string | null;
}

export type LifecycleAuditTone = 'executed' | 'blocked' | 'adopted' | 'neutral';

export interface LifecycleAuditRowView {
  key: string;
  operationLabel: string;
  outcomeLabel: string;
  outcomeTone: LifecycleAuditTone;
  actorTargetLine: string;
  granterLine: string | null;
  grantSummary: string | null;
  reasonLine: string | null;
  timeText: string;
}

/**
 * Quick presets NEVER include node_lifecycle or node_delete (#5975 red line).
 */
export const QUICK_PRESET_CAPABILITIES = ['schedules', 'board', 'rules'] as const;
export const LIFECYCLE_CAPABILITIES: readonly LifecycleCapability[] = ['node_lifecycle', 'node_delete'] as const;
export const NODE_AUDIT_PREVIEW_LIMIT = 3;

export const ALLOWED_SCOPE_KINDS: readonly GrantScopeKind[] = ['network', 'department', 'node'] as const;
export const ALLOWED_LEVELS: readonly GrantLevel[] = ['read', 'edit'] as const;
export const NODE_REF_REGEX = /^[^\x00-\x1f/]{1,120}$/;

const EDIT_ONLY_CAPABILITIES = new Set<string>(['permissions', 'node_lifecycle', 'node_delete']);

/**
 * Hub 12 primary LifecycleGrantErrorCode values (#4054).
 */
export const LIFECYCLE_GRANT_ERROR_CODES = [
  'node_permission_mode_readonly',
  'node_lifecycle_not_granted',
  'node_delete_not_granted',
  'node_lifecycle_department_required',
  'node_lifecycle_scope_denied',
  'cannot_delete_self',
  'cannot_stop_self',
  'cannot_delete_daemon_via_delete_node',
  'cannot_delete_human_or_admin_node',
  'cannot_delete_superior_node',
  'node_create_rate_limited',
  'node_privilege_escalation_denied',
] as const;

export type LifecycleGrantErrorCode = (typeof LIFECYCLE_GRANT_ERROR_CODES)[number];

/**
 * Bilingual UI copy — strictly aligned with ANet负责人 r4/r5/r6 decisions (app#1846).
 * Zero raw internal terms (`node_lifecycle`, `node_delete`, `host_supervisor`, `托管子代理`, `孤儿过继`).
 */
export const NODE_LIFECYCLE_COPY = {
  cardTitle: {
    zh: '让它管理自己建的 agent',
    en: 'Let it manage agents it creates',
  },
  cardHint: {
    zh: '打开后，这个 agent 可以自己新建、启动、停止 agent，不需要用你的账号。',
    en: 'Once enabled, this agent can create, start, and stop agents on its own without using your account.',
  },
  createTitle: {
    zh: '允许新建和启停 agent',
    en: 'Allow creating & starting/stopping agents',
  },
  createDesc: {
    zh: '它新建的 agent 权限不会超过它自己。',
    en: 'Agents it creates will never have more permissions than itself.',
  },
  deleteTitle: {
    zh: '允许删除它建的 agent',
    en: 'Allow deleting agents it created',
  },
  deleteDesc: {
    zh: '只能删除它自己（或它建的 agent）新建出来的 agent；人建的 agent 和它自己都删不了。',
    en: 'Can only delete agents created by itself (or by agents it created); human-created agents and itself cannot be deleted.',
  },
  highRiskBadge: {
    zh: '高风险',
    en: 'High risk',
  },
  deleteWarning: {
    zh: '高风险：只能删除它自己（或它建的 agent）新建出来的 agent；人建的 agent、宿主机守护进程和它自己都删不了；被删 agent 下还有其他 agent 时会交给网络管理员接管。',
    en: 'High risk: can only delete agents created by itself (or by agents it created). Human-created agents, host daemons, and itself cannot be deleted; any remaining agents under it are handed over to a network admin.',
  },
  deleteConfirmTitle: {
    zh: '确认开启「允许删除它建的 agent」？',
    en: 'Enable "Allow deleting agents it created"?',
  },
  deleteConfirmBody: {
    zh: '打开后，这个 agent 可以删除它新建出来的 agent。删除前会保留 30 天备份，每次操作都会记录在下面。',
    en: 'Once enabled, this agent can delete agents it created. A 30-day backup is kept before deletion, and every action is recorded below.',
  },
  deleteConfirmCancel: {
    zh: '取消',
    en: 'Cancel',
  },
  deleteConfirmOk: {
    zh: '确认开启删除权限',
    en: 'Confirm delete access',
  },
  changeDeleteTitle: { zh: '确认变更删除权限范围？', en: 'Change the scope of delete access?' },
  changeDeleteOk: { zh: '确认变更授权', en: 'Confirm access change' },
  noDeleteAccess: { zh: '未授权', en: 'No access' },
  scopeLabel: {
    zh: '授权范围',
    en: 'Grant scope',
  },
  scopeNetwork: {
    zh: '整个网络',
    en: 'Whole network',
  },
  scopeDepartment: {
    zh: '某个部门',
    en: 'A department',
  },
  scopeNode: {
    zh: '指定节点',
    en: 'A node',
  },
  scopeDeptPlaceholder: {
    zh: '请选择部门',
    en: 'Select a department',
  },
  scopeNodePlaceholder: {
    zh: '请选择节点',
    en: 'Select a node',
  },
  scopeApply: {
    zh: '更新范围',
    en: 'Update scope',
  },
  nodeScopeCreateNote: {
    zh: '指定节点范围仅支持对既有目标启停、重启或克隆，不能新建 agent。',
    en: 'Node scope only applies to existing targets (start, stop, restart, or clone) and cannot create new agents.',
  },
  saved: {
    zh: '已保存，马上生效',
    en: 'Saved — in effect now',
  },
  saving: {
    zh: '保存中…',
    en: 'Saving…',
  },
  reloginLink: {
    zh: '前往登录',
    en: 'Sign in again',
  },
  errAuthExpired: {
    zh: '登录状态已失效，请重新登录',
    en: 'Session expired. Please sign in again.',
  },
  errForbidden: {
    zh: '没有权限：只有网络 owner / 管理员能授全网；部门负责人只能授自己负责的部门；节点主人不能给自己的节点授权。',
    en: "Not allowed: only network owners/admins can grant network-wide; department heads only within their departments; a node's owner cannot grant their own node.",
  },
  errNotSupported: {
    zh: '当前 Hub 还不支持这项能力。',
    en: 'This Hub does not support that capability yet.',
  },
  errInvalidLevel: {
    zh: '这项能力只支持「可编辑」级别。',
    en: 'This capability only accepts the "Can edit" level.',
  },
  errScopeGone: {
    zh: '选的部门或节点已经不存在了，请重新选。',
    en: 'The chosen department or node no longer exists; pick again.',
  },
  errGeneric: {
    zh: '保存失败，请稍后重试',
    en: 'Could not save. Please try again.',
  },
  auditTitle: {
    zh: '它做过的操作',
    en: 'Actions it performed',
  },
  auditHint: {
    zh: '记录它发起的新建、克隆、启停、重启、删除及接管移交（仅人类可见）。',
    en: 'Read-only record of agent create, clone, start, stop, restart, delete, and handover actions.',
  },
  auditEmpty: {
    zh: '还没有操作',
    en: 'No actions yet',
  },
  auditRefresh: {
    zh: '刷新',
    en: 'Refresh',
  },
  auditLoading: {
    zh: '正在加载操作记录…',
    en: 'Loading action records…',
  },
  auditForbidden: {
    zh: '当前账号无权查看该操作记录。',
    en: 'You do not have permission to view this action log.',
  },
  auditError: {
    zh: '操作记录加载失败，请稍后重试。',
    en: 'Failed to load action records. Please try again.',
  },
  auditShowLess: {
    zh: '只看最近 3 条',
    en: 'Show latest 3',
  },
  capSchedules: { zh: '定时任务', en: 'Schedules' },
  capBoard: { zh: '任务看板', en: 'Task board' },
  capRules: { zh: '规则文件', en: 'Rules file' },
  capPermissions: { zh: '权限（只能收紧）', en: 'Permissions (tighten only)' },
  opCreate: { zh: '新建 agent', en: 'Create agent' },
  opClone: { zh: '克隆 agent', en: 'Clone agent' },
  opStart: { zh: '启动 agent', en: 'Start agent' },
  opStop: { zh: '停止 agent', en: 'Stop agent' },
  opRestart: { zh: '重启 agent', en: 'Restart agent' },
  opDelete: { zh: '删除 agent', en: 'Delete agent' },
  opOrphanAdopted: { zh: '移交管理', en: 'Handed over' },
  opDenied: { zh: '操作被拦截', en: 'Action blocked' },
  opUnknown: { zh: 'agent 操作', en: 'Agent action' },
  outcomeExecuted: { zh: '已执行', en: 'Executed' },
  outcomeBlocked: { zh: '已拦截', en: 'Blocked' },
  outcomeAdopted: { zh: '已移交', en: 'Handed over' },
  reasonFallback: {
    zh: '未能完成此操作',
    en: 'Could not complete this action',
  },
} as const;

export const LIFECYCLE_REASON_COPY: Record<string, { zh: string; en: string }> = {
  // 12 primary LifecycleGrantErrorCode entries (#4054)
  node_permission_mode_readonly: {
    zh: '它当前为只读模式，不能执行这项操作',
    en: 'This agent is in read-only mode and cannot perform this action',
  },
  node_lifecycle_not_granted: {
    zh: '尚未开启「允许新建和启停 agent」',
    en: '"Allow creating & starting/stopping agents" is not enabled',
  },
  node_delete_not_granted: {
    zh: '尚未开启「允许删除它建的 agent」',
    en: '"Allow deleting agents it created" is not enabled',
  },
  node_lifecycle_department_required: {
    zh: '按部门授权新建时，必须选择授权范围内的部门',
    en: 'Creating under department access requires choosing a department in scope',
  },
  node_lifecycle_scope_denied: {
    zh: '目标不在授权范围内',
    en: 'Target is outside the granted scope',
  },
  cannot_delete_self: {
    zh: '不能删除它自己',
    en: 'Cannot delete itself',
  },
  cannot_stop_self: {
    zh: '不能停止它自己',
    en: 'Cannot stop itself',
  },
  cannot_delete_daemon_via_delete_node: {
    zh: '宿主机守护进程受保护，不能删除',
    en: 'Host daemon is protected and cannot be deleted',
  },
  cannot_delete_human_or_admin_node: {
    zh: '人建的 agent 或管理员节点受保护，不能删除',
    en: 'Human-created or admin agents are protected and cannot be deleted',
  },
  cannot_delete_superior_node: {
    zh: '上级或创建者 agent 受保护，不能删除',
    en: 'Superior or creator agents are protected and cannot be deleted',
  },
  node_create_rate_limited: {
    zh: '1 小时内新建超过 10 个，已暂停',
    en: 'Created more than 10 agents in 1 hour — paused',
  },
  node_privilege_escalation_denied: {
    zh: '操作超出了允许的权限范围，已被拦截',
    en: 'Blocked because the action exceeds allowed permissions',
  },
  // Auxiliary / alias denial codes emitted across Hub lifecycle checks
  grant_missing: {
    zh: '尚未开启这项权限',
    en: 'Required permission is not enabled',
  },
  scope_mismatch: {
    zh: '目标不在授权范围内',
    en: 'Target is outside the granted scope',
  },
  invalid_level: {
    zh: '授权级别不正确，仅支持可编辑',
    en: 'Invalid access level (edit only)',
  },
  self_delete_forbidden: {
    zh: '不能删除它自己',
    en: 'Cannot delete itself',
  },
  daemon_delete_forbidden: {
    zh: '宿主机守护进程受保护，不能删除',
    en: 'Host daemon is protected and cannot be deleted',
  },
  human_node_forbidden: {
    zh: '人建的 agent 或管理员节点受保护，不能删除',
    en: 'Human-created or admin agents are protected and cannot be deleted',
  },
  ancestor_delete_forbidden: {
    zh: '上级或创建者 agent 受保护，不能删除',
    en: 'Superior or creator agents are protected and cannot be deleted',
  },
  node_scope_cannot_create: {
    zh: '只授权了指定节点，不能新建其他 agent',
    en: 'Node-only scope cannot create new agents',
  },
  env_refs_forbidden_for_node: {
    zh: '新建的 agent 不能直接引用密钥',
    en: 'Newly created agents cannot attach secrets',
  },
  copy_secrets_forbidden_for_node: {
    zh: '克隆时不能复制原 agent 的密钥',
    en: 'Cloning cannot copy existing secrets',
  },
  host_supervisor_forbidden_for_node: {
    zh: '不能新建宿主机守护进程',
    en: 'Cannot create a host daemon',
  },
  node_delete_must_use_safe_pipeline: {
    zh: '必须走安全删除流程，直接删除已被拦截',
    en: 'Direct deletion was blocked — safe deletion flow is required',
  },
  capability_not_supported: {
    zh: '当前 Hub 暂不支持这项功能',
    en: 'This Hub does not support this feature yet',
  },
  permission_denied: {
    zh: '当前没有执行这项操作的权限',
    en: 'Permission denied for this action',
  },
};

export function detectDashboardLang(): DashboardLang {
  if (typeof document !== 'undefined') {
    const htmlLang = (document.documentElement?.lang || '').toLowerCase();
    if (htmlLang.startsWith('en')) return 'en';
    if (htmlLang.startsWith('zh')) return 'zh';
  }
  if (typeof navigator !== 'undefined') {
    const navLang = (navigator.language || '').toLowerCase();
    if (navLang.startsWith('en')) return 'en';
  }
  return 'zh';
}

export function copyText(key: keyof typeof NODE_LIFECYCLE_COPY, lang: DashboardLang): string {
  return NODE_LIFECYCLE_COPY[key][lang];
}

export function formatAuditCount(count: number, lang: DashboardLang): string {
  return lang === 'en' ? `${count}` : `${count} 条`;
}

export function formatShowAllLabel(count: number, lang: DashboardLang): string {
  return lang === 'en' ? `View all (${count})` : `查看全部（共 ${count} 条）`;
}

/**
 * Legacy Hub safety gate:
 * Hide the lifecycle grants card gracefully when:
 *   - grants have not finished loading (`grantsStatus === null`), OR
 *   - Hub returned 404 (older Hub without `/grants`) or 401/403 on read, OR
 *   - Hub's `capabilities` list does not include BOTH `node_lifecycle` and `node_delete`.
 */
export function lifecycleGrantsSupportedByServer(input: {
  grantsStatus: number | null;
  serverCaps?: readonly string[] | null;
}): boolean {
  if (input.grantsStatus !== 200) return false;
  if (!Array.isArray(input.serverCaps)) return false;
  return input.serverCaps.includes('node_lifecycle') && input.serverCaps.includes('node_delete');
}

export function hasGrantCapability(grants: readonly GrantDraft[] | null | undefined, cap: string): boolean {
  return !!grants?.some((g) => g.capability === cap);
}

export function defaultLifecycleScope(
  nodeDeptId: string | null | undefined,
  depts: readonly DeptChoice[],
  existingGrants?: readonly GrantDraft[] | null,
): GrantScopeTarget {
  const active = existingGrants?.find((g) => g.capability === 'node_lifecycle' || g.capability === 'node_delete');
  if (active) {
    return {
      scope_kind: active.scope_kind,
      scope_id: active.scope_kind === 'network' ? '' : active.scope_id,
    };
  }
  if (nodeDeptId && depts.some((d) => d.id === nodeDeptId)) {
    return { scope_kind: 'department', scope_id: nodeDeptId };
  }
  return { scope_kind: 'network', scope_id: '' };
}

/**
 * Incrementally toggle `node_lifecycle` or `node_delete` while preserving 100% of
 * all other grants (`schedules`, `board`, `rules`, `permissions`, and the sibling lifecycle cap).
 * Both lifecycle capabilities are strictly `level: 'edit'`.
 */
export function toggleLifecycleCapability(
  existingGrants: readonly GrantDraft[],
  cap: LifecycleCapability,
  enabled: boolean,
  target: GrantScopeTarget,
): GrantDraft[] {
  const kept = existingGrants.filter((g) => g.capability !== cap);
  if (!enabled) return kept;
  const scopeId = target.scope_kind === 'network' ? '' : target.scope_id.trim();
  if (target.scope_kind !== 'network' && !scopeId) return kept;
  return [
    ...kept,
    {
      capability: cap,
      scope_kind: target.scope_kind,
      scope_id: scopeId,
      level: 'edit',
    },
  ];
}

/**
 * Update scope for active lifecycle capabilities only; preserves all other grants untouched.
 */
export function updateActiveLifecycleScope(
  existingGrants: readonly GrantDraft[],
  target: GrantScopeTarget,
): GrantDraft[] {
  const scopeId = target.scope_kind === 'network' ? '' : target.scope_id.trim();
  if (target.scope_kind !== 'network' && !scopeId) return [...existingGrants];
  return existingGrants.map((g) => {
    if (g.capability !== 'node_lifecycle' && g.capability !== 'node_delete') return g;
    return {
      capability: g.capability,
      scope_kind: target.scope_kind,
      scope_id: scopeId,
      level: 'edit',
    };
  });
}

export function capabilityHumanLabel(cap: string, lang: DashboardLang): string {
  switch (cap) {
    case 'node_lifecycle':
      return copyText('createTitle', lang);
    case 'node_delete':
      return copyText('deleteTitle', lang);
    case 'schedules':
      return copyText('capSchedules', lang);
    case 'board':
      return copyText('capBoard', lang);
    case 'rules':
      return copyText('capRules', lang);
    case 'permissions':
      return copyText('capPermissions', lang);
    default:
      return copyText('opUnknown', lang);
  }
}

export function sameGrantScope(a: GrantScopeTarget, b: GrantScopeTarget): boolean {
  return a.scope_kind === b.scope_kind && (a.scope_kind === 'network' || a.scope_id.trim() === b.scope_id.trim());
}

export function requiresDeleteConfirmation(before: readonly GrantDraft[], next: readonly GrantDraft[]): boolean {
  const current = before.filter(g => g.capability === 'node_delete');
  const proposed = next.filter(g => g.capability === 'node_delete');
  // Revocation is immediate. Compare every grant, including upgrades from read to edit.
  return proposed.length > 0 && (current.length !== proposed.length || proposed.some((g, i) =>
    g.level !== current[i].level || !sameGrantScope(g, current[i])));
}

export function scopeHumanLabel(
  scope: GrantScopeTarget,
  depts: readonly DeptChoice[],
  nodes: readonly NodeChoice[],
  lang: DashboardLang,
): string {
  if (scope.scope_kind === 'network') return copyText('scopeNetwork', lang);
  if (scope.scope_kind === 'department') {
    const found = depts.find((d) => d.id === scope.scope_id)?.name.trim();
    if (!found || found === scope.scope_id) return lang === 'en' ? 'Original department' : '原部门';
    return lang === 'en' ? `Department ${found}` : `部门 ${found}`;
  }
  const found = nodes.find((n) => n.id === scope.scope_id)?.label.trim();
  if (!found || found === scope.scope_id) return lang === 'en' ? 'Original node' : '原节点';
  return lang === 'en' ? `Node ${found}` : `节点 ${found}`;
}

const clean = (v: string | null | undefined): string => (typeof v === 'string' ? v.trim() : '');

export function lifecycleOperationLabel(
  record: Pick<LifecycleAuditRecord, 'action' | 'operation'>,
  lang: DashboardLang = 'zh',
): string {
  const action = clean(record.action);
  if (action === 'node_orphan_children_adopted') return copyText('opOrphanAdopted', lang);
  const op = clean(record.operation).toLowerCase();
  if (op === 'create' || action === 'node_delegated_create_node') return copyText('opCreate', lang);
  if (op === 'clone' || action === 'node_delegated_clone_node') return copyText('opClone', lang);
  if (op === 'start' || action === 'node_delegated_start_node') return copyText('opStart', lang);
  if (op === 'stop' || action === 'node_delegated_stop_node') return copyText('opStop', lang);
  if (op === 'restart' || action === 'node_delegated_restart_node') return copyText('opRestart', lang);
  if (op === 'delete' || action === 'node_delegated_delete_node') return copyText('opDelete', lang);
  if (action === 'node_delegated_lifecycle_denied') return copyText('opDenied', lang);
  return copyText('opUnknown', lang);
}

export function lifecycleOutcomeView(
  record: Pick<LifecycleAuditRecord, 'action' | 'outcome'>,
  lang: DashboardLang = 'zh',
): { label: string; tone: LifecycleAuditTone } {
  if (clean(record.action) === 'node_orphan_children_adopted') {
    return { label: copyText('outcomeAdopted', lang), tone: 'adopted' };
  }
  const outcome = clean(record.outcome).toLowerCase();
  if (outcome === 'denied' || clean(record.action) === 'node_delegated_lifecycle_denied') {
    return { label: copyText('outcomeBlocked', lang), tone: 'blocked' };
  }
  if (outcome === 'dispatched' || outcome === 'succeeded' || outcome === 'ok') {
    return { label: copyText('outcomeExecuted', lang), tone: 'executed' };
  }
  return { label: copyText('outcomeExecuted', lang), tone: 'neutral' };
}

/**
 * Map any Hub denial reason code to natural human text.
 * Never leaks raw snake_case error codes or forbidden internal terms to UI.
 */
export function lifecycleReasonLabel(reason: string | null | undefined, lang: DashboardLang = 'zh'): string | null {
  const raw = clean(reason);
  if (!raw) return null;
  return Object.hasOwn(LIFECYCLE_REASON_COPY, raw)
    ? LIFECYCLE_REASON_COPY[raw][lang] : copyText('reasonFallback', lang);
}

export function formatAuditTimestamp(iso: string | null | undefined): string {
  const raw = clean(iso);
  if (!raw) return '—';
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)/);
  if (m) return `${m[2]}-${m[3]} ${m[4]}`;
  return raw;
}

export function lifecycleAuditRowView(
  record: LifecycleAuditRecord,
  depts: readonly DeptChoice[] = [],
  nodes: readonly NodeChoice[] = [],
  lang: DashboardLang = 'zh',
): LifecycleAuditRowView {
  const actor = clean(record.actor_alias) || (lang === 'en' ? 'Acting node' : '操作节点');
  const target = clean(record.target_alias) || (lang === 'en' ? 'Target node' : '目标节点');
  const granter = clean(record.granted_by_username);
  const outcome = lifecycleOutcomeView(record, lang);
  const reasonText = lifecycleReasonLabel(record.reason, lang);

  const cap = clean(record.grant_capability);
  const scopeKind = clean(record.grant_scope_kind);
  const scopeId = clean(record.grant_scope_id);
  let grantSummary: string | null = null;
  if (cap || scopeKind) {
    const parts: string[] = [];
    if (cap) parts.push(capabilityHumanLabel(cap, lang));
    if (scopeKind === 'network' || scopeKind === 'department' || scopeKind === 'node') {
      parts.push(scopeHumanLabel({ scope_kind: scopeKind, scope_id: scopeId }, depts, nodes, lang));
    }
    grantSummary = parts.length > 0 ? parts.join(' · ') : null;
  }

  const isOrphanAdopted = clean(record.action) === 'node_orphan_children_adopted';
  const actorTargetLine = isOrphanAdopted
    ? (granter
      ? (lang === 'en'
        ? `${target} was deleted; agents it created were handed over to ${granter}`
        : `${target} 已被删除，它建的 agent 已交给 ${granter} 管理`)
      : (lang === 'en'
        ? `${target} was deleted; agents it created were handed over to a network admin`
        : `${target} 已被删除，它建的 agent 已交给网络管理员管理`))
    : `${actor} → ${target}`;

  return {
    key: String(record.id),
    operationLabel: lifecycleOperationLabel(record, lang),
    outcomeLabel: outcome.label,
    outcomeTone: outcome.tone,
    actorTargetLine,
    granterLine: !isOrphanAdopted && granter
      ? (lang === 'en' ? `Granted by: ${granter}` : `授权人：${granter}`)
      : null,
    grantSummary,
    reasonLine: reasonText
      ? (lang === 'en' ? `Reason: ${reasonText}` : `原因：${reasonText}`)
      : null,
    timeText: formatAuditTimestamp(record.created_at),
  };
}

export function grantWriteErrorMessage(
  status: number,
  errorCode: string | undefined,
  lang: DashboardLang = 'zh',
): string {
  if (status === 401) return copyText('errAuthExpired', lang);
  if (status === 403 || errorCode === 'permission_denied') return copyText('errForbidden', lang);
  if (errorCode === 'capability_not_supported' || errorCode === 'invalid_capability') {
    return copyText('errNotSupported', lang);
  }
  if (errorCode === 'invalid_level' || errorCode === 'edit_only_capability') {
    return copyText('errInvalidLevel', lang);
  }
  if (errorCode && errorCode.endsWith('_not_found')) return copyText('errScopeGone', lang);
  return copyText('errGeneric', lang);
}

// ── Proxy request/response validation & forwarding helpers ───────────────────

const AUTH_EXPIRED_ERRORS = new Set(['invalid_token', 'token_expired', 'unauthorized', 'auth required']);

export function validateGrantsPayload(raw: unknown):
  | { ok: true; grants: GrantDraft[] }
  | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: 'invalid_grants' };
  if (raw.length > 200) return { ok: false, error: 'too_many_grants' };
  const out: GrantDraft[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'invalid_grant_item' };
    }
    const obj = item as Record<string, unknown>;
    const capability = typeof obj.capability === 'string' ? obj.capability.trim() : '';
    const scopeKind = typeof obj.scope_kind === 'string' ? obj.scope_kind.trim() : '';
    const scopeId = typeof obj.scope_id === 'string' ? obj.scope_id.trim() : '';
    const level = typeof obj.level === 'string' ? obj.level.trim() : '';
    if (!capability || capability.length > 64 || !/^[a-z][a-z0-9_]*$/.test(capability)) {
      return { ok: false, error: 'invalid_capability' };
    }
    if (!(ALLOWED_SCOPE_KINDS as readonly string[]).includes(scopeKind)) {
      return { ok: false, error: 'invalid_scope_kind' };
    }
    if (scopeKind !== 'network' && (!scopeId || scopeId.length > 128)) {
      return { ok: false, error: 'invalid_scope_id' };
    }
    if (!(ALLOWED_LEVELS as readonly string[]).includes(level)) {
      return { ok: false, error: 'invalid_level' };
    }
    if (EDIT_ONLY_CAPABILITIES.has(capability) && level !== 'edit') {
      return { ok: false, error: 'invalid_level' };
    }
    out.push({
      capability,
      scope_kind: scopeKind as GrantScopeKind,
      scope_id: scopeKind === 'network' ? '' : scopeId,
      level: level as GrantLevel,
    });
  }
  return { ok: true, grants: out };
}

function sanitizeGrantList(raw: unknown): GrantDraft[] {
  if (!Array.isArray(raw)) return [];
  const out: GrantDraft[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const capability = typeof obj.capability === 'string' ? obj.capability : '';
    const scopeKind = obj.scope_kind;
    const level = obj.level;
    if (!capability || !(ALLOWED_SCOPE_KINDS as readonly unknown[]).includes(scopeKind) || !(ALLOWED_LEVELS as readonly unknown[]).includes(level)) {
      continue;
    }
    out.push({
      capability,
      scope_kind: scopeKind as GrantScopeKind,
      scope_id: typeof obj.scope_id === 'string' ? obj.scope_id : '',
      level: level as GrantLevel,
    });
  }
  return out;
}

function sanitizeAuditRecord(raw: unknown): LifecycleAuditRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'number' || typeof o.id === 'string' ? o.id : null;
  const action = typeof o.action === 'string' ? o.action : '';
  if (id === null || !action) return null;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    id,
    action,
    target_id: str(o.target_id),
    created_at: str(o.created_at),
    actor_node_id: str(o.actor_node_id),
    actor_alias: str(o.actor_alias),
    granted_by_user_id: str(o.granted_by_user_id),
    granted_by_username: str(o.granted_by_username),
    grant_capability: str(o.grant_capability),
    grant_scope_kind: str(o.grant_scope_kind),
    grant_scope_id: str(o.grant_scope_id),
    operation: str(o.operation),
    target_node_id: str(o.target_node_id),
    target_alias: str(o.target_alias),
    daemon_node_id: str(o.daemon_node_id),
    department_id: str(o.department_id),
    request_id: str(o.request_id),
    outcome: str(o.outcome),
    reason: str(o.reason),
  };
}

export interface ForwardProxyResult {
  status: number;
  body: Record<string, unknown>;
  clearCookie: boolean;
}

function isHubAuth401(status: number, body: Record<string, unknown>): boolean {
  if (status === 401) return true;
  const err = typeof body.error === 'string' ? body.error.toLowerCase() : '';
  return AUTH_EXPIRED_ERRORS.has(err);
}

export async function forwardNodeGrantsGet(opts: {
  hubUrl: string;
  nodeId: string;
  userToken: string;
  fetchImpl?: typeof fetch;
}): Promise<ForwardProxyResult> {
  const fetcher = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await withAbortTimeout(
      8000,
      (signal) =>
        fetcher(`${opts.hubUrl}/api/nodes/${encodeURIComponent(opts.nodeId)}/grants`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${opts.userToken}` },
          cache: 'no-store',
          signal,
        }),
    );
  } catch {
    return { status: 502, body: { ok: false, error: 'hub_unreachable' }, clearCookie: false };
  }

  let parsed: Record<string, unknown> = {};
  try {
    const raw = await res.json();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) parsed = raw as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  if (isHubAuth401(res.status, parsed)) {
    return {
      status: 401,
      body: { ok: false, error: 'unauthorized', relogin: true },
      clearCookie: true,
    };
  }
  if (!res.ok || parsed.ok === false) {
    return {
      status: res.ok ? 400 : res.status,
      body: {
        ok: false,
        error: typeof parsed.error === 'string' ? parsed.error : `http_${res.status}`,
      },
      clearCookie: false,
    };
  }
  return {
    status: 200,
    body: {
      ok: true,
      node_id: typeof parsed.node_id === 'string' ? parsed.node_id : opts.nodeId,
      grants: sanitizeGrantList(parsed.grants),
      capabilities: Array.isArray(parsed.capabilities)
        ? parsed.capabilities.filter((c): c is string => typeof c === 'string')
        : [],
    },
    clearCookie: false,
  };
}

export async function forwardNodeGrantsPut(opts: {
  hubUrl: string;
  nodeId: string;
  userToken: string;
  grants: GrantDraft[];
  fetchImpl?: typeof fetch;
}): Promise<ForwardProxyResult> {
  const fetcher = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await withAbortTimeout(
      8000,
      (signal) =>
        fetcher(`${opts.hubUrl}/api/nodes/${encodeURIComponent(opts.nodeId)}/grants`, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${opts.userToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ grants: opts.grants }),
          cache: 'no-store',
          signal,
        }),
    );
  } catch {
    return { status: 502, body: { ok: false, error: 'hub_unreachable' }, clearCookie: false };
  }

  let parsed: Record<string, unknown> = {};
  try {
    const raw = await res.json();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) parsed = raw as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  if (isHubAuth401(res.status, parsed)) {
    return {
      status: 401,
      body: { ok: false, error: 'unauthorized', relogin: true },
      clearCookie: true,
    };
  }
  if (!res.ok || parsed.ok === false) {
    return {
      status: res.ok ? 400 : res.status,
      body: {
        ok: false,
        error: typeof parsed.error === 'string' ? parsed.error : `http_${res.status}`,
      },
      clearCookie: false,
    };
  }
  return {
    status: 200,
    body: {
      ok: true,
      node_id: typeof parsed.node_id === 'string' ? parsed.node_id : opts.nodeId,
      grants: sanitizeGrantList(parsed.grants),
    },
    clearCookie: false,
  };
}

export async function forwardNodeLifecycleAuditGet(opts: {
  hubUrl: string;
  nodeId: string;
  userToken: string;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<ForwardProxyResult> {
  const fetcher = opts.fetchImpl ?? fetch;
  const boundedLimit = Math.max(1, Math.min(200, Math.floor(opts.limit ?? 50)));
  let res: Response;
  try {
    res = await withAbortTimeout(
      8000,
      (signal) =>
        fetcher(
          `${opts.hubUrl}/api/nodes/${encodeURIComponent(opts.nodeId)}/lifecycle-audit?limit=${boundedLimit}`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${opts.userToken}` },
            cache: 'no-store',
            signal,
          },
        ),
    );
  } catch {
    return { status: 502, body: { ok: false, error: 'hub_unreachable' }, clearCookie: false };
  }

  let parsed: Record<string, unknown> = {};
  try {
    const raw = await res.json();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) parsed = raw as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  if (isHubAuth401(res.status, parsed)) {
    return {
      status: 401,
      body: { ok: false, error: 'unauthorized', relogin: true },
      clearCookie: true,
    };
  }
  if (!res.ok || parsed.ok === false) {
    return {
      status: res.ok ? 400 : res.status,
      body: {
        ok: false,
        error: typeof parsed.error === 'string' ? parsed.error : `http_${res.status}`,
      },
      clearCookie: false,
    };
  }
  const audits = Array.isArray(parsed.audits)
    ? parsed.audits.map(sanitizeAuditRecord).filter((a): a is LifecycleAuditRecord => a !== null)
    : [];
  return {
    status: 200,
    body: {
      ok: true,
      node_id: typeof parsed.node_id === 'string' ? parsed.node_id : opts.nodeId,
      audits,
      count: audits.length,
    },
    clearCookie: false,
  };
}
