/**
 * Pure multi-layout geometry & safe-viewport framing engine for `/` TopoGraph (#6465 / GH #116).
 *
 * Hard zero-overlap invariants across `ring`, `grid`, and `tree` at real fleet scale (30..500+ nodes):
 *   1. Node circles never overlap other node circles (nor the central hub in `ring` mode).
 *   2. Node labels never overlap other node labels, other node circles, or group-box header labels.
 *   3. Group / swimlane boxes never overlap each other and cleanly enclose their members + labels.
 *   4. `computeTopoFitView` frames the full content bounding box strictly clear of all fixed SVG/HTML
 *      overlay panels (`top-left`, `legend`, `watermark`, `chrome-strip`, `minimap`) without clipping.
 */

export type TopoLayoutMode = 'ring' | 'grid' | 'tree';

export interface TopoPoint {
  x: number;
  y: number;
}

export interface TopoRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TopoViewTransform {
  zoom: number;
  x: number;
  y: number;
}

export interface TopoSessionInput {
  alias: string;
  status?: string | null;
  runtime?: string | null;
}

export interface TopoGroupBox {
  key: string;
  isOrphan: boolean;
  count: number;
  statuses: { working: number; idle: number; offline: number };
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TopoTreeConnectorLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TopoTreeLayout {
  lines: TopoTreeConnectorLine[];
  synthLabels: { x: number; y: number; label: string }[];
  synthRoot: boolean;
}

export interface TopoNodeGeometry {
  alias: string;
  isOnline: boolean;
  cx: number;
  cy: number;
  /** Main avatar circle radius (`round((isOnline ? 26 : 18) * nodeScale)`). */
  radius: number;
  /** Conservative outer visual radius covering stroke + corner runtime/unread badges. */
  outerRadius: number;
  /** World-space bounding box of the rendered label below the node. */
  labelBox: TopoRect;
}

export interface TopoFixedPanel extends TopoRect {
  id: string;
  /** True for overlays like the minimap that only mount when `view` is non-default. */
  onlyWhenTransformed: boolean;
}

export interface TopoLayoutResult<T extends TopoSessionInput = TopoSessionInput> {
  onlineNodes: T[];
  offlineNodes: T[];
  nodePositions: Record<string, TopoPoint>;
  groupKeys: Record<string, string>;
  groupBoxes: TopoGroupBox[];
  gridContentBottom: number;
  treeConnectors: TopoTreeLayout;
  treeContentBox: TopoRect | null;
  /** Full world-space bounding box of all rendered geometry (nodes, labels, boxes, hub/rings). */
  contentBox: TopoRect;
  /** Active online concentric ring radii (populated in `ring` layout, empty otherwise). */
  tierRadii: number[];
  /** Active offline concentric ring radii (populated in `ring` layout, empty otherwise). */
  offlineTierRadii: number[];
  /** Exact per-node geometry for framing checks and zero-overlap regression tests. */
  nodeGeometries: TopoNodeGeometry[];
  /** Exact group-box header label hitboxes (`[box.x+6, box.y+2, min(box.w-12, 160), 18]`). */
  groupLabelBoxes: Array<{ key: string; rect: TopoRect }>;
}

export const TOPO_VIEWBOX_W = 1000;
export const TOPO_VIEWBOX_H = 680;
export const TOPO_HUB_CX = 500;
export const TOPO_HUB_CY = 330;
export const TOPO_HUB_OUTER_R = 32;

/**
 * Fixed overlay surfaces rendered outside `<g data-topo-viewport>` in `1000×680` SVG coordinates.
 */
export const TOPO_FIXED_PANELS: readonly TopoFixedPanel[] = [
  { id: 'top-left-chrome', x: 12, y: 12, w: 238, h: 96, onlyWhenTransformed: false },
  { id: 'legend', x: 756, y: 12, w: 232, h: 96, onlyWhenTransformed: false },
  { id: 'watermark', x: 12, y: 652, w: 112, h: 26, onlyWhenTransformed: false },
  { id: 'chrome-strip', x: 560, y: 628, w: 428, h: 48, onlyWhenTransformed: false },
  { id: 'minimap', x: 852, y: 532, w: 136, h: 96, onlyWhenTransformed: true },
] as const;

/**
 * Central safe framing stage `[24..844, 114..622]` inside `1000×680`:
 * strictly disjoint from every panel in `TOPO_FIXED_PANELS` (including minimap & legend).
 */
export const TOPO_SAFE_STAGE: Readonly<TopoRect> = {
  x: 24,
  y: 114,
  w: 820,
  h: 508,
};

function commonPrefix(a: string, b: string): string {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return a.slice(0, i);
}

/**
 * Group nodes by shared ≥2-char alias prefix via union-find over sorted adjacent aliases.
 * Singletons map to their own alias.
 */
export function computeTopoGroups(sessions: readonly { alias: string }[]): Record<string, string> {
  const n = sessions.length;
  const parent = sessions.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const order = sessions
    .map((_, i) => i)
    .sort((a, b) => sessions[a].alias.localeCompare(sessions[b].alias));
  for (let k = 0; k + 1 < order.length; k++) {
    if (commonPrefix(sessions[order[k]].alias, sessions[order[k + 1]].alias).length >= 2) {
      union(order[k], order[k + 1]);
    }
  }

  const comps: Record<number, number[]> = {};
  for (let i = 0; i < n; i++) (comps[find(i)] ||= []).push(i);
  const keys: Record<string, string> = {};
  for (const members of Object.values(comps)) {
    let label: string;
    if (members.length === 1) {
      label = sessions[members[0]].alias;
    } else {
      label = members.map(i => sessions[i].alias).reduce((a, b) => commonPrefix(a, b));
      if (label.length < 2) label = sessions[members[0]].alias;
    }
    for (const i of members) keys[sessions[i].alias] = label;
  }
  return keys;
}

function truncateAlias(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Exact conservative world-space bounding box of a node's rendered label in `TopoGraph.tsx`.
 */
export function estimateTopoNodeLabelBox(
  alias: string,
  pos: TopoPoint,
  radius: number,
  nodeScale: number,
  denseLayout: boolean,
): TopoRect {
  const isSmall = nodeScale < 0.8;
  if (!denseLayout) {
    const cardW = isSmall ? 88 : 100;
    const cardH = isSmall ? 36 : 42;
    const cardTopY = isSmall ? -12 : -14;
    const dropY = isSmall ? 18 : 22;
    return {
      x: pos.x - cardW / 2,
      y: pos.y + radius + dropY + cardTopY,
      w: cardW,
      h: cardH,
    };
  }
  const denseFs = isSmall ? 9 : 10;
  const denseDrop = isSmall ? 12 : 14;
  const shown = truncateAlias(alias, isSmall ? 9 : 10);
  let textW = 0;
  for (const ch of shown) {
    textW += (ch.codePointAt(0) ?? 0) > 0xff ? denseFs * 1.02 : denseFs * 0.64;
  }
  // +6 px accounts for strokeWidth="3" paint-order halo (3 px each side)
  const w = Math.max(24, Math.ceil(textW + 6));
  const h = denseFs + 4;
  return {
    x: pos.x - w / 2,
    y: pos.y + radius + denseDrop - denseFs + 1,
    w,
    h,
  };
}

export function topoRectsOverlap(a: TopoRect, b: TopoRect, gap = 0): boolean {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  );
}

export function topoRectHitsCircle(rect: TopoRect, cx: number, cy: number, r: number, gap = 0): boolean {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  return Math.hypot(nx - cx, ny - cy) < r + gap;
}

function horseshoePolarPoint(index: number, total: number, radius: number, rotateBy = 0): TopoPoint {
  const spread = total <= 2 ? Math.PI : Math.PI * 1.78;
  const start = -Math.PI / 2 - spread / 2;
  const angle = total <= 1 ? -Math.PI / 2 : start + (spread * index) / (total - 1) + rotateBy;
  return {
    x: TOPO_HUB_CX + radius * Math.cos(angle),
    y: TOPO_HUB_CY + radius * Math.sin(angle),
  };
}

function fullRingPolarPoint(index: number, total: number, radius: number, rotateBy = 0): TopoPoint {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(1, total) + rotateBy;
  return {
    x: TOPO_HUB_CX + radius * Math.cos(angle),
    y: TOPO_HUB_CY + radius * Math.sin(angle),
  };
}

/**
 * Maximum number of nodes that can sit evenly around a full `2π` ring of `radius`
 * while keeping pairwise Euclidean chord distance `>= minChord`.
 */
function ringChordCapacity(radius: number, minChord: number): number {
  if (2 * radius <= minChord) return 1;
  const halfAngle = Math.asin(Math.min(0.999, minChord / (2 * radius)));
  return Math.max(1, Math.floor(Math.PI / halfAngle));
}

/**
 * Pack an ordered list of nodes onto concentric full `2π` rings starting at `startRadius`
 * with radial step `radialStep` and minimum pairwise chord `minChord`.
 */
function placeConcentricRings<T extends TopoSessionInput>(
  items: readonly T[],
  startRadius: number,
  radialStep: number,
  minChord: number,
  positions: Record<string, TopoPoint>,
  ringOffsetIndex = 0,
): { radii: number[]; nextRadius: number } {
  const radii: number[] = [];
  let cursor = 0;
  let r = startRadius;
  let ringIdx = ringOffsetIndex;
  while (cursor < items.length) {
    const cap = ringChordCapacity(r, minChord);
    const slice = items.slice(cursor, cursor + cap);
    const count = slice.length;
    const stepAngle = (2 * Math.PI) / Math.max(1, count);
    const rotate = ringIdx % 2 === 1 ? stepAngle * 0.5 : 0;
    slice.forEach((s, i) => {
      positions[s.alias] = fullRingPolarPoint(i, count, r, rotate);
    });
    radii.push(r);
    cursor += count;
    r += radialStep;
    ringIdx++;
  }
  return { radii, nextRadius: r };
}

export function computeTopoLayout<T extends TopoSessionInput>(input: {
  online: readonly T[];
  offline: readonly T[];
  layout: TopoLayoutMode;
  nodeScale: number;
  isOnlineSession?: (s: T) => boolean;
}): TopoLayoutResult<T> {
  const byAlias = (a: T, b: T) => a.alias.localeCompare(b.alias);
  const online = [...input.online].sort(byAlias);
  const offline = [...input.offline].sort(byAlias);
  const all = [...online, ...offline];
  const onlineSet = new Set(online.map(s => s.alias));
  const isOn = (s: T) => (input.isOnlineSession ? input.isOnlineSession(s) : onlineSet.has(s.alias));

  const nodeScale = input.nodeScale;
  const isSmall = nodeScale < 0.8;
  const onlineR = Math.round(26 * nodeScale);
  const offlineR = Math.round(18 * nodeScale);
  const denseLayout = all.length > 16;
  const denseFs = isSmall ? 9 : 10;
  const denseDrop = isSmall ? 12 : 14;
  // Maximum rendered label width (10 CJK chars + 3px halo in dense mode, or 100px card in sparse mode)
  const maxLabelW = denseLayout
    ? Math.ceil((isSmall ? 9 : 10) * denseFs * 1.02 + 6)
    : isSmall ? 88 : 100;
  const labelBottomExt = denseLayout
    ? onlineR + denseDrop + 6
    : onlineR + (isSmall ? 18 - 12 + 36 : 22 - 14 + 42) + 6;

  const groupKeys = computeTopoGroups(all);
  const positions: Record<string, TopoPoint> = {};
  let groupBoxes: TopoGroupBox[] = [];
  let gridContentBottom = 0;
  let treeConnectors: TopoTreeLayout = { lines: [], synthLabels: [], synthRoot: false };
  let treeContentBox: TopoRect | null = null;
  let tierRadii: number[] = [];
  let offlineTierRadii: number[] = [];

  const tally = (members: readonly T[]) => {
    let w = 0;
    let i = 0;
    let o = 0;
    for (const s of members) {
      const on = isOn(s);
      if (s.status === 'working') w++;
      else if (on) i++;
      else o++;
    }
    return { working: w, idle: i, offline: o };
  };

  if (input.layout === 'grid') {
    const cols =
      all.length <= 12
        ? Math.max(1, Math.ceil(Math.sqrt(Math.max(1, all.length))))
        : Math.max(1, Math.ceil(Math.sqrt(all.length * 1.35)));
    // Dynamic column pitch ensures adjacent circles AND labels never collide at any N (30..500+)
    const minCellW = Math.max(2 * onlineR + 24, maxLabelW + 10);
    const cellW = cols * minCellW < 700 ? Math.min(180, 700 / cols) : minCellW;
    const gridW = cols * cellW;
    const gx0 = TOPO_HUB_CX - gridW / 2;
    const gy0 = 126;

    const runs: { key: string; members: T[] }[] = [];
    for (const s of all) {
      const gk = groupKeys[s.alias];
      const last = runs[runs.length - 1];
      if (last && last.key === gk) last.members.push(s);
      else runs.push({ key: gk, members: [s] });
    }

    type Band = { members: T[]; isOrphan: boolean };
    const bands: Band[] = [];
    const orphanMembers: T[] = [];
    for (const run of runs) {
      if (run.members.length >= 2) {
        bands.push({ members: run.members, isOrphan: false });
      } else {
        orphanMembers.push(...run.members);
      }
    }
    if (orphanMembers.length > 0) {
      bands.push({ members: orphanMembers, isOrphan: true });
    }

    // Header tint rect spans [box.y + 2 .. box.y + 20]; GROUP_TOP places top node circle >= 6px below it.
    const GROUP_TOP = onlineR + 28;
    const GROUP_BOTTOM = labelBottomExt + 10;
    const GROUP_SIDE = Math.max(onlineR + 14, Math.ceil(maxLabelW / 2) + 8);
    const ROW_STEP = labelBottomExt + onlineR + 16;
    const BAND_GAP = 16;

    // Place small teams side by side. Reserving a full row for every
    // two-person group forced auto-fit to shrink the entire graph.
    const left = gx0 + cellW / 2 - GROUP_SIDE;
    const right = TOPO_HUB_CX * 2 - left;
    let boxX = left;
    let boxY = gy0;
    let rowHeight = 0;
    for (const band of bands) {
      const count = band.members.length;
      const boxW = Math.max(152, (Math.min(count, cols) - 1) * cellW + 2 * GROUP_SIDE);
      const boxH = GROUP_TOP + GROUP_BOTTOM + (Math.ceil(count / cols) - 1) * ROW_STEP;
      if (boxX > left && boxX + boxW > right) {
        boxX = left;
        boxY += rowHeight + BAND_GAP;
        rowHeight = 0;
      }
      band.members.forEach((s, idx) => {
        positions[s.alias] = {
          x: boxX + GROUP_SIDE + (idx % cols) * cellW,
          y: boxY + GROUP_TOP + Math.floor(idx / cols) * ROW_STEP,
        };
      });
      groupBoxes.push({
        key: band.isOrphan ? '其他' : groupKeys[band.members[0].alias],
        isOrphan: band.isOrphan,
        count,
        statuses: tally(band.members),
        x: boxX, y: boxY, w: boxW, h: boxH,
      });
      rowHeight = Math.max(rowHeight, boxH);
      boxX += boxW + BAND_GAP;
    }

    gridContentBottom = groupBoxes.length > 0
      ? Math.max(...groupBoxes.map(b => b.y + b.h)) + 16
      : gy0;
  } else if (input.layout === 'tree') {
    const isCommander = (a: string) => a.includes('总指挥');
    const isDeputyCmdr = (a: string) => a.includes('副指挥');
    const runtimeOf = (s: T) => (s.runtime || '').toLowerCase();
    const isCodexRt = (s: T) => runtimeOf(s).includes('codex');
    const isCliRt = (s: T) => runtimeOf(s) === 'claude-code-cli';

    const commanders = all.filter(s => isCommander(s.alias));
    const deputyCommanders = all.filter(s => isDeputyCmdr(s.alias) && !isCommander(s.alias));
    const rankAliases = new Set([...commanders, ...deputyCommanders].map(s => s.alias));

    const teamMembers: Record<string, T[]> = {};
    const orphans: T[] = [];
    for (const s of all) {
      if (rankAliases.has(s.alias)) continue;
      const gk = groupKeys[s.alias] ?? s.alias;
      (teamMembers[gk] ||= []).push(s);
    }
    const realTeams: { key: string; members: T[] }[] = [];
    for (const [key, members] of Object.entries(teamMembers)) {
      if (members.length >= 2) realTeams.push({ key, members });
      else orphans.push(...members);
    }
    realTeams.sort((a, b) => a.key.localeCompare(b.key));

    const pickLead = (members: T[]): T => {
      const forced = members.find(s => s.alias.includes('负责人'));
      if (forced) return forced;
      const cli = members.find(s => isCliRt(s));
      if (cli) return cli;
      return [...members].sort((a, b) => a.alias.localeCompare(b.alias))[0];
    };
    const teamTrees = realTeams.map(({ key, members }) => {
      const lead = pickLead(members);
      const rest = members.filter(s => s.alias !== lead.alias);
      const deputy = rest.find(s => isCodexRt(s)) ?? null;
      const others = rest
        .filter(s => !deputy || s.alias !== deputy.alias)
        .sort((a, b) => a.alias.localeCompare(b.alias));
      return { key, lead, deputy, members: others };
    });

    const cellW = Math.max(120, 2 * onlineR + 24, maxLabelW + 10);
    // Wrap oversized lanes (e.g. 未分组 at N=240/500) into balanced multi-row lanes
    const maxColsPerLane = Math.max(
      8,
      Math.min(28, Math.ceil(Math.sqrt(Math.max(1, all.length) * 1.4))),
    );
    const BOX_LABEL = 28;
    const rowTopOffset = onlineR + 6;
    const rowPitch = onlineR + labelBottomExt + 16;
    const BOX_PAD = Math.max(18, Math.ceil((cellW - maxLabelW) / 2) + 8);
    const LANE_GAP = 16;
    const CMD_W = Math.max(156, 2 * BOX_PAD + cellW);
    const CMD_GAP = 48;
    const TOP = 118;
    const LEFT = 44;
    const laneX0 = LEFT + CMD_W + CMD_GAP;

    type Lane = { key: string; isOrphan: boolean; members: T[] };
    const lanes: Lane[] = teamTrees.map(tt => ({
      key: tt.key,
      isOrphan: false,
      members: [tt.lead, ...(tt.deputy ? [tt.deputy] : []), ...tt.members],
    }));
    if (orphans.length > 0) {
      lanes.push({
        key: '未分组',
        isOrphan: true,
        members: [...orphans].sort((a, b) => a.alias.localeCompare(b.alias)),
      });
    }
    lanes.sort((a, b) => b.members.length - a.members.length || a.key.localeCompare(b.key));
    {
      const lp = lanes.map((_, i) => i);
      const lfind = (i: number): number => {
        while (lp[i] !== i) {
          lp[i] = lp[lp[i]];
          i = lp[i];
        }
        return i;
      };
      for (let i = 0; i < lanes.length; i++) {
        for (let j = i + 1; j < lanes.length; j++) {
          const a = lanes[i].key;
          const b = lanes[j].key;
          if (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a))) {
            lp[lfind(i)] = lfind(j);
          }
        }
      }
      const seenRoot = new Set<number>();
      const clustered: Lane[] = [];
      for (let i = 0; i < lanes.length; i++) {
        const root = lfind(i);
        if (seenRoot.has(root)) continue;
        seenRoot.add(root);
        for (let j = i; j < lanes.length; j++) {
          if (lfind(j) === root) clustered.push(lanes[j]);
        }
      }
      lanes.splice(0, lanes.length, ...clustered);
    }

