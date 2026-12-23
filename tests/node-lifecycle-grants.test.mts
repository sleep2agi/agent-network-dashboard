import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import {
  copyText,
  defaultLifecycleScope,
  forwardNodeGrantsGet,
  forwardNodeGrantsPut,
  forwardNodeLifecycleAuditGet,
  grantWriteErrorMessage,
  hasGrantCapability,
  LIFECYCLE_GRANT_ERROR_CODES,
  LIFECYCLE_REASON_COPY,
  lifecycleAuditRowView,
  lifecycleGrantsSupportedByServer,
  lifecycleReasonLabel,
  requiresDeleteConfirmation,
  NODE_AUDIT_PREVIEW_LIMIT,
  NODE_LIFECYCLE_COPY,
  QUICK_PRESET_CAPABILITIES,
  toggleLifecycleCapability,
  updateActiveLifecycleScope,
  validateGrantsPayload,
  type GrantDraft,
} from '../app/lib/node-lifecycle-grants.ts';

const ROOT = join(import.meta.dirname, '..');
const FORBIDDEN_UI_TERMS = [
  /\bnode_lifecycle\b/i,
  /\bnode_delete\b/i,
  /\bhost_supervisor\b/i,
  /\bnode_orphan_children_adopted\b/i,
  /托管子代理/,
  /孤儿过继/,
  /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/,
];

function assertNoForbiddenJargon(text: string, context: string) {
  for (const re of FORBIDDEN_UI_TERMS) {
    assert.equal(re.test(text), false, `${context} leaked internal jargon (${re}): "${text}"`);
  }
}

