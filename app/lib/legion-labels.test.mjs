import { describe, expect, test } from 'bun:test';
import { labelOverlapsBody, legionLabelLeader, placeLegionLabel, wrapLegionLabel } from './legion-labels';
import { departmentDisc } from './legion-3d';

const bounds = { x1: 12, y1: 12, x2: 388, y2: 588 };
const anchor = { x: 240, y: 170, rx: 36, ry: 15 };
const core = { x: 200, y: 140, rx: 45, ry: 45 };
const base = { anchor, width: 190, height: 20, bounds, occupied: [], bodies: [anchor, core] };

describe('军团标签：完整名称与节点留白', () => {
  test('短屏双行名称上移一像素即可留在相邻标签之间', () => {
    const disc = { x: 180, y: 250, rx: 16, ry: 8 };
    const spot = placeLegionLabel({ anchor: disc, bodies: [disc], width: 56, height: 34,
      bounds: { ...bounds, x2: 308 }, preferred: { dx: 74, dy: 56 }, extended: true, fineOffsets: true,
      occupied: [{ x1: 200, y1: 262, x2: 308, y2: 287 }, { x1: 173, y1: 323, x2: 277, y2: 343 }] });
    expect(spot).toEqual({ x1: 226, y1: 288, x2: 282, y2: 322 });
  });
  test('自转挤满旧位置时，盘旁补查可找到距盘心 147px 的空位', () => {
    const disc = { x: 189, y: 411, rx: 20, ry: 10 };
    const input = { anchor: disc, bodies: [disc], width: 68, height: 34, bounds, extended: true,
      fillGaps: true, occupied: [{ x1: 12, y1: 12, x2: 388, y2: 540 }] };
    expect(placeLegionLabel({ ...input, preferred: { dx: 0, dy: -20 } })).toBeNull();
    expect(placeLegionLabel(input)).toEqual({ x1: 155, x2: 223, y1: 541, y2: 575 });
  });
  test('首次排版无旧坐标时，双行标签仍能找到盘旁狭缝', () => {
    const disc = { x: 189, y: 471, rx: 20, ry: 10 };
    const input = { anchor: disc, bodies: [disc], width: 68, height: 34, bounds, extended: true,
      occupied: [{ x1: 12, y1: 12, x2: 388, y2: 540 }, { x1: 12, y1: 576, x2: 388, y2: 588 },
        { x1: 12, y1: 540, x2: 154, y2: 576 }, { x1: 224, y1: 540, x2: 388, y2: 576 }] };
    expect(placeLegionLabel(input)).toBeNull();
    expect(placeLegionLabel({ ...input, fillGaps: true })).toEqual({ x1: 155, x2: 223, y1: 541, y2: 575 });
  });
  test('跨半屏前先查旧位置附近，近处彻底堵塞时保留远处全名', () => {
    const disc = { x: 189, y: 200, rx: 20, ry: 10 };
    const input = { anchor: disc, bodies: [disc], width: 68, height: 34, bounds, extended: true,
      preferred: { dx: 0, dy: 271 }, occupied: [{ x1: 12, y1: 280, x2: 388, y2: 511 }] };
    const far = placeLegionLabel(input);
    expect(454 - far.y1).toBeGreaterThan(195);
    expect(placeLegionLabel({ ...input, rescueDistance: 195 })).toEqual({ x1: 155, x2: 223, y1: 512, y2: 546 });
    expect(placeLegionLabel({ ...input, rescueDistance: 195, occupied: [{ ...input.occupied[0], y2: 560 }] })).toEqual(far);
  });
  test('盘外射线都错过时，双行全名能移入旧位置下方 87px 的空隙', () => {
    const disc = { x: 189, y: 360, rx: 20, ry: 10 };
    const input = { anchor: disc, bodies: [disc], width: 68, height: 34, bounds, extended: true,
      preferred: { dx: 0, dy: 111 }, occupied: [{ x1: 12, y1: 12, x2: 388, y2: 540 }] };
    expect(placeLegionLabel(input)).toBeNull();
    expect(placeLegionLabel({ ...input, fillGaps: true })).toEqual({ x1: 155, x2: 223, y1: 541, y2: 575 });
    expect(placeLegionLabel({ ...input, fillGaps: true, preferred: { dx: 0, dy: 101 } })).toBeNull();
  });
  test('双行标签在两条常规搜索射线之间找到空位', () => {
    const disc = { x: 240, y: 300, rx: 10, ry: 10 };
    const input = { anchor: disc, bodies: [disc], width: 56, height: 34, bounds, extended: true,
      occupied: [{ x1: 12, y1: 12, x2: 290, y2: 588 }, { x1: 348, y1: 12, x2: 388, y2: 588 },
        { x1: 290, y1: 12, x2: 348, y2: 298 }, { x1: 290, y1: 334, x2: 348, y2: 588 }] };
    expect(placeLegionLabel(input)).toBeNull();
    const spot = placeLegionLabel({ ...input, fillGaps: true });
    expect(spot.x1).toBeGreaterThan(290);
    expect(spot.x2).toBeLessThan(348);
    expect(spot.y1).toBeGreaterThan(298);
    expect(spot.y2).toBeLessThan(334);
  });
  test('手机双行名称在右侧仅余一像素时仍可避开盘面', () => {
    const input = { ...base, bounds: { ...bounds, x2: 377 }, width: 56, height: 34,
      anchor: { x: 301, y: 294, rx: 21, ry: 12 }, bodies: [{ x: 301, y: 294, rx: 21, ry: 12 }],
      occupied: [{ x1: 325, x2: 377, y1: 257, y2: 297 }, { x1: 290, x2: 377, y1: 333, y2: 400 }],
      extended: true, preferred: { dx: 47, dy: 21 } };
    const old = placeLegionLabel(input);
    expect(Math.hypot(old.x1 - 320, old.y1 - 298)).toBeGreaterThan(32);
    expect(placeLegionLabel({ ...input, rescueDistance: 195 })).toEqual(old);
    const spot = placeLegionLabel({ ...input, rescueDistance: 32 });
    expect(spot).toEqual({ x1: 321, y1: 298, x2: 377, y2: 332 });
  });
  test('狭长空隙只允许少量右移和较大下移时，仍能就近放置', () => {
    const spot = placeLegionLabel({ ...base, width: 96, preferred: { dx: 0, dy: 60 },
      occupied: [{ x1: 160, y1: 200, x2: 193, y2: 260 }, { x1: 200, y1: 190, x2: 290, y2: 232 },
        { x1: 294, y1: 190, x2: 340, y2: 270 }] });
    expect(spot.x1).toBeGreaterThan(193);
    expect(spot.x2).toBeLessThan(294);
    expect(spot.y1).toBeGreaterThan(232);
    expect(spot.y1).toBeLessThan(245);
  });
  test('两侧同时受阻时就近移入斜向空隙', () => {
    const spot = placeLegionLabel({ ...base, width: 96, preferred: { dx: 0, dy: 60 },
      occupied: [{ x1: 160, y1: 200, x2: 193, y2: 260 }, { x1: 200, y1: 190, x2: 290, y2: 221 }] });
    expect(spot).toEqual({ x1: 195, y1: 223, x2: 291, y2: 243 });
  });
  test('原位置整块被挡时优先在同侧寻找附近空位', () => {
    const disc = { x: 200, y: 300, rx: 16, ry: 16 };
    const spot = placeLegionLabel({ anchor: disc, bounds, bodies: [disc], width: 80, height: 20,
      extended: true, preferred: { dx: 0, dy: -40 },
      occupied: [{ x1: 150, y1: 245, x2: 250, y2: 275 }] });
    expect(spot.y2).toBeLessThan(245);
    expect((spot.x1 + spot.x2) / 2).toBeCloseTo(200);
  });
  test('自转时保留可用的相对位置，遇到占位或节点则重新避让', () => {
    const moving = { ...base, width: 96, preferred: { dx: 0, dy: 60 } };
    const first = placeLegionLabel(moving);
    expect(first).toEqual({ x1: 192, y1: 220, x2: 288, y2: 240 });
    const next = placeLegionLabel({ ...moving, anchor: { ...anchor, x: 241 } });
    expect(next.x1).toBe(first.x1 + 1);
    const grazing = { x1: 287, y1: 221, x2: 310, y2: 239 };
    const adjusted = placeLegionLabel({ ...moving, occupied: [grazing] });
    expect(adjusted.x2).toBeLessThan(grazing.x1);
    expect(Math.hypot(adjusted.x1 - first.x1, adjusted.y1 - first.y1)).toBeLessThan(10);
    expect(placeLegionLabel({ ...moving, occupied: [first] })).not.toEqual(first);
    const body = { ...anchor, y: 230 };
    const free = placeLegionLabel({ ...moving, bodies: [...base.bodies, body] });
    expect(labelOverlapsBody(free, body)).toBe(false);
  });
  test('长部门名避开中枢和自己的盘面', () => {
    const rect = placeLegionLabel(base);
    expect(rect).not.toBeNull();
    expect(labelOverlapsBody(rect, core)).toBe(false);
    expect(labelOverlapsBody(rect, anchor)).toBe(false);
  });

  test('上一标签占位后改选另一侧，不覆盖优先标签', () => {
    const first = placeLegionLabel(base);
    const second = placeLegionLabel({ ...base, occupied: [first] });
    expect(second).not.toBeNull();
    expect(second.x2 < first.x1 || second.x1 > first.x2 || second.y2 < first.y1 || second.y1 > first.y2).toBe(true);
  });

  test('四个屏幕边缘的长名称均保留在画布内', () => {
    for (const point of [{ x: 25, y: 200 }, { x: 375, y: 200 }, { x: 200, y: 25 }, { x: 200, y: 575 }]) {
      const edge = { ...anchor, ...point };
      const rect = placeLegionLabel({ ...base, anchor: edge, bodies: [edge] });
      expect(rect).not.toBeNull();
      expect(rect.x1).toBeGreaterThanOrEqual(bounds.x1);
      expect(rect.y1).toBeGreaterThanOrEqual(bounds.y1);
      expect(rect.x2).toBeLessThanOrEqual(bounds.x2);
      expect(rect.y2).toBeLessThanOrEqual(bounds.y2);
      expect(labelOverlapsBody(rect, edge)).toBe(false);
    }
  });

  test('没有可读空间时跳过，既不越界也不强行叠字', () => {
    expect(placeLegionLabel({ ...base, occupied: [bounds] })).toBeNull();
    expect(placeLegionLabel({ ...base, width: 500 })).toBeNull();
  });

  test('椭圆角落的留白可用，不把整个外接矩形当作实心盘', () => {
    const disc = { x: 100, y: 100, rx: 40, ry: 16 };
    expect(labelOverlapsBody({ x1: 130, y1: 112, x2: 150, y2: 130 }, disc)).toBe(false);
    expect(labelOverlapsBody({ x1: 90, y1: 99, x2: 110, y2: 105 }, disc)).toBe(true);
  });

  test('超长名称换行保留每个字，emoji家庭不会被拆开', () => {
    const text = '超长部门👨‍👩‍👧‍👦名称完整展示';
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const measure = s => [...segmenter.segment(s)].length * 12;
    const lines = wrapLegionLabel(text, 60, measure);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(text);
    expect(lines.every(s => measure(s) <= 60)).toBe(true);
    expect(lines.some(s => s.includes('👨‍👩‍👧‍👦'))).toBe(true);
    expect(wrapLegionLabel('ANet', 100, measure)).toEqual(['ANet']);
  });

  test('引线只跨越留白，近距离标签不额外增加连线', () => {
    const disc = { x: 100, y: 100, rx: 20, ry: 10 };
    const line = legionLabelLeader(disc, { x1: 160, y1: 90, x2: 200, y2: 110 });
    expect(line.from).toEqual({ x: 120, y: 100 });
    expect(line.to).toEqual({ x: 160, y: 100 });
    expect(legionLabelLeader(disc, { x1: 126, y1: 90, x2: 166, y2: 110 })).toBeNull();
  });

  test('引线遇到核心标签、工具栏或成员实体时不画', () => {
    const disc = { x: 100, y: 100, rx: 20, ry: 10 };
    const label = { x1: 160, y1: 90, x2: 200, y2: 110 };
    expect(legionLabelLeader(disc, label, [{ x1: 130, y1: 95, x2: 145, y2: 105 }])).toBeNull();
    expect(legionLabelLeader(disc, label, [], [{ x: 140, y: 100, rx: 7, ry: 7 }])).toBeNull();
    expect(legionLabelLeader(disc, label, [label], [disc, { x: 140, y: 120, rx: 7, ry: 7 }])).not.toBeNull();
  });

  test('多行标签同时避开窄屏工具栏和成员实体', () => {
    const header = { x1: 12, y1: 12, x2: 388, y2: 200 };
    const person = { x: 280, y: 250, rx: 12, ry: 12 };
    const rect = placeLegionLabel({ ...base, anchor: { ...anchor, y: 270 }, width: 168, height: 34,
      occupied: [header], bodies: [core, person] });
    expect(rect).not.toBeNull();
    expect(rect.y1).toBeGreaterThan(header.y2);
    expect(labelOverlapsBody(rect, person)).toBe(false);
    expect(labelOverlapsBody(rect, core)).toBe(false);
  });

  test('盘外沿避让和引线共享实体引用，未标名的盘仍挡住文字', () => {
    const axes = departmentDisc(24);
    const disc = { x: 100, y: 100, rx: axes.rx + 2, ry: axes.ry + 2 };
    const label = { x1: 210, y1: 90, x2: 270, y2: 110 };
    const leader = legionLabelLeader(disc, label, [label], [disc]);
    expect(leader).not.toBeNull();
    expect(leader.from.x).toBeCloseTo(disc.x + disc.rx);
    expect(leader.from.y).toBe(100);
    const unlabeled = { x: 200, y: 180, ...departmentDisc(30) };
    const placed = placeLegionLabel({ anchor: disc, width: 180, height: 34, bounds,
      occupied: [], bodies: [disc, unlabeled] });
    expect(placed).not.toBeNull();
    expect(labelOverlapsBody(placed, unlabeled)).toBe(false);
    expect(labelOverlapsBody(placed, disc)).toBe(false);
  });
});
