// Geometry is in TopoGraph's 1000 × 680 viewBox. Leave a fixed rail for the
// legend, keyboard search and minimap so the fitted graph cannot cover them.
export const FLEET_WIDTH = 744;
export const FLEET_THRESHOLD = 48;
export const FLEET_CENTER = { x: 372, y: 334 };

type Point = { x: number; y: number };
interface Band extends Point {
  key: string | null;
  w: number;
  h: number;
  count: number;
}
export interface FleetLayout {
  positions: Record<string, Point>;
  rings: number[];
  bands: Band[];
  spacing: number;
}

export function layoutFleet(
  mode: 'grid' | 'ring',
  aliases: readonly string[],
  groups: Record<string, string>,
): FleetLayout {
  const positions: Record<string, Point> = Object.create(null);
  const rings: number[] = [];
  const bands: Band[] = [];
  const count = aliases.length;
  if (!count) return { positions, rings, bands, spacing: 0 };

  // Sort independently of live activity. A heartbeat or status change should
  // recolour a dot, never move the user's target to a different orbit.
  const names = [...aliases].sort((a, b) => a.localeCompare(b));
  if (mode === 'ring') {
    const tracks = Math.max(2, Math.round(Math.sqrt(count / 11)));
    const step = 184 / (tracks - 1);
    for (let i = 0; i < tracks; ++i) rings.push(112 + step * i);
    const weight = rings.reduce((sum, r) => sum + r, 0);
    let used = 0, index = 0, spacing = Math.min(step, 46);
    for (const [i, radius] of rings.entries()) {
      // Cumulative rounding keeps the final total exact without piling a
      // remainder onto the last orbit. Bound hit areas by the shortest chord.
      used += radius;
      const length = Math.round(used * count / weight) - index;
      if (length > 1) spacing = Math.min(spacing, 2 * radius * Math.sin(Math.PI / length));
      for (let j = 0; j < length; j++) {
        const angle = (j + (i % 2) / 2) * 2 * Math.PI / length - Math.PI / 2;
        positions[names[index++]] = {
          x: FLEET_CENTER.x + radius * Math.cos(angle),
          y: FLEET_CENTER.y + radius * Math.sin(angle),
        };
      }
    }
    return { positions, bands, rings, spacing };
  }

  const byGroup = new Map<string, string[]>();
  for (const alias of names) {
    const key = groups[alias] ?? alias;
    const bucket = byGroup.get(key) ?? [];
    bucket.push(alias);
    byGroup.set(key, bucket);
  }
  const grouped: [string | null, string[]][] = [];
  const other: string[] = [];
  for (const [key, members] of byGroup) {
    if (members.length > 1) grouped.push([key, members]);
    else other.push(members[0]);
  }
  grouped.sort((a, b) => b[1].length - a[1].length);
  if (other.length) grouped.push([null, other]);

  // Long groups wrap. When there are many small groups, split the width
  // into parallel columns, placing the next largest band in the shorter one.
  const columns = Math.min(4, Math.ceil(grouped.length / 26));
  const w = (FLEET_WIDTH - 40 - (columns - 1) * 12) / columns;
  const labelW = columns <= 2 ? 120 : 82;
  const usable = w - labelW - 12;
  const height = 572;
  let best = 0, bestScore = 0;
  let grid: { column: number; row: number; lines: number }[] = [];
  let slots = 1, lineH = 1;
  const maxSlots = Math.min(count, Math.ceil(Math.sqrt(count * usable / height) * 3) + 4);
  for (let k = 1; k <= maxSlots; ++k) {
    const lengths = Array<number>(columns).fill(0);
    const trial = grouped.map(([, members]) => {
      const row = Math.min(...lengths);
      const column = lengths.indexOf(row);
      const lines = Math.ceil(members.length / k);
      lengths[column] += lines;
      return { column, row, lines };
    });
    const dy = height / Math.max(...lengths);
    // Prefer a single line over wrapping a team merely to gain a slightly wider dot.
    const pitch = Math.min(usable / k, dy * 0.80, 46);
    const capacity = lengths.reduce((total, rows) => total + rows * k, 0);
    const score = pitch * (0.78 + 0.22 * count / capacity);
    if (score > bestScore) {
      bestScore = score;
      best = pitch;
      slots = k;
      lineH = dy;
      grid = trial;
    }
  }
  grouped.forEach(([key, members], i) => {
    const { column, row, lines } = grid[i];
    const x = 20 + column * (w + 12);
    const y = 62 + row * lineH;
    bands.push({ key, x, y, w, h: lines * lineH, count: members.length });
    members.forEach((name, j) => {
      positions[name] = {
        x: x + labelW + (j % slots + 0.5) * best,
        y: y + (Math.floor(j / slots) + 0.5) * lineH,
      };
    });
  });
  return { positions, bands, rings, spacing: best };
}