describe('#5975 Dashboard node lifecycle grants model & preservation', () => {
  const existingOtherGrants: GrantDraft[] = [
    { capability: 'schedules', scope_kind: 'network', scope_id: '', level: 'edit' },
    { capability: 'board', scope_kind: 'department', scope_id: 'dept_rd', level: 'read' },
    { capability: 'rules', scope_kind: 'node', scope_id: 'n_peer_1', level: 'edit' },
    { capability: 'permissions', scope_kind: 'department', scope_id: 'dept_rd', level: 'edit' },
  ];

  test('quick presets NEVER include node_lifecycle or node_delete', () => {
    assert.equal((QUICK_PRESET_CAPABILITIES as readonly string[]).includes('node_lifecycle'), false);
    assert.equal((QUICK_PRESET_CAPABILITIES as readonly string[]).includes('node_delete'), false);
  });

  test('toggling node_lifecycle and node_delete preserves 100% of schedules/board/rules/permissions', () => {
    const afterCreateOn = toggleLifecycleCapability(
      existingOtherGrants,
      'node_lifecycle',
      true,
      { scope_kind: 'department', scope_id: 'dept_rd' },
    );
    assert.equal(afterCreateOn.length, 5);
    assert.deepEqual(afterCreateOn.slice(0, 4), existingOtherGrants);
    assert.deepEqual(afterCreateOn[4], {
      capability: 'node_lifecycle',
      scope_kind: 'department',
      scope_id: 'dept_rd',
      level: 'edit',
    });

    const afterDeleteOn = toggleLifecycleCapability(
      afterCreateOn,
      'node_delete',
      true,
      { scope_kind: 'department', scope_id: 'dept_rd' },
    );
    assert.equal(afterDeleteOn.length, 6);
    assert.deepEqual(
      afterDeleteOn.filter((g) => g.capability !== 'node_lifecycle' && g.capability !== 'node_delete'),
      existingOtherGrants,
    );
    assert.equal(hasGrantCapability(afterDeleteOn, 'node_lifecycle'), true);
    assert.equal(hasGrantCapability(afterDeleteOn, 'node_delete'), true);

    const afterScopeUpdate = updateActiveLifecycleScope(afterDeleteOn, { scope_kind: 'network', scope_id: '' });
    assert.deepEqual(
      afterScopeUpdate.filter((g) => g.capability !== 'node_lifecycle' && g.capability !== 'node_delete'),
      existingOtherGrants,
    );
    for (const g of afterScopeUpdate.filter((x) => x.capability === 'node_lifecycle' || x.capability === 'node_delete')) {
      assert.equal(g.scope_kind, 'network');
      assert.equal(g.scope_id, '');
      assert.equal(g.level, 'edit');
    }

    const afterDeleteOff = toggleLifecycleCapability(
      afterScopeUpdate,
      'node_delete',
      false,
      { scope_kind: 'network', scope_id: '' },
    );
    assert.equal(afterDeleteOff.length, 5);
    assert.equal(hasGrantCapability(afterDeleteOff, 'node_lifecycle'), true);
    assert.equal(hasGrantCapability(afterDeleteOff, 'node_delete'), false);
    assert.deepEqual(
      afterDeleteOff.filter((g) => g.capability !== 'node_lifecycle'),
      existingOtherGrants,
    );
  });

  test('defaultLifecycleScope prefers existing lifecycle grant, then node department, then whole network', () => {
    const depts = [{ id: 'dept_sec', name: '安全组' }];
    assert.deepEqual(defaultLifecycleScope('dept_sec', depts, []), { scope_kind: 'department', scope_id: 'dept_sec' });
    assert.deepEqual(defaultLifecycleScope('dept_missing', depts, []), { scope_kind: 'network', scope_id: '' });
    assert.deepEqual(
      defaultLifecycleScope('dept_sec', depts, [
        { capability: 'node_lifecycle', scope_kind: 'node', scope_id: 'n_target', level: 'edit' },
      ]),
      { scope_kind: 'node', scope_id: 'n_target' },
    );
  });

  test('legacy Hub capability gate hides cleanly on 404, 401/403, loading, or missing capabilities', () => {
    assert.equal(lifecycleGrantsSupportedByServer({ grantsStatus: null, serverCaps: ['node_lifecycle', 'node_delete'] }), false);
    assert.equal(lifecycleGrantsSupportedByServer({ grantsStatus: 404, serverCaps: [] }), false);
    assert.equal(lifecycleGrantsSupportedByServer({ grantsStatus: 401, serverCaps: ['node_lifecycle', 'node_delete'] }), false);
    assert.equal(lifecycleGrantsSupportedByServer({ grantsStatus: 403, serverCaps: ['node_lifecycle', 'node_delete'] }), false);
    assert.equal(lifecycleGrantsSupportedByServer({ grantsStatus: 200, serverCaps: ['schedules', 'board', 'rules', 'permissions'] }), false);
    assert.equal(lifecycleGrantsSupportedByServer({ grantsStatus: 200, serverCaps: ['schedules', 'node_lifecycle'] }), false);
    assert.equal(lifecycleGrantsSupportedByServer({ grantsStatus: 200, serverCaps: ['schedules', 'node_lifecycle', 'node_delete'] }), true);
  });

  test('validateGrantsPayload enforces edit-only level for node_lifecycle and node_delete', () => {
    assert.deepEqual(
      validateGrantsPayload([{ capability: 'node_lifecycle', scope_kind: 'network', scope_id: '', level: 'read' }]),
      { ok: false, error: 'invalid_level' },
    );
    assert.deepEqual(
      validateGrantsPayload([{ capability: 'node_delete', scope_kind: 'network', scope_id: '', level: 'read' }]),
      { ok: false, error: 'invalid_level' },
    );
    assert.deepEqual(
      validateGrantsPayload([{ capability: 'node_lifecycle', scope_kind: 'department', scope_id: '', level: 'edit' }]),
      { ok: false, error: 'invalid_scope_id' },
    );
    assert.deepEqual(
      validateGrantsPayload([
        { capability: 'schedules', scope_kind: 'network', scope_id: 'ignored', level: 'read' },
        { capability: 'node_lifecycle', scope_kind: 'department', scope_id: 'dept_1', level: 'edit' },
      ]),
      {
        ok: true,
        grants: [
          { capability: 'schedules', scope_kind: 'network', scope_id: '', level: 'read' },
          { capability: 'node_lifecycle', scope_kind: 'department', scope_id: 'dept_1', level: 'edit' },
        ],
      },
    );
  });
});