    let curY = TOP;
    const laneBoxes = lanes.map(lane => {
      const colsUsed = Math.max(1, Math.min(maxColsPerLane, lane.members.length));
      const rowsInLane = Math.max(1, Math.ceil(lane.members.length / maxColsPerLane));
      const h = BOX_LABEL + rowTopOffset + (rowsInLane - 1) * rowPitch + labelBottomExt + 10;
      const w = Math.max(156, 2 * BOX_PAD + colsUsed * cellW);
      const y = curY;
      lane.members.forEach((s, j) => {
        const col = j % maxColsPerLane;
        const row = Math.floor(j / maxColsPerLane);
        positions[s.alias] = {
          x: laneX0 + BOX_PAD + (col + 0.5) * cellW,
          y: y + BOX_LABEL + rowTopOffset + row * rowPitch,
        };
      });
      curY += h + LANE_GAP;
      return { lane, x: laneX0, y, w, h };
    });
    const laneBlockH = laneBoxes.length > 0 ? curY - TOP - LANE_GAP : 114;
    const laneBlockBottom = TOP + laneBlockH;

    const cmdMembers: T[] = [...commanders, ...deputyCommanders];
    const cmdX = LEFT + CMD_W / 2;
    const cmdH = cmdMembers.length > 0
      ? BOX_LABEL + rowTopOffset + (cmdMembers.length - 1) * rowPitch + labelBottomExt + 10
      : 0;
    const cmdBox = cmdMembers.length > 0
      ? { x: LEFT, y: TOP + Math.max(0, (laneBlockH - cmdH) / 2), w: CMD_W, h: cmdH }
      : null;
    if (cmdBox) {
      cmdMembers.forEach((s, i) => {
        positions[s.alias] = {
          x: cmdX,
          y: cmdBox.y + BOX_LABEL + rowTopOffset + i * rowPitch,
        };
      });
    }

