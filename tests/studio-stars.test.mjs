import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  PANORAMA_3D_HOME_CAMERA,
  PANORAMA_GRADE_RADIUS,
  arc,
  buildPanorama3DScene,
  buildPanoramaClusterSummary,
  camera,
  computeFlyInCameraForCluster,
  computePanorama3DFocus,
  hit,
  hitTestPanorama3D,
  home,
  horizon,
  matchesStar,
  projectPanorama3DFrame,
  starMap,
  visibleFlows,
} from '../app/studio/star-map';
import { roster } from '../app/studio/star-data';
import { placeLabel, routeFlow } from '../app/studio/star-screen';

const departments583 = [
  { id: 'tmai', name: 'TMAI', sort: 1 },
  { id: 'tmwork', name: 'TMWork系统团队', parent_id: 'tmai' },
  { id: 'tmwork-rd', name: '研发组', parent_id: 'tmwork' },
  { id: 'tmwork-qa', name: '测试组', parent_id: 'tmwork' },
  { id: 'tmbaseline', name: 'TM基建团队', parent_id: 'tmai' },
  { id: 'tmbaseline-rt', name: '运行时组', parent_id: 'tmbaseline' },
  { id: 'mes', name: 'MES系统团队', parent_id: 'tmai' },
  { id: 'kb', name: '知识库团队（样板间）', parent_id: 'tmai' },
  { id: 'anet', name: 'ANet', sort: 2 },
  { id: 'anet-client', name: '客户端团队', parent_id: 'anet' },
  { id: 'anet-desktop', name: '桌面端组', parent_id: 'anet-client' },
  { id: 'anet-mobile', name: '移动端组', parent_id: 'anet-client' },
  { id: 'anet-engine', name: '核心引擎团队', parent_id: 'anet' },
  { id: 'other', name: '其他', sort: 3 },
  { id: 'wenxing', name: '闻星团队', parent_id: 'other' },
  { id: 'sf', name: 'SF团队', parent_id: 'other' },
];

function buildRealistic583Fixture() {
  const specs = [
    ['tmai', 8],
    ['tmwork', 24],
    ['tmwork-rd', 16],
    ['tmwork-qa', 12],
    ['tmbaseline', 28],
    ['tmbaseline-rt', 14],
    ['mes', 21],
    ['kb', 18],
    ['anet', 6],
    ['anet-client', 18],
    ['anet-desktop', 12],
    ['anet-mobile', 10],
    ['anet-engine', 16],
    ['wenxing', 48],
    ['sf', 47],
  ];
  const agents = [];
  const sessions = [];
  let seq = 0;
  for (const [deptId, count] of specs) {
    for (let i = 0; i < count; i++) {
      const id = `node_${seq++}`;
      const grade = i === 0 ? (deptId === 'tmai' || deptId === 'anet' || deptId === 'other' ? 'D4' : 'D3') : i <= 2 ? 'D2' : 'D1';
      agents.push({ node_id: id, alias: `星辰${seq}`, department_id: deptId, grade });
      if (i === 1) sessions.push({ node_id: id, alias: `星辰${seq}`, status: 'working' });
      else if (i < 6) sessions.push({ node_id: id, alias: `星辰${seq}`, status: 'idle' });
    }
  }
  const withoutOwner = [];
  while (seq < 583) {
    const id = `node_${seq++}`;
    withoutOwner.push({ node_id: id, alias: `散星${seq}`, department_id: null, grade: 'D1' });
  }
  const members = roster(
    'local',
    { departments: departments583 },
    [{ people: [{ user_id: 'u1', agents }], agents_without_owner: withoutOwner }],
    sessions,
  );
  return members;
}