describe('#5975 bilingual copy, 12 denial reason codes, orphan handoff & zero-jargon guard', () => {
  test('all 12 Hub LifecycleGrantErrorCode entries map to natural ZH and EN copy without internal jargon', () => {
    assert.equal(LIFECYCLE_GRANT_ERROR_CODES.length, 12);
    for (const code of LIFECYCLE_GRANT_ERROR_CODES) {
      const zh = lifecycleReasonLabel(code, 'zh');
      const en = lifecycleReasonLabel(code, 'en');
      assert.ok(zh);
      assert.ok(en);
      assertNoForbiddenJargon(zh, `reason zh (${code})`);
      assertNoForbiddenJargon(en, `reason en (${code})`);
    }
    assert.equal(lifecycleReasonLabel('node_create_rate_limited', 'zh'), '1 小时内新建超过 10 个，已暂停');
  });

  test('all NODE_LIFECYCLE_COPY and LIFECYCLE_REASON_COPY strings contain zero internal jargon', () => {
    for (const [key, pair] of Object.entries(NODE_LIFECYCLE_COPY)) {
      assertNoForbiddenJargon(pair.zh, `NODE_LIFECYCLE_COPY.${key}.zh`);
      assertNoForbiddenJargon(pair.en, `NODE_LIFECYCLE_COPY.${key}.en`);
    }
    for (const [key, pair] of Object.entries(LIFECYCLE_REASON_COPY)) {
      assertNoForbiddenJargon(pair.zh, `LIFECYCLE_REASON_COPY.${key}.zh`);
      assertNoForbiddenJargon(pair.en, `LIFECYCLE_REASON_COPY.${key}.en`);
    }
    const unknownZh = lifecycleReasonLabel('some_future_internal_error_code', 'zh');
    const unknownEn = lifecycleReasonLabel('some_future_internal_error_code', 'en');
    assert.ok(unknownZh);
    assert.ok(unknownEn);
    assertNoForbiddenJargon(unknownZh, 'unknown snake_case zh');
    assertNoForbiddenJargon(unknownEn, 'unknown snake_case en');
  });

  test('orphan adoption audit records render exact handoff copy with adopter and admin fallback', () => {
    const withAdopterZh = lifecycleAuditRowView({
      id: 1,
      action: 'node_orphan_children_adopted',
      target_alias: '鸽子A',
      granted_by_username: 'alice',
      created_at: '2026-12-23 19:00:00',
    }, [], [], 'zh');
    assert.equal(withAdopterZh.actorTargetLine, '鸽子A 已被删除，它建的 agent 已交给 alice 管理');
    assert.equal(withAdopterZh.granterLine, null);
    assertNoForbiddenJargon(withAdopterZh.actorTargetLine, 'orphan zh with adopter');
    assertNoForbiddenJargon(withAdopterZh.operationLabel, 'orphan op zh');

    const fallbackZh = lifecycleAuditRowView({
      id: 2,
      action: 'node_orphan_children_adopted',
      target_alias: '鸽子B',
      granted_by_username: null,
      granted_by_user_id: null,
      created_at: '2026-12-23 19:01:00',
    }, [], [], 'zh');
    assert.equal(fallbackZh.actorTargetLine, '鸽子B 已被删除，它建的 agent 已交给网络管理员管理');
    assertNoForbiddenJargon(fallbackZh.actorTargetLine, 'orphan zh fallback');

    const fallbackEn = lifecycleAuditRowView({
      id: 3,
      action: 'node_orphan_children_adopted',
      target_alias: 'pigeon-b',
      granted_by_username: null,
      created_at: '2026-12-23 19:02:00',
    }, [], [], 'en');
    assert.equal(fallbackEn.actorTargetLine, 'pigeon-b was deleted; agents it created were handed over to a network admin');
    assertNoForbiddenJargon(fallbackEn.actorTargetLine, 'orphan en fallback');
  });

  test('approved card titles and empty/confirmation copy match ANet负责人 r4/r5/r6 verbatim', () => {
    assert.equal(copyText('cardTitle', 'zh'), '让它管理自己建的 agent');
    assert.equal(copyText('cardTitle', 'en'), 'Let it manage agents it creates');
    assert.equal(copyText('createTitle', 'zh'), '允许新建和启停 agent');
    assert.equal(copyText('deleteTitle', 'zh'), '允许删除它建的 agent');
    assert.equal(copyText('auditTitle', 'zh'), '它做过的操作');
    assert.equal(copyText('auditEmpty', 'zh'), '还没有操作');
    assert.ok(copyText('deleteConfirmBody', 'zh').includes('30 天备份'));
    assert.ok(copyText('deleteConfirmBody', 'en').includes('30-day backup'));
    assert.equal(NODE_AUDIT_PREVIEW_LIMIT, 3);
  });
});

