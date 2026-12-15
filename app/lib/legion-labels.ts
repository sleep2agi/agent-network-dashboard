/** Screen-space labels: keep text inside the stage and off visible node bodies. */
export interface LabelRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface LabelEllipse {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export function labelOverlapsBody(rect: LabelRect, body: LabelEllipse): boolean {
  const x = Math.max(rect.x1, Math.min(body.x, rect.x2));
  const y = Math.max(rect.y1, Math.min(body.y, rect.y2));
  return ((x - body.x) / body.rx) ** 2 + ((y - body.y) / body.ry) ** 2 <= 1;
}

const usualTurns = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI];
const extendedTurns = [...usualTurns, ...[1, -1, 3, -3, 5, -5, 6, -6, 7, -7].map(n => n * Math.PI / 8)];
const betweenTurns = extendedTurns.map(turn => turn + Math.PI / 16);
// Precompute the local search once. Unequal offsets also fit narrow gaps.
const steps = [3, 8, 16, 21];
const axes = steps.flatMap(s => [-s, s]);
const narrowGaps = axes.flatMap(x => axes.map(y => ({ x, y, d2: x*x + y*y })))
  .filter(p => Math.abs(p.x) !== Math.abs(p.y)).sort((a, b) => a.d2 - b.d2);
// Preserve the established layout before trying extra asymmetric positions.
const localShifts = [
  ...steps.flatMap(s => [[0, -s], [0, s], [-s, 0], [s, 0], [-s, -s], [s, -s], [-s, s], [s, s]]
    .map(([x, y]) => ({ x, y }))),
  ...narrowGaps,
];

const pixelShifts = Array.from({ length: 28 }, (_, i) => i + 1)
  .filter(s => !steps.includes(s))
  .flatMap(s => [{ x: -s, y: 0 }, { x: s, y: 0 }, { x: 0, y: -s }, { x: 0, y: s }]);

const compactShifts = [...localShifts, ...pixelShifts];