test('Studio v4 严守基线：0 椭圆浮盘、0 星轨圆环、D4>D3>D2>D1 固定四档星径且全体 D1 100% 等大', () => {
  expect(PANORAMA_GRADE_RADIUS[4]).toBeGreaterThan(PANORAMA_GRADE_RADIUS[3]);
  expect(PANORAMA_GRADE_RADIUS[3]).toBeGreaterThan(PANORAMA_GRADE_RADIUS[2]);
  expect(PANORAMA_GRADE_RADIUS[2]).toBeGreaterThan(PANORAMA_GRADE_RADIUS[1]);
  expect(PANORAMA_GRADE_RADIUS).toEqual({ 4: 6.0, 3: 4.2, 2: 2.85, 1: 1.95 });

  const canvasSrc = readFileSync(new URL('../app/studio/StarCanvas.tsx', import.meta.url), 'utf8');
  expect(canvasSrc).not.toContain('data-team=');
  expect(canvasSrc).not.toContain('ANet · {');

  const members = buildRealistic583Fixture();
  expect(members).toHaveLength(583);

  const mapped = starMap('local', members, departments583);
  expect(mapped.teams.every(t => t.rings === 0)).toBe(true);
  expect(mapped.scene.stars).toHaveLength(583);
  expect(mapped.scene.ungroupedCount).toBe(285);
  expect(mapped.scene.ambientDust).toHaveLength(180);

  const frame = projectPanorama3DFrame({
    scene: mapped.scene,
    camera: PANORAMA_3D_HOME_CAMERA,
    width: 1440,
    height: 820,
  });
  expect(frame.zoomStage).toBe('out');
  expect(frame.memberLabels).toHaveLength(0);

  const d1Stars = frame.stars.filter(ps => ps.star.gradeRank === 1);
  expect(d1Stars.length).toBeGreaterThan(400);
  const d1Radii = new Set(d1Stars.map(ps => ps.r.toFixed(6)));
  expect(d1Radii.size).toBe(1);

  const d4R = frame.stars.find(ps => ps.star.gradeRank === 4).r;
  const d3R = frame.stars.find(ps => ps.star.gradeRank === 3).r;
  const d2R = frame.stars.find(ps => ps.star.gradeRank === 2).r;
  const d1R = d1Stars[0].r;
  expect(d4R).toBeGreaterThan(d3R);
  expect(d3R).toBeGreaterThan(d2R);
  expect(d2R).toBeGreaterThan(d1R);
});

test('静默行星 0 连线：仅活跃工作或近期有交互事件的行星与主星产生连线，跨星系弧连接真实往来', () => {
  const members = buildRealistic583Fixture();
  const tmworkMember = members.find(m => m.group === 'tmwork' && m.grade === 'D1' && m.status !== 'working');
  const anetMember = members.find(m => m.group === 'anet-client' && m.grade === 'D1' && m.status !== 'working');
  const records = [{ id: 'tx-1', from: tmworkMember.id, to: anetMember.id, at: Date.now(), files: ['spec.md'] }];

  const scene = buildPanorama3DScene({
    networkId: 'local',
    nodes: members,
    departments: departments583,
    records,
  });

  const starById = new Map(scene.stars.map(s => [s.nodeId, s]));
  for (const link of scene.sunPlanetLinks) {
    const planet = starById.get(link.planetNodeId);
    expect(planet.isInteracting).toBe(true);
  }
  const silentPlanets = scene.stars.filter(s => !s.isSunAnchor && !s.isInteracting);
  expect(silentPlanets.length).toBeGreaterThan(500);
  const linkedPlanetIds = new Set(scene.sunPlanetLinks.map(l => l.planetNodeId));
  expect(silentPlanets.some(s => linkedPlanetIds.has(s.nodeId))).toBe(false);

  expect(scene.flows).toHaveLength(1);
  expect(scene.flows[0].kind).toBe('delivery');
  expect(linkedPlanetIds.has(tmworkMember.id)).toBe(true);
  expect(linkedPlanetIds.has(anetMember.id)).toBe(true);
});