describe('#5975 proxy forwarding boundaries (401 cookie clear / 403 / 404 / 200)', () => {
  test('forwardNodeGrantsGet handles 401 relogin, 404 legacy Hub, and 200 whitelisting', async () => {
    const r401 = await forwardNodeGrantsGet({
      hubUrl: 'http://hub.test',
      nodeId: 'n_1',
      userToken: 'utok_test',
      fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: 'invalid_token' }), { status: 401 })) as unknown as typeof fetch,
    });
    assert.equal(r401.status, 401);
    assert.equal(r401.clearCookie, true);
    assert.equal(r401.body.relogin, true);

    const r404 = await forwardNodeGrantsGet({
      hubUrl: 'http://hub.test',
      nodeId: 'n_1',
      userToken: 'utok_test',
      fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: 'node_not_found' }), { status: 404 })) as unknown as typeof fetch,
    });
    assert.equal(r404.status, 404);
    assert.equal(r404.clearCookie, false);

    const r200 = await forwardNodeGrantsGet({
      hubUrl: 'http://hub.test',
      nodeId: 'n_1',
      userToken: 'utok_test',
      fetchImpl: (async () => new Response(JSON.stringify({
        ok: true,
        node_id: 'n_1',
        grants: [{ capability: 'schedules', scope_kind: 'network', scope_id: '', level: 'edit', internal_secret: 'drop-me' }],
        capabilities: ['schedules', 'node_lifecycle', 'node_delete'],
        extra_debug: 'should-not-leak',
      }), { status: 200 })) as unknown as typeof fetch,
    });
    assert.equal(r200.status, 200);
    assert.equal(r200.clearCookie, false);
    assert.equal(r200.body.extra_debug, undefined);
    assert.deepEqual(r200.body.grants, [{ capability: 'schedules', scope_kind: 'network', scope_id: '', level: 'edit' }]);
    assert.deepEqual(r200.body.capabilities, ['schedules', 'node_lifecycle', 'node_delete']);
  });

  test('forwardNodeGrantsPut preserves 403 permission_denied and 401 clearCookie', async () => {
    const r403 = await forwardNodeGrantsPut({
      hubUrl: 'http://hub.test',
      nodeId: 'n_1',
      userToken: 'utok_test',
      grants: [{ capability: 'node_lifecycle', scope_kind: 'network', scope_id: '', level: 'edit' }],
      fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: 'permission_denied' }), { status: 403 })) as unknown as typeof fetch,
    });
    assert.equal(r403.status, 403);
    assert.equal(r403.clearCookie, false);
    assert.equal(r403.body.error, 'permission_denied');
    assert.ok(grantWriteErrorMessage(403, 'permission_denied', 'zh').includes('没有权限'));

    const r401 = await forwardNodeGrantsPut({
      hubUrl: 'http://hub.test',
      nodeId: 'n_1',
      userToken: 'utok_test',
      grants: [],
      fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: 'token_expired' }), { status: 401 })) as unknown as typeof fetch,
    });
    assert.equal(r401.status, 401);
    assert.equal(r401.clearCookie, true);
    assert.equal(r401.body.relogin, true);
  });

  test('forwardNodeLifecycleAuditGet bounds limit and preserves 401/403/200', async () => {
    let seenUrl = '';
    const r200 = await forwardNodeLifecycleAuditGet({
      hubUrl: 'http://hub.test',
      nodeId: 'n_1',
      userToken: 'utok_test',
      limit: 999,
      fetchImpl: (async (url: string) => {
        seenUrl = String(url);
        return new Response(JSON.stringify({
          ok: true,
          node_id: 'n_1',
          audits: [{ id: 10, action: 'node_delegated_create_node', operation: 'create', outcome: 'dispatched', actor_alias: 'a', target_alias: 'b' }],
        }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    assert.ok(seenUrl.includes('limit=200'));
    assert.equal(r200.status, 200);
    assert.equal(r200.body.count, 1);

    const r403 = await forwardNodeLifecycleAuditGet({
      hubUrl: 'http://hub.test',
      nodeId: 'n_1',
      userToken: 'utok_test',
      fetchImpl: (async () => new Response(JSON.stringify({ ok: false, error: 'permission_denied' }), { status: 403 })) as unknown as typeof fetch,
    });
    assert.equal(r403.status, 403);
    assert.equal(r403.clearCookie, false);
  });
});

describe('#5975 UI & route source guards (confirm-before-delete, auth boundary, mount point)', () => {
  test('NodeLifecycleGrantsCard enforces confirmation step before enabling delete and defaults audit collapsed', () => {
    const src = readFileSync(join(ROOT, 'app/components/NodeLifecycleGrantsCard.tsx'), 'utf8');
    assert.ok(src.includes('requiresDeleteConfirmation(grants, next)'));
    assert.ok(src.includes('data-testid="node-delete-confirm-dialog"'));
    assert.ok(src.includes('data-testid="node-delete-confirm-cancel"'));
    assert.ok(src.includes('data-testid="node-delete-confirm-ok"'));
    assert.ok(src.includes('const [auditOpen, setAuditOpen] = useState(false);'));
    const panelSrc = readFileSync(join(ROOT, 'app/components/NodeSettingsPanel.tsx'), 'utf8');
    assert.ok(panelSrc.includes('NodeLifecycleGrantsCard'));
  });

  test('delete access checks the actual old scope even when the create grant comes first', () => {
    const network = { scope_kind: 'network', scope_id: '' } as const;
    const dept = { scope_kind: 'department', scope_id: 'A' } as const;
    const create = toggleLifecycleCapability([], 'node_lifecycle', true, network);
    const both = toggleLifecycleCapability(create, 'node_delete', true, dept);
    assert.equal(requiresDeleteConfirmation(create, both), true);
    assert.equal(requiresDeleteConfirmation(both, create), false);
    assert.equal(requiresDeleteConfirmation(both, updateActiveLifecycleScope(both, dept)), false);
    for (const target of [network, { ...dept, scope_id: 'B' }, { scope_kind: 'node', scope_id: 'A' }] as const) {
      assert.equal(requiresDeleteConfirmation(both, updateActiveLifecycleScope(both, target)), true);
    }
    const node = updateActiveLifecycleScope(both, { scope_kind: 'node', scope_id: 'A' });
    assert.equal(requiresDeleteConfirmation(node, updateActiveLifecycleScope(node, { scope_kind: 'node', scope_id: 'B' })), true);
  });

  test('missing labels and mixed reasons never echo identifiers or diagnostics', () => {
    const row = lifecycleAuditRowView({ id: 7, action: 'node_delegated_lifecycle_denied',
      actor_node_id: 'rawA', target_id: 'rawB', granted_by_user_id: 'rawC', grant_scope_kind: 'department',
      grant_scope_id: 'rawD', reason: '拒绝：node_create_rate_limited: rawE', created_at: '2026-12-23 18:00:00' });
    assert.equal(row.grantSummary, '原部门');
    assert.equal(row.reasonLine, '原因：未能完成此操作');
    assert.doesNotMatch(JSON.stringify(row), /raw|rate_limited/);
  });

  test('both proxy routes enforce requireDashboardAuth, getV3UserToken, and clear cookie on 401', () => {
    for (const rel of [
      'app/api/hub/nodes/[ref]/grants/route.ts',
      'app/api/hub/nodes/[ref]/lifecycle-audit/route.ts',
    ]) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      assert.ok(src.includes('requireDashboardAuth()'));
      assert.ok(src.includes('getV3UserToken()'));
      assert.ok(src.includes('DASHBOARD_SESSION_CLEAR_COOKIE_OPTIONS'));
    }
  });
});
