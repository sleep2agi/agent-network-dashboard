import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  buildLegion2DGeometry,
  buildLegionLayout,
  computeLegionAgentBands,
  deptWorldRadius,
  type LegionDepartment,
  type LegionInput,
  type LegionNode,
  type LegionPerson,
} from '../app/lib/legion-layout.ts';
import {
  LEGION_PITCH_NARROW,
  LEGION_VIEW_DEFAULT,
  RING_HEIGHT,
  buildLegionCamera,
  departmentDisc,
  fitProjectedBodies,
  legion3DAgentShrink,
  nodeToVec3,
  projectScene,
  ringPath,
  type SceneNode,
} from '../app/lib/legion-3d.ts';
import { polarMaxDeviation, relaxDepartmentAngles } from '../app/legion/3d/relax-dept-angles.ts';
import {
  labelOverlapsBody,
  placeLegionLabel,
  wrapLegionLabel,
  type LabelEllipse,
  type LabelRect,
} from '../app/lib/legion-labels.ts';
import { LEGION_HEAVY_NODES, LEGION_HUGE_NODES, LEGION_LABEL_PEOPLE } from '../app/lib/legion-view-constants.ts';

function makeRealisticLegionInput(totalAgents: number): LegionInput {
  const departments: LegionDepartment[] = Array.from({ length: 16 }, (_, i) => ({
    id: `d${i}`,
    name: `核心部门${i}组`,
    parent_id: i < 3 ? null : i < 12 ? `d${i % 3}` : `d${3 + (i % 4)}`,
    sort: i,
  }));
  const orphanCount = Math.round(totalAgents * 0.35);
  const ownedCount = totalAgents - orphanCount;
  const peopleCount = totalAgents <= 60 ? 12 : 24;
  let seq = 0;

  const people: LegionPerson[] = Array.from({ length: peopleCount }, (_, i) => {
    const count = Math.floor(ownedCount / peopleCount) + (i < ownedCount % peopleCount ? 1 : 0);
    const deptIdx = 3 + (i % 13);
    return {
      user_id: `u_${i}`,
      username: `member_${i}`,
      display_name: `负责人${i}号`,
      role: 'member',
      department: { id: `d${deptIdx}`, name: departments[deptIdx].name },
      agents: Array.from({ length: count }, (_, j) => ({
        node_id: `n_${seq++}`,
        alias: `专员_${i}_${j}`,
        department_id: `d${deptIdx}`,
      })),
    };
  });

  const orphans = Array.from({ length: orphanCount }, (_, i) => ({
    node_id: `o_${seq++}`,
    alias: `游离节点_${i}`,
    department_id: i % 7 === 0 ? `d${i % 16}` : null,
  }));

  return { people, orphans, departments };
}

function estimateTextWidth(text: string, px: number): number {
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) > 255 ? px : px * 0.58;
  return w;
}

const WORLD_R_3D: Record<LegionNode['kind'], number> = {
  core: 0.085,
  group: 0.052,
  person: 0.033,
  agent: 0.021,
};

function compute3DBody(sn: SceneNode<LegionNode>, peopleCount: number, agentCount: number) {
  const crowd = sn.item.kind === 'person' && peopleCount > LEGION_LABEL_PEOPLE ? 0.78 : 1;
  const shrink = sn.item.kind === 'agent' ? legion3DAgentShrink(agentCount) : 1;
  const worldR = sn.item.kind === 'group' ? deptWorldRadius(sn.item.depth ?? 1) : WORLD_R_3D[sn.item.kind];
  const coreScale = sn.item.kind === 'core' ? 1.6 : 1;
  const radius = Math.max(1.4, worldR * sn.projected.scale * crowd * shrink * coreScale);
  return {
    radius,
    ...(sn.item.kind === 'group' ? departmentDisc(radius) : { rx: radius, ry: radius }),
  };
}