    const connectors: TopoTreeConnectorLine[] = [];
    if (cmdBox) {
      const cmdRight = cmdBox.x + cmdBox.w;
      const cmdMidY = cmdBox.y + cmdBox.h / 2;
      for (const lb of laneBoxes) {
        connectors.push({ x1: cmdRight, y1: cmdMidY, x2: lb.x, y2: lb.y + lb.h / 2 });
      }
    }

    groupBoxes = [
      ...(cmdBox
        ? [{
            key: commanders.length === 1 ? commanders[0].alias : '指挥中心',
            isOrphan: false,
            count: cmdMembers.length,
            statuses: tally(cmdMembers),
            x: cmdBox.x,
            y: cmdBox.y,
            w: cmdBox.w,
            h: cmdBox.h,
          }]
        : []),
      ...laneBoxes.map(lb => ({
        key: lb.lane.key,
        isOrphan: lb.lane.isOrphan,
        count: lb.lane.members.length,
        statuses: tally(lb.lane.members),
        x: lb.x,
        y: lb.y,
        w: lb.w,
        h: lb.h,
      })),
    ];

    const treeBottom = Math.max(laneBlockBottom, cmdBox ? cmdBox.y + cmdBox.h : TOP + 114);
    gridContentBottom = treeBottom + 48;
    treeConnectors = { lines: connectors, synthLabels: [], synthRoot: false };
  } else {
    // Ring layout:
    // - Keep the horseshoe for a handful of connected nodes. Small mixed
    //   teams share angular slots so two offline nodes cannot force a wide
    //   empty outer ring and shrink every label.
    // - Larger fleets (N up to 500+): dynamically expand concentric 2π rings sized by
    //   strict diagonal bounding-box clearance (`hypot(boxW, boxH) + gap`) so neither
    //   node circles nor labels can ever collide on the same ring or across adjacent rings.
    const elemW = Math.max(2 * (onlineR + 3), maxLabelW);
    const elemH = (onlineR + 3) + labelBottomExt;
    const minClearDist = Math.ceil(Math.hypot(elemW, elemH) + 8);
    const startR = Math.max(155, TOPO_HUB_OUTER_R + elemH + 28);

    if (online.length <= 6 && offline.length === 0) {
      const onR = 205;
      online.forEach((s, index) => {
        positions[s.alias] = horseshoePolarPoint(index, online.length, onR);
      });
      if (online.length > 0) tierRadii = [onR];
    } else if (all.length <= 12) {
      // The shortest chord clears the full circle + label envelope.
      // Moving any subset farther from the hub only increases clearance
      // relative to that bound. Center the offline arc below the hub.
      const slots = Math.max(2, all.length);
      const inner = Math.max(startR, Math.ceil(minClearDist / (2 * Math.sin(Math.PI / slots))));
      const outer = online.length ? inner + 24 : inner;
      const rotation = offline.length ? Math.PI + (offline.length + 1) * Math.PI / slots : 0;
      online.forEach((s, i) => {
        positions[s.alias] = fullRingPolarPoint(i, slots, inner, rotation);
      });
      offline.forEach((s, i) => {
        positions[s.alias] = fullRingPolarPoint(online.length + i, slots, outer, rotation);
      });
      if (online.length) tierRadii = [inner];
      if (offline.length) offlineTierRadii = [outer];
    } else {
      const placedOnline = placeConcentricRings(online, startR, minClearDist, minClearDist, positions, 0);
      tierRadii = placedOnline.radii;
      if (offline.length > 0) {
        const offStartR = online.length > 0 ? placedOnline.nextRadius : startR;
        const placedOffline = placeConcentricRings(
          offline,
          offStartR,
          minClearDist,
          minClearDist,
          positions,
          tierRadii.length,
        );
        offlineTierRadii = placedOffline.radii;
      }
    }
  }

  // Assemble exact per-node & per-box geometry + authoritative world contentBox
  const nodeGeometries: TopoNodeGeometry[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includeRect = (r: TopoRect) => {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  };

  if (input.layout === 'ring') {
    includeRect({
      x: TOPO_HUB_CX - TOPO_HUB_OUTER_R,
      y: TOPO_HUB_CY - TOPO_HUB_OUTER_R,
      w: TOPO_HUB_OUTER_R * 2,
      h: TOPO_HUB_OUTER_R * 2,
    });
    for (const r of [...tierRadii, ...offlineTierRadii]) {
      includeRect({
        x: TOPO_HUB_CX - r,
        y: TOPO_HUB_CY - r,
        w: r * 2,
        h: r * 2,
      });
    }
  }

  for (const s of all) {
    const pos = positions[s.alias];
    if (!pos) continue;
    const on = isOn(s);
    const radius = on ? onlineR : offlineR;
    const outerRadius = radius + 3;
    const labelBox = estimateTopoNodeLabelBox(s.alias, pos, radius, nodeScale, denseLayout);
    nodeGeometries.push({
      alias: s.alias,
      isOnline: on,
      cx: pos.x,
      cy: pos.y,
      radius,
      outerRadius,
      labelBox,
    });
    includeRect({
      x: pos.x - outerRadius,
      y: pos.y - outerRadius,
      w: outerRadius * 2,
      h: outerRadius * 2,
    });
    includeRect(labelBox);
  }

  const groupLabelBoxes: Array<{ key: string; rect: TopoRect }> = [];
  for (const gb of groupBoxes) {
    includeRect(gb);
    groupLabelBoxes.push({
      key: gb.key,
      rect: {
        x: gb.x + 6,
        y: gb.y + 2,
        w: Math.max(1, Math.min(gb.w - 12, 160)),
        h: 18,
      },
    });
  }

  const pad = 12;
  const contentBox: TopoRect = Number.isFinite(minX)
    ? {
        x: minX - pad,
        y: minY - pad,
        w: Math.max(1, maxX - minX + pad * 2),
        h: Math.max(1, maxY - minY + pad * 2),
      }
    : { x: 0, y: 0, w: TOPO_VIEWBOX_W, h: TOPO_VIEWBOX_H };

  if (input.layout === 'tree') {
    treeContentBox = contentBox;
  }

  return {
    onlineNodes: online,
    offlineNodes: offline,
    nodePositions: positions,
    groupKeys,
    groupBoxes,
    gridContentBottom,
    treeConnectors,
    treeContentBox,
    contentBox,
    tierRadii,
    offlineTierRadii,
    nodeGeometries,
    groupLabelBoxes,
  };
}

