import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  TOPO_FIXED_PANELS,
  TOPO_HUB_CX,
  TOPO_HUB_CY,
  TOPO_HUB_OUTER_R,
  TOPO_VIEWBOX_H,
  TOPO_VIEWBOX_W,
  computeTopoFitView,
  computeTopoLayout,
  computeTopoMinimapWorldBox,
  computeTopoZoomMin,
  topoRectHitsCircle,
  topoRectsOverlap,
  transformTopoRect,
  type TopoLayoutMode,
  type TopoSessionInput,
} from '../app/lib/topo-layout.ts';

interface SyntheticSession extends TopoSessionInput {
  isOnline: boolean;
}

const TEAM_PREFIXES = [
  '通信鸽',
  'TMWork研发',
  'TM基建',
  'MES系统',
  '知识库样板间',
  'TM门户',
  'TM智能体',
  'ANet客户端',
  'ANet引擎',
  '闻星协作',
  'SF服务',
  '安全审计',
  '评测运维',
  '云盘存储',
];

function makeRealisticFleet(total: number): {
  online: SyntheticSession[];
  offline: SyntheticSession[];
} {
  const sessions: SyntheticSession[] = [];
  sessions.push({
    alias: '网络总指挥',
    status: 'working',
    runtime: 'claude-code-cli',
    isOnline: true,
  });
  if (total >= 10) {
    sessions.push({
      alias: '网络副指挥',
      status: 'idle',
      runtime: 'codex-sdk',
      isOnline: true,
    });
  }

  const orphanTarget = Math.round(total * 0.35);
  const groupedTarget = total - sessions.length - orphanTarget;

  for (let i = 0; i < groupedTarget; i++) {
    const team = TEAM_PREFIXES[i % TEAM_PREFIXES.length];
    const isOnline = i % 5 !== 0;
    const status = !isOnline ? 'offline' : i % 4 === 0 ? 'working' : 'idle';
    const runtime = i % 11 === 0 ? 'claude-code-cli' : i % 7 === 0 ? 'codex-sdk' : 'opencode';
    sessions.push({
      alias: `${team}${i + 1}号`,
      status,
      runtime,
      isOnline,
    });
  }

  const glyphs = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥乾坤震巽坎离艮兑';
  const latin = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let idx = 0;
  while (sessions.length < total) {
    const g1 = glyphs[idx % glyphs.length];
    const g2 = latin[Math.floor(idx / glyphs.length) % latin.length];
    const isOnline = idx % 6 !== 0;
    sessions.push({
      alias: `${g1}${g2}_独行节点${idx + 1}`,
      status: isOnline ? 'idle' : 'offline',
      runtime: 'opencode',
      isOnline,
    });
    idx++;
  }

  return {
    online: sessions.filter(s => s.isOnline),
    offline: sessions.filter(s => !s.isOnline),
  };
}