describe('#6465 / GH #116 /legion 2D 与 /legion/3d 动态扩环及大规模零重叠门禁', () => {
  test('动态外环容量：小规模保持 3 档原韵律，N>180 突破 4 档上限平滑扩环', () => {
    assert.deepEqual(computeLegionAgentBands(60), { bandCount: 3, innerBand: 0.86, outerBand: 1, sparse: true });
    assert.deepEqual(computeLegionAgentBands(180), { bandCount: 3, innerBand: 0.86, outerBand: 1, sparse: false });

    const b240 = computeLegionAgentBands(240);
    const b340 = computeLegionAgentBands(340);
    const b500 = computeLegionAgentBands(500);
    assert.equal(b240.bandCount, 4);
    assert.ok(b340.bandCount > 4, '340 agents must break the legacy 4-band ceiling');
    assert.ok(b500.bandCount >= 8, '500 agents must expand to >= 8 bands');
    assert.ok(b240.outerBand > 1 && b340.outerBand > b240.outerBand && b500.outerBand > b340.outerBand);

    const l500 = buildLegionLayout(makeRealisticLegionInput(500));
    assert.equal(l500.rings[2].radius, b500.outerBand);
    for (const node of l500.nodes) {
      assert.ok(node.angle >= 0 && node.angle < Math.PI * 2);
      assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y));
    }
  });

  for (const totalAgents of [60, 240, 340, 500]) {
    test(`/legion 2D · N=${totalAgents}：Agent 实心圆与外描边环 0 重叠、子部门盘 0 重叠、成员圆 0 重叠且不出画布`, () => {
      const input = makeRealisticLegionInput(totalAgents);
      const layout = buildLegionLayout(input);
      const snapshotBefore = layout.nodes.map(n => [n.id, n.angle, n.radius, n.x, n.y]);

      for (const size of [
        { width: 930, height: 760 },
        { width: 770, height: 620 },
        { width: 390, height: 844 },
      ]) {
        const geo = buildLegion2DGeometry(layout, size);
        assert.deepEqual(
          layout.nodes.map(n => [n.id, n.angle, n.radius, n.x, n.y]),
          snapshotBefore,
          'buildLegion2DGeometry must remain pure and never mutate layout.nodes',
        );

        const agents = layout.nodes.filter(n => n.kind === 'agent');
        const groups = layout.nodes.filter(n => n.kind === 'group');
        const persons = layout.nodes.filter(n => n.kind === 'person');
        assert.equal(agents.length, totalAgents);

        let agentSolidOverlaps = 0;
        let agentStrokeOverlaps = 0;
        for (let i = 0; i < agents.length; i++) {
          const pa = geo.points.get(agents[i].id)!;
          const ma = geo.metrics.get(agents[i].id)!;
          assert.ok(
            pa.x - ma.outerStrokeR >= 0 &&
              pa.y - ma.outerStrokeR >= 0 &&
              pa.x + ma.outerStrokeR <= size.width &&
              pa.y + ma.outerStrokeR <= size.height,
            `N=${totalAgents} ${size.width}×${size.height}: agent ${agents[i].id} escaped 2D viewport`,
          );
          for (let j = i + 1; j < agents.length; j++) {
            const pb = geo.points.get(agents[j].id)!;
            const mb = geo.metrics.get(agents[j].id)!;
            const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
            if (d < ma.r + mb.r - 1e-6) agentSolidOverlaps++;
            if (d < ma.outerStrokeR + mb.outerStrokeR - 1e-6) agentStrokeOverlaps++;
          }
        }
        assert.equal(agentSolidOverlaps, 0, `N=${totalAgents} ${size.width}×${size.height}: expected 0 2D agent solid overlaps`);
        assert.equal(agentStrokeOverlaps, 0, `N=${totalAgents} ${size.width}×${size.height}: expected 0 2D agent outer-stroke overlaps`);

        let deptOverlaps = 0;
        for (let i = 0; i < groups.length; i++) {
          const pa = geo.points.get(groups[i].id)!;
          const ma = geo.metrics.get(groups[i].id)!;
          for (let j = i + 1; j < groups.length; j++) {
            const pb = geo.points.get(groups[j].id)!;
            const mb = geo.metrics.get(groups[j].id)!;
            if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < ma.r + mb.r - 1e-6) deptOverlaps++;
          }
        }
        assert.equal(deptOverlaps, 0, `N=${totalAgents} ${size.width}×${size.height}: expected 0 2D department disc overlaps`);

        let personOverlaps = 0;
        for (let i = 0; i < persons.length; i++) {
          const pa = geo.points.get(persons[i].id)!;
          const ma = geo.metrics.get(persons[i].id)!;
          for (let j = i + 1; j < persons.length; j++) {
            const pb = geo.points.get(persons[j].id)!;
            const mb = geo.metrics.get(persons[j].id)!;
            if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < ma.r + mb.r - 1e-6) personOverlaps++;
          }
        }
        assert.equal(personOverlaps, 0, `N=${totalAgents} ${size.width}×${size.height}: expected 0 2D person circle overlaps`);
      }
    });

    test(`/legion/3d · N=${totalAgents}：外环完整纳管入安全框、斜投影两侧 Agent 球 0 叠压且标签 0 重叠`, () => {
      const lookTier = 1.3;
      const built = buildLegionLayout(makeRealisticLegionInput(totalAgents), { projected: true });
      const radiusSnapshot = new Map(built.nodes.filter(n => n.kind === 'group').map(g => [g.id, g.radius]));
      const nodes = relaxDepartmentAngles(built.nodes, lookTier);
      assert.ok(polarMaxDeviation(nodes) < 1e-6, '3D polar invariant must hold after department relaxation');
      for (const g of nodes) {
        if (g.kind === 'group') assert.equal(g.radius, radiusSnapshot.get(g.id), 'department ring radius must remain invariant');
      }

      for (const size of [
        { width: 1180, height: 780 },
        { width: 1440, height: 900 },
        { width: 390, height: 844 },
      ]) {
        const narrow = size.width < 640;
        const lookDepth = size.width >= 768 ? 2 : 1;
        const pitch = narrow ? LEGION_PITCH_NARROW : LEGION_VIEW_DEFAULT.pitch;
        const fitBounds = {
          x1: 24,
          y1: narrow ? 156 : 96,
          x2: size.width - 24,
          y2: size.height - (narrow ? 88 : 72),
        };
        const baseView = { ...LEGION_VIEW_DEFAULT, pitch };
        const fitCam = buildLegionCamera({ ...baseView, zoom: 1 }, size, lookDepth);
        const nodeBulge = narrow ? 12 : 18;

        const ringYExtent = new Map<number, { min: number; max: number }>();
        for (const n of nodes) {
          const y = nodeToVec3(n, 1, lookTier).y;
          const cur = ringYExtent.get(n.ring);
          if (!cur) ringYExtent.set(n.ring, { min: y, max: y });
          else {
            if (y < cur.min) cur.min = y;
            if (y > cur.max) cur.max = y;
          }
        }

        const framingBodies = (zoom: number) => {
          const fc = { ...fitCam, focal: fitCam.focal * zoom };
          const bodies: Array<{ x: number; y: number; rx: number; ry: number }> = [];
          for (const ring of built.rings) {
            const ext = ringYExtent.get(ring.ring);
            const heights = ext ? (ext.max - ext.min > 1e-6 ? [ext.min, ext.max] : [ext.min]) : [(RING_HEIGHT[ring.ring] ?? 0) * lookTier];
            for (const h of heights) {
              for (const p of ringPath(ring.radius, h, { ...fc, yaw: 0 }, size, 64)) {
                bodies.push({ x: p.x, y: p.y, rx: nodeBulge, ry: nodeBulge });
              }
            }
          }
          return bodies;
        };

        const fit = fitProjectedBodies(
          framingBodies,
          { zoom: baseView.zoom, panX: 0, panY: 0 },
          size,
          fitBounds,
          { min: 0.25, max: 8 },
        );
        assert.ok(fit !== null, `N=${totalAgents} ${size.width}×${size.height}: 3D fitProjectedBodies must succeed`);

        for (const yaw of [0.62, 1.95, 3.25]) {
          const cam = buildLegionCamera({ ...baseView, ...fit, yaw }, size, lookDepth);
          const projected = projectScene(nodes, n => nodeToVec3(n, 1, lookTier), cam, size);
          assert.equal(projected.length, nodes.length);

          const labelBodies: LabelEllipse[] = [];
          const projectedAgents: Array<{ x: number; y: number; r: number }> = [];

          for (const sn of projected) {
            const b = compute3DBody(sn, built.stats.people, built.stats.agents);
            labelBodies.push({ x: sn.projected.x, y: sn.projected.y, rx: b.rx, ry: b.ry });
            if (sn.item.kind === 'agent') {
              projectedAgents.push({ x: sn.projected.x, y: sn.projected.y, r: b.radius });
              // Expanded outer ring must stay framed within canvas bounds
              assert.ok(
                sn.projected.x - b.radius >= 0 &&
                  sn.projected.x + b.radius <= size.width &&
                  sn.projected.y - b.radius >= 0 &&
                  sn.projected.y + b.radius <= size.height,
                `N=${totalAgents} ${size.width}×${size.height} yaw=${yaw}: 3D agent escaped stage`,
              );
            }
          }

          if (!narrow) {
            let agent3DOverlaps = 0;
            for (let i = 0; i < projectedAgents.length; i++) {
              for (let j = i + 1; j < projectedAgents.length; j++) {
                const a = projectedAgents[i], b = projectedAgents[j];
                if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 1e-6) agent3DOverlaps++;
              }
            }
            assert.equal(
              agent3DOverlaps,
              0,
              `N=${totalAgents} ${size.width}×${size.height} yaw=${yaw}: expected 0 3D projected agent sphere overlaps`,
            );
          }

          // Verify 3D label placement zero-overlap against HUD controls, other labels, and node ellipses
          const hudOccupied: LabelRect[] = [
            { x1: 12, y1: 12, x2: size.width - 12, y2: fitBounds.y1 - 8 },
            { x1: 12, y1: fitBounds.y2 + 8, x2: size.width - 12, y2: size.height - 12 },
          ];
          const placedLabels: LabelRect[] = [...hudOccupied];
          const totalCount = nodes.length;
          const labelBudget = totalCount > LEGION_HUGE_NODES ? 16 : totalCount > LEGION_HEAVY_NODES ? 40 : Infinity;
          const labelPad = 12;
          const maxTextWidth = Math.min(180, Math.max(120, (size.width - 32) / 2));

          const candidates = projected
            .filter(sn => sn.item.kind === 'core' || sn.item.kind === 'group')
            .sort((a, b) => {
              const pa = a.item.kind === 'core' ? 0 : (a.item.depth ?? 1) <= 1 ? 2 : 2.5;
              const pb = b.item.kind === 'core' ? 0 : (b.item.depth ?? 1) <= 1 ? 2 : 2.5;
              return pa - pb;
            });

          let drawn = 0;
          const onlyDrawn: LabelRect[] = [];
          for (const sn of candidates) {
            if (drawn >= labelBudget) break;
            const b = compute3DBody(sn, built.stats.people, built.stats.agents);
            const big = sn.item.kind === 'core';
            const fontPx = big ? 14 : 12;
            const lineHeight = big ? 16 : 14;
            const lines = sn.item.kind === 'group'
              ? wrapLegionLabel(sn.item.label, maxTextWidth, t => estimateTextWidth(t, fontPx))
              : [sn.item.label];
            const w = Math.max(0, ...lines.map(t => estimateTextWidth(t, fontPx))) + 8;
            const h = lines.length * lineHeight + 6;
            const spot = placeLegionLabel({
              anchor: { x: sn.projected.x, y: sn.projected.y, rx: b.rx, ry: b.ry },
              width: w,
              height: h,
              bounds: { x1: labelPad, y1: labelPad, x2: size.width - labelPad, y2: size.height - labelPad },
              occupied: placedLabels,
              bodies: labelBodies,
            });
            if (!spot) continue;
            placedLabels.push(spot);
            onlyDrawn.push(spot);
            drawn++;
          }

          assert.ok(onlyDrawn.length > 0, '3D scene must place readable core/department labels');
          for (let i = 0; i < onlyDrawn.length; i++) {
            const a = onlyDrawn[i];
            assert.ok(
              a.x1 >= labelPad - 1e-6 &&
                a.y1 >= labelPad - 1e-6 &&
                a.x2 <= size.width - labelPad + 1e-6 &&
                a.y2 <= size.height - labelPad + 1e-6,
            );
            for (const hud of hudOccupied) {
              const hitHud = !(a.x2 < hud.x1 || a.x1 > hud.x2 || a.y2 < hud.y1 || a.y1 > hud.y2);
              assert.equal(hitHud, false, '3D label must never collide with top/bottom HUD');
            }
            for (const body of labelBodies) {
              assert.equal(labelOverlapsBody(a, body), false, '3D label must never overlap a projected node ellipse');
            }
            for (let j = i + 1; j < onlyDrawn.length; j++) {
              const b = onlyDrawn[j];
              const hitPeer = !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
              assert.equal(hitPeer, false, '3D placed labels must never overlap each other');
            }
          }
        }
      }
    });
  }

  test('/legion 2D 与 /legion/3d 页面源码接线契约', () => {
    const page2dPath = fileURLToPath(new URL('../app/legion/page.tsx', import.meta.url));
    const page3dPath = fileURLToPath(new URL('../app/legion/3d/page.tsx', import.meta.url));
    const src2d = readFileSync(page2dPath, 'utf8');
    const src3d = readFileSync(page3dPath, 'utf8');

    assert.ok(src2d.includes('buildLegion2DGeometry(layout, size)'), '/legion 2D must delegate geometry & radii to buildLegion2DGeometry');
    assert.equal(src2d.includes('toPixel(node, size, 0.84)'), false, '/legion 2D must not bypass adaptive radiusFactor');
    assert.ok(src3d.includes('legion3DAgentShrink('), '/legion/3d must wire legion3DAgentShrink from lib/legion-3d');
  });
});