/**
 * Compute an auto-fit `{ zoom, x, y }` transform for `<g data-topo-viewport>` that:
 *   1. Keeps `{ zoom: 1, x: 0, y: 0 }` when the natural layout already fits inside the
 *      `1000×680` viewBox without touching any fixed overlay panel.
 *   2. Otherwise scales & centers `contentBox` inside `TOPO_SAFE_STAGE` (`[24..844, 114..622]`),
 *      clearing all fixed corner/top/bottom panels (including legend, chrome strip & minimap)
 *      with zero clipping at any fleet scale (`N = 30 / 240 / 500+`).
 */
export function computeTopoFitView(
  layoutResult: Pick<TopoLayoutResult, 'contentBox' | 'nodeGeometries' | 'groupBoxes'>,
): TopoViewTransform {
  const { contentBox: b, nodeGeometries, groupBoxes } = layoutResult;
  if (nodeGeometries.length === 0 || b.w <= 0 || b.h <= 0) {
    return { zoom: 1, x: 0, y: 0 };
  }

  const fitsViewBoxAt1x =
    b.x >= 8 &&
    b.y >= 8 &&
    b.x + b.w <= TOPO_VIEWBOX_W - 8 &&
    b.y + b.h <= TOPO_VIEWBOX_H - 8;

  if (fitsViewBoxAt1x) {
    const basePanels = TOPO_FIXED_PANELS.filter(p => !p.onlyWhenTransformed);
    const hitsAnyPanel = basePanels.some(panel =>
      nodeGeometries.some(
        n =>
          topoRectHitsCircle(panel, n.cx, n.cy, n.outerRadius, 2) ||
          topoRectsOverlap(panel, n.labelBox, 2),
      ) || groupBoxes.some(gb => topoRectsOverlap(panel, gb, 2)),
    );
    if (!hitsAnyPanel) {
      return { zoom: 1, x: 0, y: 0 };
    }
  }

  const zoom = Math.min(1, TOPO_SAFE_STAGE.w / b.w, TOPO_SAFE_STAGE.h / b.h);
  const scaledW = b.w * zoom;
  // Center horizontally on full 1000px canvas whenever the scaled width clears both side margins & right minimap;
  // otherwise center inside TOPO_SAFE_STAGE [24..844] so wide grids/trees never collide with the minimap.
  const canCenterFullCanvas =
    TOPO_HUB_CX - scaledW / 2 >= TOPO_SAFE_STAGE.x &&
    TOPO_HUB_CX + scaledW / 2 <= TOPO_SAFE_STAGE.x + TOPO_SAFE_STAGE.w;
  const targetCx = canCenterFullCanvas
    ? TOPO_HUB_CX
    : TOPO_SAFE_STAGE.x + TOPO_SAFE_STAGE.w / 2;
  const targetCy = TOPO_SAFE_STAGE.y + TOPO_SAFE_STAGE.h / 2;

  return {
    zoom,
    x: targetCx - (b.x + b.w / 2) * zoom,
    y: targetCy - (b.y + b.h / 2) * zoom,
  };
}