test('落实终定克制 Hover（「其他不用highlight」）：悬停单个星系仅聚焦自身，不连带高亮子组/父级/跨部门，且不做重度背景暗化', () => {
  const members = buildRealistic583Fixture();
  const scene = buildPanorama3DScene({
    networkId: 'local',
    nodes: members,
    departments: departments583,
  });

  const tmwork = scene.teams.find(t => t.id === 'tmwork');
  expect(tmwork.childTeamIds.length).toBe(2);
  expect(tmwork.subtreeTeamIds.length).toBe(3);

  const hoverFocus = computePanorama3DFocus(scene, {
    hoveredTeamId: 'tmwork',
    statusFilter: 'all',
    searchQuery: '',
  });
  expect(hoverFocus.active).toBe(true);
  expect(hoverFocus.isHoverOnly).toBe(true);
  expect(hoverFocus.nonMatchDim).toBe(1.0);
  expect([...hoverFocus.highlightedTeamIds]).toEqual(['tmwork']);
  expect(hoverFocus.highlightedTeamIds.has('tmwork-rd')).toBe(false);
  expect(hoverFocus.highlightedTeamIds.has('tmwork-qa')).toBe(false);
  expect(hoverFocus.highlightedTeamIds.has('tmai:direct')).toBe(false);
  expect(hoverFocus.highlightedNodeIds.size).toBe(tmwork.count);

  // Search / status filter still dims non-matches so explicit search hits pop clearly
  const filterFocus = computePanorama3DFocus(scene, {
    hoveredTeamId: null,
    statusFilter: 'working',
    searchQuery: '',
  });
  expect(filterFocus.isHoverOnly).toBe(false);
  expect(filterFocus.nonMatchDim).toBe(0.20);
  expect(filterFocus.matchedCount).toBe(15);
});

test('Click 平滑飞入与三级连续语义缩放（Out -> Mid -> In）零重叠展示成员名牌、职级与在办需求卡', () => {
  const members = buildRealistic583Fixture();
  const tmworkLead = members.find(m => m.group === 'tmwork');
  const cards = [
    {
      id: 'req-6425',
      seq: 6425,
      name: 'Studio v4 全景星海收敛',
      priority: 'high',
      column: 'doing',
      agent_owner: { id: tmworkLead.id },
      checklist_count: { done: 3, total: 4 },
    },
  ];
  const scene = buildPanorama3DScene({
    networkId: 'local',
    nodes: members,
    departments: departments583,
  });

  const outFrame = projectPanorama3DFrame({
    scene,
    camera: PANORAMA_3D_HOME_CAMERA,
    width: 1440,
    height: 900,
    cards,
  });
  expect(outFrame.zoomStage).toBe('out');
  const tmworkCluster = outFrame.teams.find(t => t.team.id === 'tmwork');
  const hitAtCluster = hitTestPanorama3D(outFrame, tmworkCluster.x, tmworkCluster.y);
  expect(hitAtCluster?.kind).toBe('team');
  if (hitAtCluster?.kind === 'team') {
    expect(hitAtCluster.team.team.id).toBe('tmwork');
  }

  const flyCam = computeFlyInCameraForCluster(scene, 'tmwork', 1440, 900, { drawerRightPx: 314 });
  expect(flyCam.focusTeamId).toBe('tmwork');
  expect(flyCam.zoom).toBeGreaterThan(1.7);

  const midFrame = projectPanorama3DFrame({
    scene,
    camera: flyCam,
    width: 1440,
    height: 900,
    cards,
  });
  expect(midFrame.zoomStage).toBe('mid');
  expect(midFrame.memberLabels.length).toBeGreaterThan(0);

  const summary = buildPanoramaClusterSummary({
    scene,
    frame: midFrame,
    teamId: 'tmwork',
    cards,
    records: [],
  });
  expect(summary).not.toBeNull();
  expect(summary.orgLevel).toBe(2);
  expect(summary.displayName).toBe('TMWork');
  expect(summary.parentDisplayName).toBe('TMAI');
  expect(summary.l3SubGroupCount).toBe(2);
  expect(summary.activeTasks).toHaveLength(1);
  expect(summary.activeTasks[0].progressPct).toBe(75);
  expect(summary.members).toHaveLength(52);

  const inFrame = projectPanorama3DFrame({
    scene,
    camera: { ...flyCam, zoom: 2.35 },
    width: 1440,
    height: 900,
    cards,
  });
  expect(inFrame.zoomStage).toBe('in');
  expect(inFrame.memberLabels.some(ml => ml.taskChip?.includes('#6425'))).toBe(true);
  for (let i = 0; i < inFrame.memberLabels.length; i++) {
    const a = inFrame.memberLabels[i];
    for (let j = i + 1; j < inFrame.memberLabels.length; j++) {
      const b = inFrame.memberLabels[j];
      const separated = Math.abs(a.x - b.x) >= (a.w + b.w) * 0.5 || Math.abs(a.y - b.y) >= (a.h + b.h) * 0.5;
      expect(separated).toBe(true);
    }
  }
});

