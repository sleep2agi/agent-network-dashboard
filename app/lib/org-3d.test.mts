import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AGENT_RADIUS, DEFAULT_ORG_VIEW, buildOrgLabelRequests, buildOrgScene, enclosingCircle, fitOrgView, focusView, hitOrg,
  layoutOrgLabels, makeProjector, orgStatus, orgSubtreeCounts, packCircles, projectOrgScene, projectedBounds, rectsOverlap,
  relatedIds, resolveOrgHudObstacles, searchOrg, type LabelRequest, type OrgRect, type OrgScene, type OrgView, type ScreenSize,
} from './org-3d.ts';
import { buildPlazaDirectory } from './legion-directory.ts';
import type { PeopleResponse, DepartmentsResponse } from './legion-data.ts';

test('parent with no direct agents includes all descendants, excluding sibling roots', () => {
  const counts = orgSubtreeCounts([
    { id: 'root', parentId: null, agents: 0 }, { id: 'a', parentId: 'root', agents: 6 },
    { id: 'b', parentId: 'root', agents: 10 }, { id: 'bb', parentId: 'b', agents: 4 },
    { id: 'c', parentId: 'root', agents: 16 }, { id: 'outside', parentId: null, agents: 7 },
  ]);
  assert.deepEqual(['root','a','b','c','outside'].map(id => counts.get(id)), [36,6,14,16,7]);
});

/** 与生产同量级：14 个部门（两级树）、9 个人、280 个有主 + 60 个无主 Agent。 */
function fixture() {
  const names = ['ANet', '通信', 'TMWork', 'TM知识库', 'TM门户', 'TM基建', 'OODA', 'TMAI', '设计', '测试', '运维', '数据', '客户端', '研究'];
  const departments = names.map((name, i) => ({ id: `d${i}`, name, parent_id: i === 0 ? null : i < 6 ? 'd0' : i < 10 ? 'd1' : i < 12 ? 'd2' : null, sort: i }));
  const counts = [96, 52, 40, 30, 22, 16, 12, 8, 4];
  const home = [0, 1, 1, 2, 2, 3, 6, 7, 1];
  const statuses = ['working', 'idle', 'blocked', 'error', 'offline'];
  let n = 0;
  const status = new Map<string, string>();
  const agent = (prefix: string, dept: string | null) => {
    const id = `n${n++}`;
    if (n % 5) status.set(id, statuses[n % statuses.length]);
    return { node_id: id, alias: `${prefix}-${n}`, department_id: dept };
  };
  const people = counts.map((c, i) => ({
    user_id: `u${i}`, username: `user${i}`, display_name: `成员${i}`, role: 'member',
    department: { id: `d${home[i]}`, name: names[home[i]] },
    agents: Array.from({ length: c }, (_, k) => agent(`成员${i}`, k % 9 === 4 ? `d${(i * 3 + k) % 14}` : `d${home[i]}`)),
  }));
  const data: PeopleResponse = {
    ok: true, total: people.length, people, has_more: false, agent_department_supported: true,
    agents_without_owner: Array.from({ length: 60 }, () => agent('野生', null)),
  };
  const hierarchy: DepartmentsResponse = { departments, members: people.map((p, i) => ({ user_id: p.user_id, department_id: `d${home[i]}` })) };
  return { platforms: buildPlazaDirectory(data, hierarchy).platforms, status };
}