/**
 * Dynamic minimum zoom floor: preserves classic `0.5` (`0.3` for `tree`) on small fleets,
 * and lowers smoothly when large fleets (`N = 240..500+`) require a wider zoom-out to fit.
 */
export function computeTopoZoomMin(layout: TopoLayoutMode, fitZoom: number): number {
  const baseFloor = layout === 'tree' ? 0.3 : 0.5;
  return Math.max(0.04, Math.min(baseFloor, fitZoom * 0.85));
}

/**
 * World coordinate envelope for the `120×82` minimap so dots and viewport rectangle
 * stay in-bounds even when `contentBox` expands beyond `1000×680`.
 */
export function computeTopoMinimapWorldBox(contentBox: TopoRect): TopoRect {
  const minX = Math.min(0, contentBox.x);
  const minY = Math.min(0, contentBox.y);
  const maxX = Math.max(TOPO_VIEWBOX_W, contentBox.x + contentBox.w);
  const maxY = Math.max(TOPO_VIEWBOX_H, contentBox.y + contentBox.h);
  return {
    x: minX,
    y: minY,
    w: Math.max(1, maxX - minX),
    h: Math.max(1, maxY - minY),
  };
}

/**
 * Project a world rect through `<g transform="translate(x, y) scale(zoom)">` into SVG screen space.
 */
export function transformTopoRect(rect: TopoRect, view: TopoViewTransform): TopoRect {
  return {
    x: view.x + rect.x * view.zoom,
    y: view.y + rect.y * view.zoom,
    w: rect.w * view.zoom,
    h: rect.h * view.zoom,
  };
}