export function placeLegionLabel({ anchor, width, height, bounds, occupied, bodies, extended = false, preferred, rescueDistance, fillGaps = false, fineOffsets = false }: {
  anchor: LabelEllipse;
  width: number;
  height: number;
  bounds: LabelRect;
  occupied: LabelRect[];
  bodies: LabelEllipse[];
  extended?: boolean;
  rescueDistance?: number;
  fineOffsets?: boolean;
  fillGaps?: boolean;
  preferred?: { dx: number; dy: number };
}): LabelRect | null {
  if (width <= 0 || height <= 0 || width > bounds.x2 - bounds.x1 || height > bounds.y2 - bounds.y1) return null;
  const fits = (rect: LabelRect) => !occupied.some(p => !(rect.x2 < p.x1 || rect.x1 > p.x2 || rect.y2 < p.y1 || rect.y1 > p.y2))
    && !bodies.some(body => labelOverlapsBody(rect, body));
  // Stay with the moving disc while the previous offset is still safe.
  if (preferred) {
    const x1 = Math.max(bounds.x1, Math.min(bounds.x2 - width, anchor.x + preferred.dx - width / 2));
    const y1 = Math.max(bounds.y1, Math.min(bounds.y2 - height, anchor.y + preferred.dy - height / 2));
    const rect = { x1, y1, x2: x1 + width, y2: y1 + height };
    if (fits(rect)) return rect;
    // A grazing collision during rotation should not send a label across the ring.
    for (const { x: sx, y: sy } of fineOffsets ? compactShifts : localShifts) {
      const near = { x1: x1 + sx, y1: y1 + sy, x2: rect.x2 + sx, y2: rect.y2 + sy };
      if (near.x1 < bounds.x1 || near.y1 < bounds.y1 || near.x2 > bounds.x2 || near.y2 > bounds.y2) continue;
      if (fits(near)) return near;
    }
  }
  const dx = anchor.x - (bounds.x1 + bounds.x2) / 2;
  const dy = anchor.y - (bounds.y1 + bounds.y2) / 2;
  const angle = dx === 0 && dy === 0 ? Math.PI / 2 : Math.atan2(dy, dx);
  // Prefer the existing outward direction, then try nearby sides. Space which
  // cannot fit a readable label stays empty; the node and details remain usable.
  // After a collision, the first open slot may be on the opposite side of the ring.
  function search(turns: number[]): LabelRect | null {
    let nearest: LabelRect | null = null;
    let bestDistance = Infinity;
    for (const extra of extended ? [0, 12, 22, 34, 48, 64, 80] : [0, 12, 22, 34, 48]) {
      for (const turn of turns) {
        const ux = Math.cos(angle + turn);
        const uy = Math.sin(angle + turn);
        const bodyExtent = Math.hypot(anchor.rx * ux, anchor.ry * uy);
        const textExtent = width / 2 * Math.abs(ux) + height / 2 * Math.abs(uy);
        const offset = bodyExtent + textExtent + 6 + extra;
        const cx = Math.max(bounds.x1 + width / 2, Math.min(bounds.x2 - width / 2, anchor.x + ux * offset));
        const cy = Math.max(bounds.y1 + height / 2, Math.min(bounds.y2 - height / 2, anchor.y + uy * offset));
        const rect = { x1: cx - width / 2, y1: cy - height / 2, x2: cx + width / 2, y2: cy + height / 2 };
        const distance = preferred ? (cx - anchor.x - preferred.dx) ** 2 + (cy - anchor.y - preferred.dy) ** 2 : 0;
        if (distance >= bestDistance || !fits(rect)) continue;
        if (!preferred) return rect;
        nearest = rect;
        bestDistance = distance;
      }
    }
    return nearest;
  }
  const nearest = search(extended ? extendedTurns : usualTurns);
  // A wrapped label can have only one pixel of clearance between a disc and the edge.
  if (rescueDistance !== undefined && preferred && (!nearest || Math.hypot(
    nearest.x1 + width / 2 - anchor.x - preferred.dx, nearest.y1 + height / 2 - anchor.y - preferred.dy) > rescueDistance)) {
    const left = anchor.x + preferred.dx - width / 2;
    const top = anchor.y + preferred.dy - height / 2;
    for (const shift of pixelShifts) {
      const x1 = left + shift.x, y1 = top + shift.y;
      if (x1 < bounds.x1 || y1 < bounds.y1 || x1 + width > bounds.x2 || y1 + height > bounds.y2) continue;
      const rect = { x1, y1, x2: x1 + width, y2: y1 + height };
      if (fits(rect)) return rect;
    }
  }
  const fallback = nearest ?? (fillGaps && extended ? search(betweenTurns) : null);
  // Even a valid slot can be on the opposite side of the stage. Keep it as a
  // fallback while looking for a shorter move around the previous label.
  // On first paint or after a missed frame there is no prior offset. Search
  // around the disc itself only when both normal layouts failed.
  const origin = preferred ?? (!fallback && fillGaps ? { dx: 0, dy: 0 } : undefined);
  if (extended && origin && (fallback ? rescueDistance !== undefined : fillGaps)) {
    const limit = rescueDistance ?? Infinity;
    if (fallback && Math.hypot(fallback.x1 + width / 2 - anchor.x - origin.dx,
      fallback.y1 + height / 2 - anchor.y - origin.dy) <= limit) return fallback;
    // The disc can be far from the previous label. Walk rows around that label,
    // skipping the entire blocked interval rather than checking each pixel.
    const left = anchor.x + origin.dx - width / 2;
    const top = anchor.y + origin.dy - height / 2;
    let best: LabelRect | null = null;
    // Only widen the disc-centred last resort, never the previous-frame search.
    const radius = preferred ? 96 : 160;
    let bestSq = Math.min(radius ** 2 + 1, fallback ? Math.ceil(limit ** 2) : Infinity);
    for (let i = 0; i <= 2 * radius; i++) {
      const dy = i % 2 ? -(i + 1) / 2 : i / 2;
      if (dy * dy >= bestSq) break;
      const y1 = top + dy, y2 = y1 + height;
      if (y1 < bounds.y1 || y2 > bounds.y2) continue;
      const span = Math.floor(Math.sqrt(bestSq - 1 - dy * dy));
      const min = Math.max(-span, Math.ceil(bounds.x1 - left));
      const max = Math.min(span, Math.floor(bounds.x2 - width - left));
      for (const dir of [-1, 1]) {
        let dx = dir < 0 ? Math.min(max, 0) : Math.max(min, 0);
        while (dx >= min && dx <= max && dx*dx + dy*dy < bestSq) {
          const rect = { x1: left + dx, y1, x2: left + dx + width, y2 };
          const box = occupied.find(p => rect.x2 >= p.x1 && rect.x1 <= p.x2 && y2 >= p.y1 && y1 <= p.y2);
          if (box) {
            dx = dir < 0 ? Math.min(dx - 1, Math.ceil(box.x1 - width - left) - 1)
              : Math.max(dx + 1, Math.floor(box.x2 - left) + 1);
            continue;
          }
          const body = bodies.find(b => labelOverlapsBody(rect, b));
          if (!body) { best = rect; bestSq = dx*dx + dy*dy; break; }
          const v = Math.max(0, y1 - body.y, body.y - y2) / body.ry;
          const reach = body.rx * Math.sqrt(Math.max(0, 1 - v*v));
          dx = dir < 0 ? Math.min(dx - 1, Math.ceil(body.x - reach - width - left) - 1)
            : Math.max(dx + 1, Math.floor(body.x + reach - left) + 1);
        }
      }
    }
    return best ?? fallback;
  }
  return fallback;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Wrap complete department names, including emoji clusters, without ellipsis. */
export function wrapLegionLabel(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  if (!text || maxWidth <= 0) return [];
  if (measure(text) <= maxWidth) return [text];
  const lines: string[] = [];
  let line = '';
  for (const { segment } of graphemes.segment(text)) {
    if (line && measure(line + segment) > maxWidth) {
      lines.push(line);
      line = '';
    }
    line += segment;
  }
  if (line) lines.push(line);
  return lines;
}

const latinChar = (ch: string) => /[A-Za-z0-9]/.test(ch);

/**
 * Circle name for a department node: a boundary-aware abbreviation, not a blind slice.
 *
 * Blind slicing cut words in the middle — `ANet`→`ANe`, `TMAI`→`TMA`,
 * `无主 Agent`→`无主A` — which reads like a typo on the page's most looked-at element.
 * Rule: walk CJK/Latin runs in order and take a run **whole or not at all**, charging
 * 1.0 per CJK char and 0.6 per Latin char against a radius-dependent budget. A short
 * Latin-only run (≤4 chars, e.g. `ANet`) is always kept whole because its glyphs are
 * narrow. When even the first run cannot fit, the head is taken so the circle is
 * never blank.
 */
export function legionCircleName(label: string, budget = 3): string {
  const cleaned = Array.from((label || '').replace(/[*+\s]/g, ''));
  if (!cleaned.length || budget <= 0) return '';
  const runs: string[] = [];
  let run = '';
  let runLatin = latinChar(cleaned[0]);
  for (const ch of cleaned) {
    const latin = latinChar(ch);
    if (latin !== runLatin) {
      if (run) runs.push(run);
      run = '';
      runLatin = latin;
    }
    run += ch;
  }
  if (run) runs.push(run);

  if (runs.length === 1 && runLatin && Array.from(runs[0]).length <= 4) return runs[0];

  let out = '';
  let used = 0;
  for (const r of runs) {
    const latin = latinChar(r[0]);
    const cost = Array.from(r).length * (latin ? 0.6 : 1);
    if (used + cost <= budget) {
      out += r;
      used += cost;
      continue;
    }
    if (!out) {
      for (const ch of r) {
        const c = latinChar(ch) ? 0.6 : 1;
        if (used + c > budget) break;
        out += ch;
        used += c;
      }
    }
    break;
  }
  return out;
}

/**
 * Budget for {@link legionCircleName}. The old code hard-coded "3 chars when rx≥28,
 * else 2", which cut `未分组` down to `未分` at 1366 even though three 12px glyphs fit
 * a 50px circle. Price the budget in glyph units instead (1 CJK ≈ 1 font-size,
 * Latin ≈ 0.6), from the circle's own pixel width — the same number the renderer uses.
 */
export function legionCircleBudget(rx: number, fontSize: number): number {
  if (!(rx > 0) || !(fontSize > 0)) return 0;
  return Math.max(1, Math.min(4, (2 * rx - 6) / fontSize));
}

function segmentHitsRect(from: { x: number; y: number }, to: { x: number; y: number }, rect: LabelRect) {
  let start = 0;
  let end = 1;
  for (const [origin, delta, min, max] of [[from.x, to.x - from.x, rect.x1, rect.x2], [from.y, to.y - from.y, rect.y1, rect.y2]]) {
    if (!delta) { if (origin < min || origin > max) return false; continue; }
    const a = (min - origin) / delta;
    const b = (max - origin) / delta;
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
    if (start > end) return false;
  }
  return true;
}

/** Only displaced labels need a short leader; omit it if the route is blocked. */
export function legionLabelLeader(anchor: LabelEllipse, rect: LabelRect, occupied: LabelRect[] = [], bodies: LabelEllipse[] = []) {
  const cx = (rect.x1 + rect.x2) / 2;
  const cy = (rect.y1 + rect.y2) / 2;
  const dx = cx - anchor.x;
  const dy = cy - anchor.y;
  if (!dx && !dy) return null;
  const bodyT = 1 / Math.hypot(dx / anchor.rx, dy / anchor.ry);
  const textT = Math.min(dx ? (rect.x2 - rect.x1) / 2 / Math.abs(dx) : Infinity, dy ? (rect.y2 - rect.y1) / 2 / Math.abs(dy) : Infinity);
  const from = { x: anchor.x + dx * bodyT, y: anchor.y + dy * bodyT };
  const to = { x: cx - dx * textT, y: cy - dy * textT };
  if (bodyT >= 1 - textT || Math.hypot(to.x - from.x, to.y - from.y) <= 12) return null;
  if (occupied.some(p => p !== rect && segmentHitsRect(from, to, p))) return null;
  if (bodies.some(body => {
    if (body === anchor) return false;
    const x = (from.x - body.x) / body.rx;
    const y = (from.y - body.y) / body.ry;
    const vx = (to.x - from.x) / body.rx;
    const vy = (to.y - from.y) / body.ry;
    const t = Math.max(0, Math.min(1, -(x * vx + y * vy) / (vx * vx + vy * vy)));
    return (x + t * vx) ** 2 + (y + t * vy) ** 2 <= 1;
  })) return null;
  return { from, to };
}
