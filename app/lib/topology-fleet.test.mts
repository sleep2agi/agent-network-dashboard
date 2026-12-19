import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLEET_CENTER, FLEET_WIDTH, layoutFleet } from './topology-fleet.ts';

const counts = [
  [49], [200, 209, 61, 36, 1], [215, 209, 46, 36, 1],
  Array(49).fill(10).concat(17), Array(507).fill(1), Array(250).fill(2),
  [980, 19, 1],
];

for (const mode of ['grid', 'ring'] as const) {
  test(`large ${mode} fits all nodes without overlapping hit targets, rails or band titles`, () => {
    for (const sizes of counts) {
      const groups: Record<string, string> = {};
      for (const [g, n] of sizes.entries()) {
        for (let i = 0; i < n; i++) groups[`节点${g}-${i}`] = `第${g}组`;
      }
      const aliases = Object.keys(groups);
      const { positions, spacing, bands } = layoutFleet(mode, aliases, groups);
      const all = Object.values(positions);
      assert.equal(all.length, aliases.length);
      assert.deepEqual(positions, layoutFleet(mode, aliases.reverse(), groups).positions);
      assert.ok(Number.isFinite(spacing) && spacing > 0);
      const r = spacing * (mode === 'grid' ? 0.47 : 0.345);
      for (const [i, { x, y }] of all.entries()) {
        assert.ok(x - r >= 0 && x + r < FLEET_WIDTH && y - r > 0 && y + r < 656);
        if (mode === 'ring') assert.ok(Math.hypot(x - FLEET_CENTER.x, y - FLEET_CENTER.y) - r > 87);
        else {
          const band = bands.find(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h)!;
          assert.ok(x - r >= band.x + (band.w < 300 ? 80 : 118));
          assert.ok(y - r >= band.y && y + r <= band.y + band.h);
        }
        for (let j = 0; j < i; ++j) {
          assert.ok(Math.max(Math.abs(x - all[j].x), Math.abs(y - all[j].y)) >= r * 2);
        }
      }
      for (const [i, a] of bands.entries()) {
        for (const b of bands.slice(0, i)) {
          assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h - 1e-8 || b.y >= a.y + a.h - 1e-8);
        }
      }
    }
  });
}