function scene(): OrgScene {
  const f = fixture();
  return buildOrgScene(f.platforms, id => f.status.get(id));
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test('status mapping keeps "no session" distinct from idle', () => {
  assert.equal(orgStatus(undefined), 'offline');
  assert.equal(orgStatus('offline'), 'offline');
  assert.equal(orgStatus('working'), 'working');
  assert.equal(orgStatus('blocked'), 'blocked');
  assert.equal(orgStatus('error'), 'error');
  assert.equal(orgStatus('idle'), 'idle');
  assert.equal(orgStatus('waiting'), 'idle');
});

test('production-sized org: every person, department and agent is placed exactly once', () => {
  const s = scene();
  assert.equal(s.totals.people, 9);
  assert.equal(s.totals.agents, 340);
  // 14 real departments + the synthetic 未归属 bucket for the 60 unowned agents.
  assert.equal(s.depts.length, 15);
  assert.equal(new Set(s.agents.map(a => a.id)).size, 340);
  assert.equal(Object.values(s.totals.counts).reduce((x, y) => x + y, 0), 340);
  const vincent = s.people.find(p => p.name === '成员0')!;
  assert.equal(vincent.agents, 96, 'person counts include agents placed in other departments');
});

test('department discs never overlap and child departments sit next to their parent', () => {
  const s = scene();
  for (const a of s.depts) for (const b of s.depts) {
    if (a === b) continue;
    assert(dist(a.center, b.center) >= a.radius + b.radius + 1, `${a.name} overlaps ${b.name}`);
  }
  const avgGap = (pred: (a: typeof s.depts[number], b: typeof s.depts[number]) => boolean) => {
    const gaps: number[] = [];
    for (const a of s.depts) for (const b of s.depts) if (a !== b && pred(a, b)) gaps.push(dist(a.center, b.center) - a.radius - b.radius);
    return gaps.reduce((x, y) => x + y, 0) / gaps.length;
  };
  assert(avgGap((a, b) => b.parentId === a.id) < avgGap((a, b) => b.parentId !== a.id && a.parentId !== b.id), 'children cluster around parents');
});

test('owner groups stay inside their department and agents never overlap', () => {
  const s = scene();
  for (const d of s.depts) {
    const groups = s.groups.filter(g => g.deptId === d.id);
    for (const g of groups) {
      assert(dist(g.center, d.center) + g.radius <= d.radius + 1e-6, `${g.label} escapes ${d.name}`);
      for (const h of groups) if (g !== h) assert(dist(g.center, h.center) >= g.radius + h.radius, `${g.label} overlaps ${h.label}`);
    }
  }
  const byGroup = new Map<string, typeof s.agents>();
  for (const a of s.agents) byGroup.set(a.groupId, [...(byGroup.get(a.groupId) ?? []), a]);
  for (const [id, agents] of byGroup) {
    const g = s.groups.find(x => x.id === id)!;
    for (const a of agents) assert(dist(a.pos, g.center) <= g.radius, `${a.name} escapes its owner group`);
    for (let i = 0; i < agents.length; i++) for (let j = i + 1; j < agents.length; j++) {
      assert(dist(agents[i].pos, agents[j].pos) >= AGENT_RADIUS * 2, `${agents[i].name} overlaps ${agents[j].name}`);
    }
  }
  for (const p of s.people) {
    const g = s.groups.find(x => x.ownerId === p.id && x.deptId === p.deptId)!;
    assert(dist(p.pos, g.center) < 1e-9 && p.pos.y > p.base.y, 'person floats directly above its own group');
  }
});

test('layout is deterministic', () => {
  assert.deepEqual(scene(), scene());
});

test('empty input and departments without anyone still render', () => {
  const empty = buildOrgScene([]);
  assert.equal(empty.depts.length, 0);
  assert.equal(empty.agents.length, 0);
  const lone = buildOrgScene([{ id: 'dept:x', name: '空部门', parentId: null, people: [], agents: [] }]);
  assert.equal(lone.depts.length, 1);
  assert(lone.depts[0].radius > 0);
});

test('packCircles keeps the requested gap', () => {
  const placed = packCircles([5, 3, 3, 2, 1, 1, 1, 4].map(r => ({ r })), 0.5);
  for (const a of placed) for (const b of placed) if (a !== b) assert(Math.hypot(a.x - b.x, a.z - b.z) >= a.r + b.r + 0.5 - 1e-9);
});

const SAFE = { top: 36, right: 24, bottom: 64, left: 24 };

test('fitOrgView frames the whole org inside the safe area on desktop and phone', () => {
  const s = scene();
  for (const size of [{ width: 1100, height: 760 }, { width: 390, height: 600 }]) {
    const view = fitOrgView(s, DEFAULT_ORG_VIEW, size, SAFE);
    const b = projectedBounds(s, makeProjector(s, view, size, SAFE))!;
    assert(b.x0 >= SAFE.left - 2 && b.x1 <= size.width - SAFE.right + 2, `x out of frame at ${size.width}`);
    assert(b.y0 >= SAFE.top - 2 && b.y1 <= size.height - SAFE.bottom + 2, `y out of frame at ${size.width}`);
    const fillW = (b.x1 - b.x0) / (size.width - SAFE.left - SAFE.right);
    const fillH = (b.y1 - b.y0) / (size.height - SAFE.top - SAFE.bottom);
    assert(Math.max(fillW, fillH) > 0.85, `org should fill the frame at ${size.width} (got ${fillW.toFixed(2)}×${fillH.toFixed(2)})`);
  }
});

function labelRequests(s: OrgScene, size: { width: number; height: number }) {
  const view = fitOrgView(s, DEFAULT_ORG_VIEW, size, SAFE);
  const proj = makeProjector(s, view, size, SAFE);
  const projected = projectOrgScene(s, proj);
  const reqs: LabelRequest[] = [];
  for (const d of projected.depts) {
    if (d.body.kind !== 'dept') continue;
    reqs.push({ id: d.body.id, body: d.body, x: d.x, y: d.y - d.r * Math.sin(view.pitch), r: 2, w: d.body.name.length * 12 + 16, h: 34, priority: 1000 + d.body.agents, required: true });
  }
  for (const n of projected.nodes) {
    if (n.body.kind !== 'person') continue;
    reqs.push({ id: n.body.id, body: n.body, x: n.x, y: n.y, r: n.r, w: n.body.name.length * 12 + 40, h: 20, priority: 900, required: true });
  }
  return { reqs, projected, view };
}

test('every department and person label is readable: placed, in bounds, no overlaps', () => {
  const s = scene();
  const size = { width: 1100, height: 760 };
  const { reqs } = labelRequests(s, size);
  const labels = layoutOrgLabels(reqs, size);
  assert.equal(labels.length, 15 + 9);
  assert.equal(labels.filter(l => l.forced).length, 0, 'no label had to be stacked');
  for (const a of labels) {
    assert(a.x >= 0 && a.y >= 0 && a.x + a.w <= size.width && a.y + a.h <= size.height);
    for (const b of labels) if (a !== b) assert(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${a.id} overlaps ${b.id}`);
  }
});

test('optional labels are dropped rather than stacked', () => {
  const s = scene();
  const agent = s.agents[0];
  const reqs: LabelRequest[] = Array.from({ length: 50 }, (_, i) => ({ id: `a${i}`, body: agent, x: 100, y: 100, r: 3, w: 80, h: 16, priority: 1, required: false }));
  const labels = layoutOrgLabels(reqs, { width: 400, height: 300 });
  assert(labels.length < 50 && labels.length > 0);
  assert(labels.every(l => !l.forced));
});

test('hit testing resolves people, agents and department discs, and misses empty space', () => {
  const s = scene();
  const size = { width: 1100, height: 760 };
  const { projected, view } = labelRequests(s, size);
  const person = projected.nodes.find(n => n.body.kind === 'person')!;
  assert.equal(hitOrg(projected, person.x, person.y, view.pitch)?.id, person.body.id);
  const front = projected.nodes[projected.nodes.length - 1];
  assert.equal(hitOrg(projected, front.x, front.y, view.pitch)?.id, front.body.id, 'front-most node wins');
  const emptyDept = projected.depts.find(d => d.body.kind === 'dept' && d.body.agents === 0 && d.body.people === 0);
  if (emptyDept) assert.equal(hitOrg(projected, emptyDept.x, emptyDept.y, view.pitch)?.id, emptyDept.body.id);
  assert.equal(hitOrg(projected, 2, 2, view.pitch), null);
});

test('search ranks departments, then people, then agents', () => {
  const s = scene();
  const r = searchOrg(s, 'TM');
  assert.equal(r[0].kind, 'dept');
  assert.deepEqual(searchOrg(s, '   '), []);
  assert.equal(searchOrg(s, '成员3')[0].kind, 'person');
  assert.equal(searchOrg(s, 'n12')[0]?.kind, 'agent', 'node id is searchable');
});

test('selecting a person highlights all their agents across departments', () => {
  const s = scene();
  const p = s.people.find(x => x.name === '成员0')!;
  const ids = relatedIds(s, p)!;
  const owned = s.agents.filter(a => a.ownerId === p.id);
  assert.equal(owned.length, 96);
  assert(owned.every(a => ids.has(a.id)));
  assert(new Set(owned.map(a => a.deptId)).size > 1, 'fixture has cross-department agents');
  assert.equal(relatedIds(s, null), null);
});

test('focusing a department zooms in further than the overview', () => {
  const s = scene();
  const small = s.depts.find(d => d.name === 'OODA')!;
  const v = focusView(s, small, DEFAULT_ORG_VIEW);
  assert(v.zoom > DEFAULT_ORG_VIEW.zoom);
  assert.deepEqual(v.target, { x: small.center.x, z: small.center.z });
});

test('enclosingCircle is tight and contains every circle', () => {
  const placed = packCircles([3.7, 3.3, 1.1, 1.1].map(r => ({ r })), 0.55);
  const c = enclosingCircle(placed);
  for (const p of placed) assert(Math.hypot(p.x - c.x, p.z - c.z) + p.r <= c.r + 1e-9);
  const naive = placed.reduce((m, p) => Math.max(m, Math.hypot(p.x, p.z) + p.r), 0);
  assert(c.r <= naive + 1e-9, 'never looser than measuring from the first circle');
  // Any enclosing circle is at least half the widest pair span: within 2% of that bound = near-optimal.
  let lower = 0;
  for (const a of placed) for (const b of placed) lower = Math.max(lower, (Math.hypot(a.x - b.x, a.z - b.z) + a.r + b.r) / 2);
  assert(c.r <= lower * 1.02, `radius ${c.r} vs lower bound ${lower}`);
});

function estimateTextWidth(text: string, px: number): number {
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) > 255 ? px : px * 0.58;
  return w;
}

function buildLargeScaleOrg(totalAgents: number): OrgScene {
  const departments = Array.from({ length: 16 }, (_, i) => ({
    id: `d${i}`,
    name: `核心业务部门${i}组`,
    parent_id: i < 3 ? null : `d${i % 3}`,
    sort: i,
  }));
  const orphanCount = Math.round(totalAgents * 0.35);
  const ownedCount = totalAgents - orphanCount;
  const statuses = ['working', 'idle', 'blocked', 'error', 'offline'];
  const statusMap = new Map<string, string>();
  let seq = 0;

  const people = Array.from({ length: 24 }, (_, i) => {
    const count = Math.floor(ownedCount / 24) + (i < ownedCount % 24 ? 1 : 0);
    const deptIdx = 3 + (i % 13);
    return {
      user_id: `u${i}`,
      username: `user_${i}`,
      display_name: `团队负责人${i}`,
      role: 'member',
      department: { id: `d${deptIdx}`, name: departments[deptIdx].name },
      agents: Array.from({ length: count }, (_, j) => {
        const nodeId = `node_${seq++}`;
        statusMap.set(nodeId, statuses[seq % statuses.length]);
        return { node_id: nodeId, alias: `专员节点_${i}_${j}`, department_id: `d${deptIdx}` };
      }),
    };
  });

  const orphans = Array.from({ length: orphanCount }, (_, i) => {
    const nodeId = `orphan_${seq++}`;
    statusMap.set(nodeId, statuses[seq % statuses.length]);
    return { node_id: nodeId, alias: `游离Agent_${i}`, department_id: null };
  });

  const data: PeopleResponse = {
    ok: true,
    total: people.length,
    people,
    has_more: false,
    agent_department_supported: true,
    agents_without_owner: orphans,
  };
  const hierarchy: DepartmentsResponse = {
    departments,
    members: people.map(p => ({ user_id: p.user_id, department_id: p.department.id })),
  };
  return buildOrgScene(buildPlazaDirectory(data, hierarchy).platforms, id => statusMap.get(id));
}

function assertDesktopZeroOverlapAndHudSafe(
  s: OrgScene,
  size: ScreenSize,
  view: OrgView,
  hudObstacles: readonly OrgRect[],
  expectAllRequiredInOverview: boolean,
  tag: string,
) {
  const proj = makeProjector(s, view, size, SAFE);
  const projected = projectOrgScene(s, proj);
  const reqs = buildOrgLabelRequests(projected, {
    size,
    pitch: view.pitch,
    pixelsPerUnit: proj.pixelsPerUnit,
    measureDeptWidth: (name, sub) => Math.max(estimateTextWidth(name, 12), estimateTextWidth(sub, 11)),
    measurePersonWidth: text => estimateTextWidth(text, 12),
    measureAgentWidth: name => estimateTextWidth(name, 11),
  });
  const labels = layoutOrgLabels(reqs, size, 4, hudObstacles);

  if (expectAllRequiredInOverview) {
    assert.equal(
      labels.length,
      s.depts.length + s.people.length,
      `${tag}: overview must place every department (${s.depts.length}) and person (${s.people.length}) label`,
    );
  }
  assert.equal(labels.filter(l => l.forced).length, 0, `${tag}: expected 0 forced stacked labels`);

  for (let i = 0; i < labels.length; i++) {
    const a = labels[i];
    assert(
      a.x >= 4 && a.y >= 4 && a.x + a.w <= size.width - 4 && a.y + a.h <= size.height - 4,
      `${tag}: label ${a.id} escaped viewport bounds`,
    );
    for (const hud of hudObstacles) {
      assert.equal(
        rectsOverlap(a, hud, 0),
        false,
        `${tag}: label ${a.id} (${a.x},${a.y},${a.w}×${a.h}) collided with HUD (${hud.x},${hud.y},${hud.w}×${hud.h})`,
      );
    }
    for (let j = i + 1; j < labels.length; j++) {
      const b = labels[j];
      assert.equal(
        rectsOverlap(a, b, 0),
        false,
        `${tag}: label ${a.id} overlapped label ${b.id}`,
      );
    }
  }
}

test('resolveOrgHudObstacles covers top toolbar and bottom legend on desktop (>=640px) and mobile', () => {
  for (const size of [
    { width: 640, height: 640 },
    { width: 740, height: 620 },
    { width: 1280, height: 878 },
    { width: 1440, height: 900 },
  ]) {
    const fallback = resolveOrgHudObstacles(size);
    assert.equal(fallback.length, 2, `expected top + bottom HUD zones at ${size.width}×${size.height}`);
    const [topHud, bottomHud] = fallback;
    assert(topHud.y <= 16 && topHud.x + topHud.w <= size.width && topHud.w >= 160 && topHud.h >= 44);
    assert(bottomHud.x === 0 && bottomHud.w === size.width && bottomHud.y + bottomHud.h === size.height && bottomHud.h >= 58);

    const measuredToolbar = { x: size.width - 12 - 172, y: 12, w: 172, h: 46 };
    const measuredLegendH = size.width < 800 ? 92 : 44;
    const measuredLegend = { x: 12, y: size.height - 12 - measuredLegendH, w: size.width - 24, h: measuredLegendH };
    const exact = resolveOrgHudObstacles(size, { toolbar: measuredToolbar, legend: measuredLegend });
    assert.deepEqual(exact[0], measuredToolbar);
    assert.deepEqual(exact[1], {
      x: 0,
      y: measuredLegend.y,
      w: size.width,
      h: size.height - measuredLegend.y,
    });
  }
});

test('desktop (>=640px) at N=240/340/500 keeps 0 pairwise label overlaps and 0 top/bottom HUD collisions across overview, spin and focus', () => {
  const fleets: Array<{ n: number; org: OrgScene }> = [
    { n: 240, org: buildLargeScaleOrg(240) },
    { n: 340, org: buildLargeScaleOrg(340) },
    { n: 340, org: scene() },
    { n: 500, org: buildLargeScaleOrg(500) },
  ];
  const desktopViewports: ScreenSize[] = [
    { width: 640, height: 640 },
    { width: 740, height: 620 },
    { width: 1280, height: 878 },
    { width: 1440, height: 900 },
  ];

  for (const { n, org } of fleets) {
    assert.equal(org.totals.agents, n);
    for (const size of desktopViewports) {
      const measuredLegendH = size.width < 800 ? 92 : 46;
      const hudObstacles = resolveOrgHudObstacles(size, {
        toolbar: { x: size.width - 12 - 176, y: 12, w: 176, h: 46 },
        legend: { x: 12, y: size.height - 12 - measuredLegendH, w: size.width - 24, h: measuredLegendH },
      });

      const overview = fitOrgView(org, DEFAULT_ORG_VIEW, size, SAFE);
      assertDesktopZeroOverlapAndHudSafe(
        org,
        size,
        overview,
        hudObstacles,
        true,
        `N=${n} ${size.width}×${size.height} overview`,
      );

      for (const yaw of [0, 1.05, 2.1, 3.15, 4.2, 5.25]) {
        assertDesktopZeroOverlapAndHudSafe(
          org,
          size,
          { ...overview, yaw },
          hudObstacles,
          false,
          `N=${n} ${size.width}×${size.height} spin(yaw=${yaw})`,
        );
      }

      assertDesktopZeroOverlapAndHudSafe(
        org,
        size,
        focusView(org, org.depts[0], overview),
        hudObstacles,
        false,
        `N=${n} ${size.width}×${size.height} focusDept`,
      );
      assertDesktopZeroOverlapAndHudSafe(
        org,
        size,
        focusView(org, org.people[0], overview),
        hudObstacles,
        false,
        `N=${n} ${size.width}×${size.height} focusPerson`,
      );
    }
  }
});

test('desktop HUD corner anchors directly under top-right toolbar or bottom legend cleanly relocate without collision', () => {
  const s = scene();
  for (const size of [{ width: 1280, height: 878 }, { width: 1440, height: 900 }]) {
    const hudObstacles = resolveOrgHudObstacles(size);
    const reqs: LabelRequest[] = [
      { id: 'top-right-1', body: s.depts[0], x: size.width - 54, y: 28, r: 4, w: 164, h: 34, priority: 1100, required: true },
      { id: 'top-right-2', body: s.people[0], x: size.width - 110, y: 36, r: 10, w: 112, h: 20, priority: 950, required: true },
      { id: 'bottom-mid-1', body: s.depts[1], x: size.width / 2, y: size.height - 42, r: 4, w: 168, h: 34, priority: 1080, required: true },
      { id: 'bottom-left-1', body: s.people[1], x: 64, y: size.height - 36, r: 10, w: 108, h: 20, priority: 940, required: true },
    ];
    const placed = layoutOrgLabels(reqs, size, 4, hudObstacles);
    assert.equal(placed.length, reqs.length);
    assert.equal(placed.filter(l => l.forced).length, 0);
    for (let i = 0; i < placed.length; i++) {
      for (const hud of hudObstacles) {
        assert.equal(rectsOverlap(placed[i], hud, 0), false);
      }
      for (let j = i + 1; j < placed.length; j++) {
        assert.equal(rectsOverlap(placed[i], placed[j], 0), false);
      }
    }
  }
});

test('OrgGalaxy.tsx unconditionally passes top toolbar and bottom legend HUD obstacles on desktop and mobile', () => {
  const galaxyPath = fileURLToPath(new URL('../legion/org/OrgGalaxy.tsx', import.meta.url));
  const src = readFileSync(galaxyPath, 'utf8');
  assert(src.includes('resolveOrgHudObstacles('), 'OrgGalaxy must resolve HUD obstacles via lib/org-3d');
  assert(src.includes('buildOrgLabelRequests('), 'OrgGalaxy must build label requests via lib/org-3d');
  assert.equal(src.includes('width < 640 ? toolbarRef.current : null'), false, 'toolbar obstacle must not be gated to <640px');
  assert.equal(src.includes('width < 640 && legendRef.current'), false, 'legend obstacle must not be gated to <640px');
});