function assertZeroOverlapAndSafeFraming(
  fleet: { online: SyntheticSession[]; offline: SyntheticSession[] },
  layout: TopoLayoutMode,
  nodeScale = 0.84,
) {
  const total = fleet.online.length + fleet.offline.length;
  const res = computeTopoLayout({
    online: fleet.online,
    offline: fleet.offline,
    layout,
    nodeScale,
    isOnlineSession: s => s.isOnline,
  });

  assert.equal(res.nodeGeometries.length, total);
  assert.equal(Object.keys(res.nodePositions).length, total);

  // 1. Pairwise node circle <-> node circle & label overlaps: 0
  let nodeNodeOverlaps = 0;
  let labelLabelOverlaps = 0;
  let nodeLabelOverlaps = 0;
  for (let i = 0; i < res.nodeGeometries.length; i++) {
    const a = res.nodeGeometries[i];
    assert.ok(Number.isFinite(a.cx) && Number.isFinite(a.cy));
    if (topoRectHitsCircle(a.labelBox, a.cx, a.cy, a.radius)) {
      nodeLabelOverlaps++;
    }
    if (layout === 'ring') {
      assert.ok(
        Math.hypot(a.cx - TOPO_HUB_CX, a.cy - TOPO_HUB_CY) >= TOPO_HUB_OUTER_R + a.outerRadius,
      );
      assert.equal(
        topoRectHitsCircle(a.labelBox, TOPO_HUB_CX, TOPO_HUB_CY, TOPO_HUB_OUTER_R),
        false,
      );
    }
    for (let j = i + 1; j < res.nodeGeometries.length; j++) {
      const b = res.nodeGeometries[j];
      if (Math.hypot(a.cx - b.cx, a.cy - b.cy) < a.outerRadius + b.outerRadius - 1e-6) {
        nodeNodeOverlaps++;
      }
      if (topoRectsOverlap(a.labelBox, b.labelBox, -1e-6)) {
        labelLabelOverlaps++;
      }
      if (
        topoRectHitsCircle(a.labelBox, b.cx, b.cy, b.outerRadius, -1e-6) ||
        topoRectHitsCircle(b.labelBox, a.cx, a.cy, a.outerRadius, -1e-6)
      ) {
        nodeLabelOverlaps++;
      }
    }
  }
  assert.equal(nodeNodeOverlaps, 0);
  assert.equal(labelLabelOverlaps, 0);
  assert.equal(nodeLabelOverlaps, 0);

  // 2. Group boxes <-> Group boxes & Group header labels <-> Nodes/Labels: 0
  let boxBoxOverlaps = 0;
  for (let i = 0; i < res.groupBoxes.length; i++) {
    for (let j = i + 1; j < res.groupBoxes.length; j++) {
      if (topoRectsOverlap(res.groupBoxes[i], res.groupBoxes[j], -1e-6)) {
        boxBoxOverlaps++;
      }
    }
  }
  assert.equal(boxBoxOverlaps, 0);

  let headerHits = 0;
  for (const gl of res.groupLabelBoxes) {
    for (const n of res.nodeGeometries) {
      if (
        topoRectHitsCircle(gl.rect, n.cx, n.cy, n.outerRadius, -1e-6) ||
        topoRectsOverlap(gl.rect, n.labelBox, -1e-6)
      ) {
        headerHits++;
      }
    }
  }
  assert.equal(headerHits, 0);

  // 3. Auto-fit transform: 0 collisions with fixed overlay panels & 0 viewport clipping
  const view = computeTopoFitView(res);
  const zoomMin = computeTopoZoomMin(layout, view.zoom);
  assert.ok(view.zoom >= zoomMin && view.zoom <= 1);

  const isTransformed =
    Math.abs(view.zoom - 1) >= 0.01 || Math.abs(view.x) >= 1 || Math.abs(view.y) >= 1;
  const activePanels = TOPO_FIXED_PANELS.filter(p => !p.onlyWhenTransformed || isTransformed);

  let panelCollisions = 0;
  let clippedElements = 0;

  for (const n of res.nodeGeometries) {
    const scx = view.x + n.cx * view.zoom;
    const scy = view.y + n.cy * view.zoom;
    const sr = n.outerRadius * view.zoom;
    const sLabel = transformTopoRect(n.labelBox, view);

    if (
      scx - sr < -1e-6 ||
      scy - sr < -1e-6 ||
      scx + sr > TOPO_VIEWBOX_W + 1e-6 ||
      scy + sr > TOPO_VIEWBOX_H + 1e-6 ||
      sLabel.x < -1e-6 ||
      sLabel.y < -1e-6 ||
      sLabel.x + sLabel.w > TOPO_VIEWBOX_W + 1e-6 ||
      sLabel.y + sLabel.h > TOPO_VIEWBOX_H + 1e-6
    ) {
      clippedElements++;
    }

    for (const panel of activePanels) {
      if (
        topoRectHitsCircle(panel, scx, scy, sr, -1e-6) ||
        topoRectsOverlap(panel, sLabel, -1e-6)
      ) {
        panelCollisions++;
      }
    }
  }

  for (const gb of res.groupBoxes) {
    const sBox = transformTopoRect(gb, view);
    if (
      sBox.x < -1e-6 ||
      sBox.y < -1e-6 ||
      sBox.x + sBox.w > TOPO_VIEWBOX_W + 1e-6 ||
      sBox.y + sBox.h > TOPO_VIEWBOX_H + 1e-6
    ) {
      clippedElements++;
    }
    for (const panel of activePanels) {
      if (topoRectsOverlap(panel, sBox, -1e-6)) {
        panelCollisions++;
      }
    }
  }

  assert.equal(panelCollisions, 0);
  assert.equal(clippedElements, 0);

  // 4. Minimap envelope covers every node dot inside 120x82
  const wb = computeTopoMinimapWorldBox(res.contentBox);
  for (const n of res.nodeGeometries) {
    const mx = ((n.cx - wb.x) / wb.w) * 120;
    const my = ((n.cy - wb.y) / wb.h) * 82;
    assert.ok(mx >= 0 && mx <= 120);
    assert.ok(my >= 0 && my <= 82);
  }
}