const nodes = Array.from({ length: 507 }, (_, i) => ({
  networkId: 'local',
  id: String(i),
  alias: `Node${i}`,
  status: 'offline',
  team:
    i < 215
      ? { id: 'a', name: '甲' }
      : i < 424
        ? null
        : i < 470
          ? { id: 'b', name: '其他', aggregate: true }
          : i < 506
            ? { id: 'c', name: '丙' }
            : { id: 'd', name: '丁' },
}));

test('三维独立落点，状态更新和输入顺序不影响席位，跨网严格隔离，未分组融入螺旋星流', () => {
  const { stars, teams } = starMap('local', [...nodes, nodes[0], { ...nodes[0], id: 'hidden', networkId: 'foreign' }]);
  expect(stars).toHaveLength(507);
  expect(stars.filter(s => s.team === 'ungrouped')).toHaveLength(209);
  expect(teams.reduce((sum, t) => sum + t.count, 0)).toBe(507);

  const points = list => list.map(s => [s.node.id, s.x, s.y, s.z]);
  expect(points(starMap('local', nodes.map(n => ({ ...n, status: 'working' })).reverse()).stars)).toEqual(points(stars));
  expect(new Set(stars.map(s => `${s.x},${s.y},${s.z}`)).size).toBe(507);
  expect(starMap('local', nodes.concat(nodes.map(n => ({ ...n, id: 'more' + n.id })))).stars).toHaveLength(1014);
});

test('同名分支按 ID 拆分，孙级进入三级小组，直属单列，空分支不参与', () => {
  const departments = [
    { id: 'r', name: '甲' },
    ...['a', 'b', 'c'].map(id => ({ id, parent_id: 'r', name: '组' })),
    { id: 'd', parent_id: 'a', name: '孙' },
  ];
  const members = roster(
    'local',
    { departments },
    [],
    ['r', 'a', 'b', 'd'].map(id => ({ node_id: id, department_id: id })),
  );
  expect(starMap('local', members, departments).teams.map(t => [t.key, t.orgLevel, t.count])).toEqual([
    ['team:r:direct', 1, 1],
    ['team:a', 2, 1],
    ['team:b', 2, 1],
    ['team:d', 3, 1],
  ]);
});

test('近大远小，旋转一周归位，重叠时命中前景，弧线抬升', () => {
  const pose = { ...home, yaw: 0, pitch: 0 };
  const p = { x: 0, y: 0, z: 100 };
  const q = { ...p, z: -100 };
  const project = camera(pose, 1200, 650);
  expect(project(p).k).toBeGreaterThan(project(q).k);
  expect(camera({ ...pose, yaw: Math.PI * 2 }, 1200, 650)(p).x).toBeCloseTo(600);
  const pts = [q, p].map(v => ({ ...project(v), r: 3 }));
  expect(hit(pts, 600, 650 * horizon).z).toBe(100);
  expect(hit(pts, 604, 650 * horizon)).toBeUndefined();
  expect(arc(p, q, 0.5).z).toBeGreaterThan(0);
});

test('标签避开星核及扩展矩形，协作弧绕行或隐藏且不折返', () => {
  const a = { x: 10, y: 100, z: 0 };
  const b = { x: 310, y: 100, z: 0 };
  const center = { x: 160, y: 100 };
  const rect = placeLabel(center, 158, 58, 320, 240, [], [center]);
  expect(rect.y - rect.halfH).toBeGreaterThanOrEqual(123);
  const second = placeLabel(center, 158, 58, 320, 240, [rect], [center]);
  expect(rect.y - second.y).toBeGreaterThanOrEqual(74);
  const obstacle = { x: 160, y: 141, halfW: 35, halfH: 20 };
  const path = routeFlow(a, b, p => p, [obstacle]);
  expect(path).toHaveLength(33);
  expect(path.every((p, i) => !i || p.x > path[i - 1].x)).toBe(true);
  expect(path.every(p => Math.abs(p.x - 160) > 43 || Math.abs(p.y - 141) > 28)).toBe(true);
  expect(routeFlow(a, b, p => p, [{ ...obstacle, ...a }])).toBeUndefined();
});

test('前景跨团队光弧切换弯向，整段留在画布内', () => {
  const path = routeFlow({ x: 20, y: 92, z: 0 }, { x: 180, y: 92, z: 0 }, p => p, [], [], { width: 200, height: 100 });
  expect(path.every(p => p.y <= 96 && p.y >= 4)).toBe(true);
});

test('跨段交点先换弯，所有弯向均受阻时仅收起后来的弧', () => {
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 100, y: 0, z: 0 };
  const project = ({ x, y }) => ({ x, y });
  const from = { x: 49, y: 4, z: 0 };
  const to = { x: 49, y: 40, z: 0 };
  const wall = { from, to, path: [from, to] };
  expect(routeFlow(a, b, project, [])[16].y).toBeGreaterThan(0);
  const detour = routeFlow(a, b, project, [], [wall]);
  expect(detour[16].y).toBeLessThan(0);
  expect(detour[0]).toEqual(project(a));
  expect(detour.at(-1)).toEqual(project(b));
  const lower = { x: 49, y: -40, z: 0 };
  expect(routeFlow(a, b, project, [], [wall, { from: lower, to: from, path: [lower, from] }])).toBeUndefined();
  expect(wall.path).toEqual([from, to]);
});

test('共享节点可分叉，异节点同投影不能豁免，共端重叠必须绕开', () => {
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 100, y: 0, z: 0 };
  const c = { x: 0, y: 100, z: 0 };
  const project = p => p;
  const first = routeFlow(a, b, project, []);
  const accepted = [{ from: a, to: b, path: first }];
  expect(routeFlow(a, c, project, [], accepted)).toHaveLength(33);
  expect(routeFlow(c, a, project, [], accepted)).toHaveLength(33);
  expect(routeFlow({ ...a }, c, project, [], accepted)).toBeUndefined();
  expect(routeFlow(a, b, project, [], accepted)[16].y).not.toBe(first[16].y);
});

test('缺少归属不等于明确未分组；名称和状态取交集', () => {
  expect(starMap('local', [nodes[220], { ...nodes[0], team: undefined }]).teams).toHaveLength(2);
  expect(matchesStar({ ...nodes[0], status: 'error' }, ' NODE0 ', 'error')).toBe(true);
  expect(matchesStar(nodes[0], 'node', 'working')).toBe(false);
  expect(matchesStar(nodes[0], '', 'all')).toBe(true);
});

test('实时箭头限三条，去重、合并同向同类，排除失权端点、过期和跨网事件', () => {
  const event = { networkId: 'local', id: '1', from: 'a', to: 'b', at: 99, kind: 'task' };
  const list = [
    event,
    event,
    { ...event, id: '2' },
    { ...event, id: '3', from: 'b', to: 'a' },
    { ...event, id: '4', kind: 'reply' },
    { ...event, id: '5', to: 'c' },
  ];
  const ids = new Set(['a', 'b', 'c']);
  expect(visibleFlows('local', ids, list, 100).map(f => f.count)).toEqual([2, 1, 1]);
  expect(visibleFlows('local', ids, list, 2099)).toHaveLength(0);
  expect(visibleFlows('local', ids, [{ ...event, to: 'hidden' }, { ...event, networkId: 'foreign' }], 100)).toHaveLength(0);
});