describe('#6465 / GH #116 TopoGraph 真实规模零重叠与面板安全取景门禁', () => {
  for (const N of [30, 240, 500] as const) {
    const fleet = makeRealisticFleet(N);
    for (const layout of ['grid', 'ring', 'tree'] as const) {
      test(`N=${N} · layout=${layout} (默认 M=0.84)：节点圆、标签、分组框、固定面板 0 重叠且无裁切`, () => {
        assertZeroOverlapAndSafeFraming(fleet, layout, 0.84);
      });
    }
  }

  test('small mixed rings keep both tiers readable for every offline split', () => {
    for (let total = 1; total <= 12; total++) {
      const nodes = Array.from({ length: total }, (_, i) => ({
        alias: '小组成员-' + i, status: 'idle', isOnline: true,
      }));
      for (let live = 0; live <= total; live++) {
        const online = nodes.slice(0, live);
        const offline = nodes.slice(live).map(s => ({ ...s, isOnline: false, status: 'offline' }));
        for (const scale of [0.7, 0.84, 1]) {
          assertZeroOverlapAndSafeFraming({ online, offline }, 'ring', scale);
        }
        if (live && offline.length) {
          const layout = computeTopoLayout({ online, offline, layout: 'ring', nodeScale: .84 });
          const gap = layout.offlineTierRadii[0] - layout.tierRadii[0];
          assert.ok(gap > 0 && gap < 50);
        }
      }
    }
  });

  test('small teams share grid rows before fitting the overview', () => {
    const online = Array.from({ length: 20 }, (_, index) => ({
      alias: `${String.fromCharCode(65 + Math.floor(index / 2))}组-${index % 2}`,
      status: 'idle', isOnline: true,
    }));
    const layout = computeTopoLayout({
      online, offline: [], layout: 'grid', nodeScale: .84, isOnlineSession: () => true,
    });
    assert.equal(layout.groupBoxes.length, 10);
    assert.ok(new Set(layout.groupBoxes.map(box => box.y)).size <= 5);
    assertZeroOverlapAndSafeFraming({ online, offline: [] }, 'grid');
  });

  test('N=500 在 S(0.7) 与 L(1.0) 节点尺寸档位下三模式同样保持 0 重叠与 0 面板碰撞', () => {
    const fleet500 = makeRealisticFleet(500);
    for (const scale of [0.7, 1.0]) {
      for (const layout of ['grid', 'ring', 'tree'] as const) {
        assertZeroOverlapAndSafeFraming(fleet500, layout, scale);
      }
    }
  });

  test('小规模稀疏舰队（N=6 ring 及 N=12/16 全卡边界三模式）保持全尺寸标签卡 0 重叠、0 面板碰撞且 N=6 自然 100% 取景', () => {
    const fleet6 = makeRealisticFleet(6);
    fleet6.online.push(...fleet6.offline.splice(0).map(s => ({ ...s, isOnline: true, status: 'idle' })));
    assertZeroOverlapAndSafeFraming(fleet6, 'ring', 0.84);
    const res6 = computeTopoLayout({
      online: fleet6.online,
      offline: [],
      layout: 'ring',
      nodeScale: 0.84,
    });
    assert.deepEqual(computeTopoFitView(res6), { zoom: 1, x: 0, y: 0 });

    for (const n of [12, 16] as const) {
      const fleetSparse = makeRealisticFleet(n);
      for (const layout of ['grid', 'ring', 'tree'] as const) {
        assertZeroOverlapAndSafeFraming(fleetSparse, layout, 1.0);
      }
    }
  });

  test('极端离线规模（200 离线 + 40 在线 ring）与超宽单泳道（tree）自动扩环/折行，无飞出与裁切', () => {
    const fleet240 = makeRealisticFleet(240);
    const all = [...fleet240.online, ...fleet240.offline];
    const mostlyOffline = {
      online: all.slice(0, 40).map(s => ({ ...s, isOnline: true, status: 'working' })),
      offline: all.slice(40).map(s => ({ ...s, isOnline: false, status: 'offline' })),
    };
    assertZeroOverlapAndSafeFraming(mostlyOffline, 'ring', 1.0);

    const singleGiantTeam = {
      online: Array.from({ length: 240 }, (_, i) => ({
        alias: `同一超大团队节点${i + 1}`,
        status: 'idle',
        runtime: 'opencode',
        isOnline: true,
      })),
      offline: [],
    };
    assertZeroOverlapAndSafeFraming(singleGiantTeam, 'tree', 1.0);
  });

  test('TopoGraph.tsx 源码接线契约：唯一调用 lib/topo-layout，不再残留 700px 硬编码列宽与 3 环死上限', () => {
    const topoPath = fileURLToPath(new URL('../app/components/TopoGraph.tsx', import.meta.url));
    const src = readFileSync(topoPath, 'utf8');
    assert.ok(src.includes("from '../lib/topo-layout'"));
    assert.ok(src.includes('computeTopoLayout('));
    assert.ok(src.includes('computeTopoFitView('));
    assert.ok(src.includes('computeTopoZoomMin('));
    assert.ok(src.includes('computeTopoMinimapWorldBox('));
    assert.ok(!src.includes('const gx0 = 150, gx1 = 850'));
    assert.ok(!src.includes('onlineTripleThreshold'));
  });
});
