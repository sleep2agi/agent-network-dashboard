// #6425 — Studio v4 Unified Observatory Engine (Dashboard Convergence):
//   1. Organic Continuous Galactic Starfield (dual-spiral galactic stream + global relaxation;
//      homologous low-saturation starlight + far-field cosmetic stardust + cross-dept live comet arcs).
//   2. Unwavering Baselines: 0 heavy nebula blobs, 0 orbital rings, 0 ellipse discs, strict fixed
//      grade radii (D4 > D3 > D2 > D1; all D1 100% uniform), silent planets 0 spoke lines.
//   3. Restrained Single-Galaxy Hover (admin final convergence: "其他不用highlight" — hover highlights
//      ONLY the single hovered star-system itself + float summary card; 0 cross-highlight of subtrees,
//      parent domains, or cross-dept arcs, and 0 heavy background dimming contrast).
//   4. Click 450ms Cubic Ease-Out Fly-In + Continuous 3-Stage Semantic Zoom (Out -> Mid -> In) + Dept Drawer.

import type { Card, Task } from './model';
import type { Exchange } from './star-data';
import type { LiveFlow, StarFilter, StarNode } from './star-map';

export const PANORAMA_3D_PITCH_MIN_RAD = -0.50;
export const PANORAMA_3D_PITCH_MAX_RAD = 0.80;
export const PANORAMA_3D_ZOOM_MIN = 0.72;
export const PANORAMA_3D_ZOOM_MAX = 3.20;
export const PANORAMA_3D_MAX_ARCS = 10;
export const PANORAMA_UNGROUPED_ID = 'ungrouped';
export const PANORAMA_UNKNOWN_ID = 'unknown';

export type PanoramaSemanticZoomStage = 'out' | 'mid' | 'in';
export type PanoramaHomologousTint = 'ice' | 'champagne' | 'periwinkle';
export type PanoramaStarStatus = 'working' | 'online' | 'idle' | 'fault' | 'offline';
export type PanoramaTeamTier = 'primary' | 'secondary' | 'ungrouped' | 'micro';

/** Strict fixed star radii by organization grade — ZERO random size variance! */
export const PANORAMA_GRADE_RADIUS: Readonly<Record<1 | 2 | 3 | 4, number>> = Object.freeze({
  4: 6.0,  // D4: Level-1 Commander Super-Star
  3: 4.2,  // D3: Level-2 Star-System Sun
  2: 2.85, // D2: Level-3 Squad Lead / Core Star
  1: 1.95, // D1: Standard Digital Employee (100% uniform across every D1 employee!)
});

export interface StudioDepartmentRow {
  id: string;
  name: string;
  parent_id?: string | null;
  leader_user_id?: string;
  sort?: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Panorama3DCamera {
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
  focusTeamId?: string | null;
}

export const PANORAMA_3D_HOME_CAMERA: Panorama3DCamera = Object.freeze({
  yaw: 0.0,
  pitch: 0.04,
  zoom: 1.0,
  panX: 0,
  panY: 0,
  focusTeamId: null,
});

export interface PanoramaAmbientDust {
  x: number;
  y: number;
  z: number;
  r: number;
  alpha: number;
}

export interface Panorama3DDomainInfo {
  id: string;
  name: string;
  count: number;
  workingCount: number;
  faultCount: number;
  tint: PanoramaHomologousTint;
  commanderNodeId: string | null;
  commanderPos: Vec3;
  coreTeamId: string | null;
  teamIds: string[];
}

export interface Panorama3DTeamNode {
  id: string;
  name: string;
  cleanName: string;
  displayCount: number;
  displayLabel: string;
  parentId: string | null;
  parentName: string | null;
  parentTeamId: string | null;
  parentTeamName: string | null;
  domainId: string | null;
  domainTint: PanoramaHomologousTint;
  drillDeptId: string | null;
  orgLevel: 1 | 2 | 3;
  isDomainCore: boolean;
  count: number;
  subtreeCount: number;
  onlineCount: number;
  workingCount: number;
  faultCount: number;
  l3SubGroupCount: number;
  childTeamIds: string[];
  subtreeTeamIds: string[];
  subtreeNodeIds: string[];
  tier: PanoramaTeamTier;
  isUngrouped: boolean;
  rank: number;
  pos: Vec3;
  clusterRadius: number;
  commanderNodeId: string | null;
  commanderName: string;
  commanderGrade: 'D4' | 'D3' | 'D2' | 'D1';
  sectorStart: number;
  sectorEnd: number;
  memberNodeIds: string[];
}

export interface Panorama3DStar {
  node: StarNode;
  nodeId: string;
  alias: string;
  displayName: string;
  teamId: string;
  teamName: string;
  domainId: string | null;
  domainTint: PanoramaHomologousTint;
  orgLevel: 1 | 2 | 3 | 0;
  isUngrouped: boolean;
  visualStatus: PanoramaStarStatus;
  reportedOnline: boolean;
  pos: Vec3;
  localOffset: Vec3;
  /** Strictly fixed by gradeRank via PANORAMA_GRADE_RADIUS (ZERO random variance!). */
  baseRadius: number;
  edgeFade: number;
  gradeRank: 1 | 2 | 3 | 4;
  gradeLabel: 'D4' | 'D3' | 'D2' | 'D1';
  isSunAnchor: boolean;
  isInteracting: boolean;
  interactionKind: 'dispatch' | 'delivery' | null;
}

export interface Panorama3DHierarchyEdge {
  fromNodeId: string;
  toNodeId: string;
  fromTeamId: string;
  toTeamId: string;
  domainId: string | null;
  kind: 'cmd-l1-l2' | 'cmd-l2-l3';
  curveSign: number;
}

export interface Panorama3DSunPlanetLink {
  id: string;
  sunNodeId: string;
  planetNodeId: string;
  teamId: string;
  kind: 'dispatch' | 'delivery';
  phaseOffset: number;
  curveSign: number;
}

export interface Panorama3DFlowEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  fromTeamId: string;
  toTeamId: string;
  kind: 'dispatch' | 'delivery';
  label: string;
  score: number;
}

export interface Panorama3DScene {
  networkId: string;
  domains: Panorama3DDomainInfo[];
  teams: Panorama3DTeamNode[];
  stars: Panorama3DStar[];
  ambientDust: PanoramaAmbientDust[];
  hierarchyEdges: Panorama3DHierarchyEdge[];
  sunPlanetLinks: Panorama3DSunPlanetLink[];
  flows: Panorama3DFlowEdge[];
  ungroupedCount: number;
  unknownCount: number;
  ungroupedLabel: string;
  totalCount: number;
  stats: { total: number; working: number; online: number; idle: number; fault: number; offline: number };
}

export interface ProjectedAmbientDust3D {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

export interface ProjectedDomainHeader3D {
  domain: Panorama3DDomainInfo;
  sunX: number;
  sunY: number;
  labelX: number;
  labelY: number;
  atmoX: number;
  atmoY: number;
  atmoR: number;
}

export interface ProjectedTeamCluster3D {
  team: Panorama3DTeamNode;
  x: number;
  y: number;
  r: number;
  depth: number;
  depthNorm: number;
  labelX: number;
  labelY: number;
  showLabel: boolean;
}

export interface ProjectedStar3D {
  star: Panorama3DStar;
  x: number;
  y: number;
  r: number;
  depth: number;
  depthNorm: number;
  alpha: number;
}

export interface ProjectedHierarchyEdge3D {
  fromNodeId: string;
  toNodeId: string;
  fromTeamId: string;
  toTeamId: string;
  domainId: string | null;
  kind: 'cmd-l1-l2' | 'cmd-l2-l3';
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  alpha: number;
}

export interface ProjectedSunPlanetLink3D {
  id: string;
  sunNodeId: string;
  planetNodeId: string;
  teamId: string;
  kind: 'dispatch' | 'delivery';
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  pulseX: number;
  pulseY: number;
}

export interface ProjectedArc3D {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  fromTeamId: string;
  toTeamId: string;
  kind: 'dispatch' | 'delivery';
  label: string;
  points: Array<{ x: number; y: number }>;
  pathD: string;
  headX: number;
  headY: number;
  headAngle: number;
  tailPoints: Array<{ x: number; y: number }>;
}

export interface ProjectedMemberLabel3D {
  nodeId: string;
  teamId: string;
  nameText: string;
  badgeText: string;
  taskChip: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: number;
  status: PanoramaStarStatus;
  gradeRank: 1 | 2 | 3 | 4;
}

export interface ProjectedPanorama3DFrame {
  width: number;
  height: number;
  camera: Panorama3DCamera;
  zoomStage: PanoramaSemanticZoomStage;
  lodT: number;
  focusTeamId: string | null;
  focusedSubtreeTeamIds: ReadonlySet<string>;
  ambientDust: ProjectedAmbientDust3D[];
  domains: ProjectedDomainHeader3D[];
  teams: ProjectedTeamCluster3D[];
  stars: ProjectedStar3D[];
  hierarchyEdges: ProjectedHierarchyEdge3D[];
  sunPlanetLinks: ProjectedSunPlanetLink3D[];
  arcs: ProjectedArc3D[];
  memberLabels: ProjectedMemberLabel3D[];
  ungroupedCaption: { nameText: string; countText: string; x: number; y: number } | null;
  stageCenter: { x: number; y: number };
  stats: Panorama3DScene['stats'];
}

export type Panorama3DHitResult =
  | { kind: 'team'; team: ProjectedTeamCluster3D }
  | { kind: 'star'; star: ProjectedStar3D }
  | null;

export interface Panorama3DFocusResult {
  active: boolean;
  isHoverOnly: boolean;
  /** Non-matched star alpha multiplier: 1.0 on hover ("其他不用highlight"), 0.20 on search/filter. */
  nonMatchDim: number;
  highlightedNodeIds: ReadonlySet<string>;
  highlightedTeamIds: ReadonlySet<string>;
  calloutNodeIds: readonly string[];
  primaryMatchStar: Panorama3DStar | null;
  matchedCount: number;
}

export interface PanoramaClusterTaskItem {
  id: string;
  code: string;
  title: string;
  progressPct: number;
  ownerLabel: string;
  ownerNodeId: string;
}

export interface PanoramaClusterFlowItem {
  id: string;
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  isDelivery: boolean;
  preview: string;
}

export interface PanoramaClusterSummary {
  team: Panorama3DTeamNode;
  anchorX: number;
  anchorY: number;
  clusterR: number;
  orgLevel: 1 | 2 | 3;
  displayName: string;
  parentDisplayName: string | null;
  commanderName: string;
  commanderGrade: 'D4' | 'D3' | 'D2' | 'D1';
  commanderStar: Panorama3DStar | null;
  totalCount: number;
  onlineCount: number;
  workingCount: number;
  faultCount: number;
  l3SubGroupCount: number;
  subTeams: Panorama3DTeamNode[];
  activeTasks: PanoramaClusterTaskItem[];
  liveFlows: PanoramaClusterFlowItem[];
  members: Panorama3DStar[];
}

interface Camera3D {
  yaw: number;
  pitch: number;
  dist: number;
  focal: number;
  cx: number;
  cy: number;
}

function projectPoint3D(
  p: Vec3,
  cam: Camera3D,
  size: { width: number; height: number },
): { x: number; y: number; depth: number } | null {
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const y2 = p.y * cp - z1 * sp;
  const z2 = p.y * sp + z1 * cp;
  const depth = cam.dist + z2;
  if (depth <= 0.4) return null;
  const scale = cam.focal / depth;
  const sx = cam.cx + x1 * scale;
  const sy2 = cam.cy - y2 * scale;
  if (!Number.isFinite(sx) || !Number.isFinite(sy2)) return null;
  if (sx < -size.width * 1.5 || sx > size.width * 2.5 || sy2 < -size.height * 1.5 || sy2 > size.height * 2.5) {
    return null;
  }
  return { x: sx, y: sy2, depth };
}

export function clampPanorama3DCamera(cam: Panorama3DCamera): Panorama3DCamera {
  let yaw = Number.isFinite(cam.yaw) ? cam.yaw : PANORAMA_3D_HOME_CAMERA.yaw;
  while (yaw > Math.PI) yaw -= Math.PI * 2;
  while (yaw < -Math.PI) yaw += Math.PI * 2;
  const pitch = Math.max(
    PANORAMA_3D_PITCH_MIN_RAD,
    Math.min(PANORAMA_3D_PITCH_MAX_RAD, Number.isFinite(cam.pitch) ? cam.pitch : PANORAMA_3D_HOME_CAMERA.pitch),
  );
  const zoom = Math.max(
    PANORAMA_3D_ZOOM_MIN,
    Math.min(PANORAMA_3D_ZOOM_MAX, Number.isFinite(cam.zoom) ? cam.zoom : 1),
  );
  const panLimX = 520 * Math.max(1, zoom * 0.85);
  const panLimY = 380 * Math.max(1, zoom * 0.85);
  const panX = Number.isFinite(cam.panX) ? Math.max(-panLimX, Math.min(panLimX, cam.panX)) : 0;
  const panY = Number.isFinite(cam.panY) ? Math.max(-panLimY, Math.min(panLimY, cam.panY)) : 0;
  const focusTeamId = zoom <= 1.10 ? null : (cam.focusTeamId?.trim() || null);
  return { yaw, pitch, zoom, panX, panY, focusTeamId };
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hashUnit(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967296;
}

export function parseStudioGradeRank(grade?: string | null): 0 | 1 | 2 | 3 | 4 {
  const m = typeof grade === 'string' ? /\bD([1-4])(?!\d)/i.exec(grade.trim()) : null;
  return m ? (Number(m[1]) as 1 | 2 | 3 | 4) : 0;
}

function resolveNodeGrade(node: StarNode): 1 | 2 | 3 | 4 {
  const parsed = parseStudioGradeRank(node.grade);
  return parsed >= 1 ? (parsed as 1 | 2 | 3 | 4) : 1;
}

/**
 * Normalize Dashboard session status into Studio v4 visual state:
 * - Hub 'idle' / 'online' / 'ready' & quiet directory stars -> 'online' (homologous starlight, 0 lines)
 * - Hub 'working' / 'busy' / 'running' -> 'working' (emerald + active filament)
 * - Hub 'blocked' / 'waiting' -> 'idle' (amber attention + active filament)
 * - Hub 'error' / 'fault' / 'failed' / 'replaced' -> 'fault' (coral alert)
 * - Explicit 'offline' / 'stopped' -> 'offline' (slate ring, 0 glow, 0 lines)
 */
export function classifyStarVisualStatus(status?: string | null): PanoramaStarStatus {
  const raw = (status ?? '').trim().toLowerCase();
  if (!raw) return 'online';
  if (/\b(working|busy|running|executing|thinking|starting)\b/.test(raw)) return 'working';
  if (/\b(blocked|waiting)\b/.test(raw)) return 'idle';
  if (/\b(error|fault|failed|replaced|crashed)\b|故障|异常|换人/.test(raw)) return 'fault';
  if (/\b(offline|stopped|disconnected)\b|离线|未上报/.test(raw)) return 'offline';
  return 'online';
}

export function isNodeReportedOnline(status?: string | null): boolean {
  const raw = (status ?? '').trim();
  if (!raw || raw === '未上报') return false;
  return !/offline|error|fault|failed|replaced|stopped|disconnected|离线|故障|换人/i.test(raw);
}

function compareNodesByGrade(a: StarNode, b: StarNode): number {
  const ga = parseStudioGradeRank(a.grade);
  const gb = parseStudioGradeRank(b.grade);
  if (gb !== ga) return gb - ga;
  const rank = (s: PanoramaStarStatus) => (s === 'working' ? 0 : s === 'idle' ? 1 : s === 'online' ? 2 : s === 'fault' ? 3 : 4);
  const sa = classifyStarVisualStatus(a.status);
  const sb = classifyStarVisualStatus(b.status);
  if (rank(sa) !== rank(sb)) return rank(sa) - rank(sb);
  return (a.alias || a.id).localeCompare(b.alias || b.id, 'zh') || a.id.localeCompare(b.id);
}

export function sanitizeTeamDisplayName(name: string): string {
  return name
    .trim()
    .replace(/团队（样板间）/, '样板间')
    .replace(/（样板间）/, '样板间')
    .replace(/系统团队$/, '')
    .replace(/团队$/, '');
}

function estimateLabelWidth(text: string, fontSize: number): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    w += text.charCodeAt(i) > 255 ? fontSize * 0.98 : fontSize * 0.58;
  }
  return w;
}

function buildCamera3D(cam: Panorama3DCamera, width: number, height: number): Camera3D {
  const w = Math.max(320, width);
  const h = Math.max(240, height);
  const focalBase = Math.min(w * 3.92, h * 6.32);
  return {
    yaw: cam.yaw,
    pitch: cam.pitch,
    dist: 12.2,
    focal: focalBase * cam.zoom,
    cx: w * 0.5 + cam.panX,
    cy: h * 0.505 + cam.panY,
  };
}

interface RawOrgBucket {
  id: string;
  name: string;
  topId: string | null;
  topName: string | null;
  topSort: number;
  parentTeamId: string | null;
  parentTeamName: string | null;
  drillDeptId: string | null;
  orgLevel: 1 | 2 | 3;
  isDomainCore: boolean;
  isUngrouped: boolean;
  isUnknown: boolean;
  members: StarNode[];
}

function resolve3LevelOrgBuckets(
  members: readonly StarNode[],
  departments: readonly StudioDepartmentRow[] | undefined,
  ungroupedLabel: string,
): RawOrgBucket[] {
  const depts = departments ?? [];
  const deptById = new Map<string, StudioDepartmentRow>(depts.map(d => [d.id, d]));

  const chainOf = (deptId: string): StudioDepartmentRow[] => {
    const chain: StudioDepartmentRow[] = [];
    let cur = deptById.get(deptId);
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      chain.unshift(cur);
      seen.add(cur.id);
      cur = cur.parent_id ? deptById.get(cur.parent_id) : undefined;
    }
    return chain;
  };

  // Detect L1 roots that have occupied child branches (via department tree OR node.team.parentId)
  const l1WithChildren = new Set<string>();
  for (const m of members) {
    const rawId = m.group?.trim();
    if (rawId && deptById.has(rawId)) {
      const ch = chainOf(rawId);
      if (ch.length >= 2) l1WithChildren.add(ch[0].id);
    } else if (m.team?.parentId) {
      l1WithChildren.add(m.team.parentId);
    }
  }

  const buckets = new Map<string, RawOrgBucket>();
  const ensureBucket = (spec: Omit<RawOrgBucket, 'members'>): RawOrgBucket => {
    const existing = buckets.get(spec.id);
    if (existing) return existing;
    const created: RawOrgBucket = { ...spec, members: [] };
    buckets.set(spec.id, created);
    return created;
  };

  for (const m of members) {
    const rawId = m.group?.trim();
    if (rawId && deptById.has(rawId)) {
      const ch = chainOf(rawId);
      const top = ch[0];
      const topSort = typeof top.sort === 'number' ? top.sort : 99;
      const topClean = top.name.trim() || top.id;

      if (ch.length === 1) {
        ensureBucket({
          id: l1WithChildren.has(top.id) ? `${top.id}:direct` : top.id,
          name: topClean,
          topId: top.id,
          topName: topClean,
          topSort,
          parentTeamId: null,
          parentTeamName: null,
          drillDeptId: top.id,
          orgLevel: 1,
          isDomainCore: true,
          isUngrouped: false,
          isUnknown: false,
        }).members.push(m);
      } else if (ch.length === 2) {
        const l2 = ch[1];
        const coreId = `${top.id}:direct`;
        ensureBucket({
          id: coreId,
          name: topClean,
          topId: top.id,
          topName: topClean,
          topSort,
          parentTeamId: null,
          parentTeamName: null,
          drillDeptId: top.id,
          orgLevel: 1,
          isDomainCore: true,
          isUngrouped: false,
          isUnknown: false,
        });
        ensureBucket({
          id: l2.id,
          name: l2.name.trim() || l2.id,
          topId: top.id,
          topName: topClean,
          topSort,
          parentTeamId: coreId,
          parentTeamName: topClean,
          drillDeptId: l2.id,
          orgLevel: 2,
          isDomainCore: false,
          isUngrouped: false,
          isUnknown: false,
        }).members.push(m);
      } else {
        const l2 = ch[1];
        const l3 = ch[2];
        const coreId = `${top.id}:direct`;
        const l2Clean = l2.name.trim() || l2.id;
        ensureBucket({
          id: coreId,
          name: topClean,
          topId: top.id,
          topName: topClean,
          topSort,
          parentTeamId: null,
          parentTeamName: null,
          drillDeptId: top.id,
          orgLevel: 1,
          isDomainCore: true,
          isUngrouped: false,
          isUnknown: false,
        });
        ensureBucket({
          id: l2.id,
          name: l2Clean,
          topId: top.id,
          topName: topClean,
          topSort,
          parentTeamId: coreId,
          parentTeamName: topClean,
          drillDeptId: l2.id,
          orgLevel: 2,
          isDomainCore: false,
          isUngrouped: false,
          isUnknown: false,
        });
        ensureBucket({
          id: l3.id,
          name: l3.name.trim() || l3.id,
          topId: top.id,
          topName: topClean,
          topSort,
          parentTeamId: l2.id,
          parentTeamName: l2Clean,
          drillDeptId: l3.id,
          orgLevel: 3,
          isDomainCore: false,
          isUngrouped: false,
          isUnknown: false,
        }).members.push(m);
      }
      continue;
    }

    // Fallback when `departments` is absent (e.g. unit tests supplying `StarNode.team` / `StarNode.path`)
    if (m.team) {
      const topSort = m.team.aggregate ? 92 : (m.team.order ?? 50);
      if (m.team.parentId || m.team.parent) {
        const topId = m.team.parentId || `top:${m.team.parent}`;
        const topName = (m.team.parent || m.team.name).trim();
        const coreId = `${topId}:direct`;
        const l2Id = m.team.id;
        const l2Name = m.team.name.trim() || l2Id;
        ensureBucket({
          id: coreId,
          name: topName,
          topId,
          topName,
          topSort,
          parentTeamId: null,
          parentTeamName: null,
          drillDeptId: topId,
          orgLevel: 1,
          isDomainCore: true,
          isUngrouped: false,
          isUnknown: false,
        });
        const pathParts = (m.path ?? '').split('/').map(s => s.trim()).filter(Boolean);
        if (pathParts.length >= 3 && m.group && m.group !== l2Id) {
          ensureBucket({
            id: l2Id,
            name: l2Name,
            topId,
            topName,
            topSort,
            parentTeamId: coreId,
            parentTeamName: topName,
            drillDeptId: l2Id,
            orgLevel: 2,
            isDomainCore: false,
            isUngrouped: false,
            isUnknown: false,
          });
          ensureBucket({
            id: m.group,
            name: m.label?.trim() || pathParts[2],
            topId,
            topName,
            topSort,
            parentTeamId: l2Id,
            parentTeamName: l2Name,
            drillDeptId: m.group,
            orgLevel: 3,
            isDomainCore: false,
            isUngrouped: false,
            isUnknown: false,
          }).members.push(m);
        } else {
          ensureBucket({
            id: l2Id,
            name: l2Name,
            topId,
            topName,
            topSort,
            parentTeamId: coreId,
            parentTeamName: topName,
            drillDeptId: l2Id,
            orgLevel: 2,
            isDomainCore: false,
            isUngrouped: false,
            isUnknown: false,
          }).members.push(m);
        }
      } else {
        const topId = m.team.id;
        const topName = m.team.name.trim() || topId;
        ensureBucket({
          id: l1WithChildren.has(topId) ? `${topId}:direct` : topId,
          name: topName,
          topId,
          topName,
          topSort,
          parentTeamId: null,
          parentTeamName: null,
          drillDeptId: topId,
          orgLevel: 1,
          isDomainCore: true,
          isUngrouped: false,
          isUnknown: false,
        }).members.push(m);
      }
      continue;
    }

    if (m.team === null) {
      ensureBucket({
        id: PANORAMA_UNGROUPED_ID,
        name: ungroupedLabel,
        topId: null,
        topName: null,
        topSort: 998,
        parentTeamId: null,
        parentTeamName: null,
        drillDeptId: null,
        orgLevel: 1,
        isDomainCore: false,
        isUngrouped: true,
        isUnknown: false,
      }).members.push(m);
    } else {
      ensureBucket({
        id: PANORAMA_UNKNOWN_ID,
        name: '归属未知',
        topId: null,
        topName: null,
        topSort: 999,
        parentTeamId: null,
        parentTeamName: null,
        drillDeptId: null,
        orgLevel: 1,
        isDomainCore: false,
        isUngrouped: true,
        isUnknown: true,
      }).members.push(m);
    }
  }

  const stableKey = (m: StarNode) => `${(m.alias || '').toLowerCase()}\0${m.id}`;
  for (const b of buckets.values()) {
    b.members.sort((a, z) => stableKey(a).localeCompare(stableKey(z)));
  }
  return [...buckets.values()].filter(b => b.members.length > 0 || !b.isDomainCore);
}

export function buildPanorama3DScene(input: {
  networkId: string;
  nodes: readonly StarNode[];
  departments?: readonly StudioDepartmentRow[];
  records?: readonly Exchange[];
  liveFlows?: readonly LiveFlow[];
  ungroupedLabel?: string;
  maxArcs?: number;
}): Panorama3DScene {
  const ungroupedLabel = input.ungroupedLabel?.trim() || '未分组';
  const uniqueMap = new Map<string, StarNode>();
  for (const n of input.nodes) {
    if (n.networkId === input.networkId && n.id) {
      uniqueMap.set(n.id, n);
    }
  }
  const uniqueNodes = [...uniqueMap.values()].sort((a, b) => a.id.localeCompare(b.id));

  const rawBuckets = resolve3LevelOrgBuckets(uniqueNodes, input.departments, ungroupedLabel);
  const ungroupedBuckets = rawBuckets.filter(b => b.isUngrouped);
  const groupedBuckets = rawBuckets.filter(b => !b.isUngrouped && b.members.length > 0);

  const childBucketsByParent = new Map<string, RawOrgBucket[]>();
  for (const b of groupedBuckets) {
    if (b.parentTeamId) {
      const arr = childBucketsByParent.get(b.parentTeamId);
      if (arr) arr.push(b);
      else childBucketsByParent.set(b.parentTeamId, [b]);
    }
  }
  const collectSubtreeBuckets = (root: RawOrgBucket): RawOrgBucket[] => {
    const out: RawOrgBucket[] = [root];
    const stack = [...(childBucketsByParent.get(root.id) ?? [])];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      out.push(cur);
      for (const k of childBucketsByParent.get(cur.id) ?? []) stack.push(k);
    }
    return out;
  };
  const subtreeMemberCount = (b: RawOrgBucket) =>
    collectSubtreeBuckets(b).reduce((acc, item) => acc + item.members.length, 0);

  const domainGroups = new Map<
    string,
    { id: string; name: string; sort: number; buckets: RawOrgBucket[]; total: number; working: number; fault: number }
  >();
  for (const b of groupedBuckets) {
    const domId = b.topId ?? b.id;
    const domName = b.topName ?? b.name;
    let w = 0;
    let f = 0;
    for (const m of b.members) {
      const st = classifyStarVisualStatus(m.status);
      if (st === 'working') w++;
      else if (st === 'fault') f++;
    }
    const existing = domainGroups.get(domId);
    if (existing) {
      existing.buckets.push(b);
      existing.total += b.members.length;
      existing.working += w;
      existing.fault += f;
    } else {
      domainGroups.set(domId, {
        id: domId,
        name: domName,
        sort: b.topSort,
        buckets: [b],
        total: b.members.length,
        working: w,
        fault: f,
      });
    }
  }

  const majorGroups = [...domainGroups.values()]
    .filter(g => g.total >= 2)
    .sort((a, b) => a.sort - b.sort || b.total - a.total || a.name.localeCompare(b.name, 'zh'));
  const microGroups = [...domainGroups.values()]
    .filter(g => g.total < 2)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh'));

  // Organic Continuous Dual-Spiral Galactic Stream (eliminates segregated corner islands & wide black trenches)
  const streamCores: ReadonlyArray<{ corePos: Vec3; tint: PanoramaHomologousTint }> = [
    { corePos: { x: -0.40, y: 0.10, z: 0.04 }, tint: 'ice' },
    { corePos: { x: 0.48, y: 0.08, z: 0.03 }, tint: 'champagne' },
    { corePos: { x: 0.14, y: -0.36, z: 0.04 }, tint: 'periwinkle' },
  ];

  const domains: Panorama3DDomainInfo[] = majorGroups.map((g, idx) => {
    const sc = streamCores[idx] ?? {
      corePos: { x: Math.cos(idx * 2.2) * 0.52, y: Math.sin(idx * 2.2) * 0.34, z: 0.02 },
      tint: (['ice', 'champagne', 'periwinkle'] as const)[idx % 3],
    };
    return {
      id: g.id,
      name: g.name,
      count: g.total,
      workingCount: g.working,
      faultCount: g.fault,
      tint: sc.tint,
      commanderNodeId: null,
      commanderPos: { ...sc.corePos },
      coreTeamId: null,
      teamIds: g.buckets.map(b => b.id),
    };
  });

  const teams: Panorama3DTeamNode[] = [];
  const stars: Panorama3DStar[] = [];
  const hierarchyEdges: Panorama3DHierarchyEdge[] = [];
  const sunPlanetLinks: Panorama3DSunPlanetLink[] = [];
  const stats = { total: uniqueNodes.length, working: 0, online: 0, idle: 0, fault: 0, offline: 0 };

  const eventActiveIds = new Set<string>();
  for (const rec of input.records ?? []) {
    if (rec.from) eventActiveIds.add(rec.from);
    if (rec.to) eventActiveIds.add(rec.to);
  }
  for (const fl of input.liveFlows ?? []) {
    if (fl.networkId === input.networkId) {
      if (fl.from) eventActiveIds.add(fl.from);
      if (fl.to) eventActiveIds.add(fl.to);
    }
  }

  let globalRank = 0;
  const totalMembers = Math.max(1, uniqueNodes.length);
  let sectorCursor = 0;

  const pushTeamStarSystem = (
    bucket: RawOrgBucket,
    domain: Panorama3DDomainInfo | null,
    centerPos: Vec3,
    clusterR: number,
    tier: PanoramaTeamTier,
  ): Panorama3DTeamNode => {
    const subBuckets = collectSubtreeBuckets(bucket);
    const subtreeTeamIds = subBuckets.map(sb => sb.id);
    const subtreeMembers = subBuckets.flatMap(sb => sb.members);
    const subtreeNodeIds = subtreeMembers.map(m => m.id);
    const subCount = subtreeMembers.length;
    const directKids = (childBucketsByParent.get(bucket.id) ?? []).map(k => k.id);
    const l3SubGroupCount = subBuckets.filter(sb => sb.orgLevel === 3 && sb.id !== bucket.id).length;

    let reportedOnlineCount = 0;
    let nonOfflineCount = 0;
    let anyHasStatus = false;
    let workingCount = 0;
    let faultCount = 0;
    for (const m of subtreeMembers) {
      if (m.status && m.status.trim()) anyHasStatus = true;
      if (isNodeReportedOnline(m.status)) reportedOnlineCount++;
      const st = classifyStarVisualStatus(m.status);
      if (st !== 'offline' && st !== 'fault') nonOfflineCount++;
      if (st === 'working') workingCount++;
      else if (st === 'fault') faultCount++;
    }
    const onlineCount = anyHasStatus ? reportedOnlineCount : nonOfflineCount;

    const share = bucket.members.length / totalMembers;
    const sectorStart = sectorCursor;
    const sectorEnd = sectorCursor + share * Math.PI * 2;
    sectorCursor = sectorEnd;

    const sorted = [...bucket.members].sort(compareNodesByGrade);
    const lead = sorted[0];
    const leadGradeNum = lead ? resolveNodeGrade(lead) : 1;
    const commanderGrade = (`D${leadGradeNum}`) as 'D4' | 'D3' | 'D2' | 'D1';
    const commanderNodeId = lead?.id ?? null;
    const commanderName = lead?.alias || bucket.name;

    const cleanName = sanitizeTeamDisplayName(bucket.name);
    const displayCount = subCount;
    const prefix = bucket.orgLevel === 3 ? '↳ ' : '';

    const teamNode: Panorama3DTeamNode = {
      id: bucket.id,
      name: bucket.name,
      cleanName: `${prefix}${cleanName}`,
      displayCount,
      displayLabel: `${prefix}${cleanName} ${displayCount}`,
      parentId: bucket.topId,
      parentName: bucket.topName,
      parentTeamId: bucket.parentTeamId,
      parentTeamName: bucket.parentTeamName,
      domainId: domain?.id ?? null,
      domainTint: domain?.tint ?? 'ice',
      drillDeptId: bucket.drillDeptId,
      orgLevel: bucket.orgLevel,
      isDomainCore: bucket.isDomainCore,
      count: bucket.members.length,
      subtreeCount: subCount,
      onlineCount,
      workingCount,
      faultCount,
      l3SubGroupCount,
      childTeamIds: directKids,
      subtreeTeamIds,
      subtreeNodeIds,
      tier,
      isUngrouped: false,
      rank: globalRank++,
      pos: { ...centerPos },
      clusterRadius: clusterR,
      commanderNodeId,
      commanderName,
      commanderGrade,
      sectorStart,
      sectorEnd,
      memberNodeIds: bucket.members.map(m => m.id),
    };
    teams.push(teamNode);

    const mCount = sorted.length;
    const teamStars: Panorama3DStar[] = [];
    const GOLDEN_ANGLE = 2.399963229728653;

    for (let k = 0; k < mCount; k++) {
      const m = sorted[k];
      const visualStatus = classifyStarVisualStatus(m.status);
      stats[visualStatus] += 1;
      const gradeRank = resolveNodeGrade(m);
      const isSunAnchor = k === 0 && (gradeRank >= 2 || mCount >= 2);
      const baseRadius = PANORAMA_GRADE_RADIUS[gradeRank];

      const u1 = hashUnit(`${m.id}:u1`);
      const u2 = hashUnit(`${m.id}:u2`);
      const u3 = hashUnit(`${m.id}:u3`);

      let lx = 0;
      let ly = 0;
      let lz = 0;
      if (isSunAnchor || mCount === 1) {
        lx = 0;
        ly = 0;
        lz = 0.02;
      } else {
        const orbitFrac = (k - 0.30) / Math.max(1, mCount - 1);
        const minOrbit = bucket.isDomainCore ? 0.50 : gradeRank >= 2 ? 0.36 : 0.42;
        const maxOrbit = bucket.isDomainCore ? 1.12 : gradeRank >= 2 ? 0.68 : 1.16;
        const radialFeather = 0.80 + u1 * 0.38;
        const rn = (minOrbit + Math.pow(orbitFrac, 0.64) * (maxOrbit - minOrbit)) * radialFeather;
        let ang = k * GOLDEN_ANGLE + (u2 - 0.5) * 0.62;
        if (bucket.isDomainCore) {
          const sinA = Math.sin(ang);
          const cosA = Math.cos(ang);
          if (sinA > 0.54 && Math.abs(cosA) < 0.70) {
            ang = cosA >= 0 ? 0.36 : Math.PI - 0.36;
          }
        }
        lx = Math.cos(ang) * clusterR * rn;
        ly = Math.sin(ang) * clusterR * rn * 0.90;
        lz = (u3 - 0.5) * clusterR * 0.42;
      }

      const inLiveEvent = eventActiveIds.has(m.id);
      const isPlanetInteracting = !isSunAnchor && (visualStatus === 'working' || visualStatus === 'idle' || inLiveEvent);
      const interactionKind: 'dispatch' | 'delivery' | null = isPlanetInteracting
        ? (visualStatus === 'idle' ? 'delivery' : 'dispatch')
        : null;

      const star: Panorama3DStar = {
        node: m,
        nodeId: m.id,
        alias: m.alias,
        displayName: m.alias,
        teamId: teamNode.id,
        teamName: teamNode.name,
        domainId: domain?.id ?? null,
        domainTint: domain?.tint ?? 'ice',
        orgLevel: bucket.orgLevel,
        isUngrouped: false,
        visualStatus,
        reportedOnline: isNodeReportedOnline(m.status),
        pos: { x: centerPos.x + lx, y: centerPos.y + ly, z: centerPos.z + lz },
        localOffset: { x: lx, y: ly, z: lz },
        baseRadius,
        edgeFade: 1,
        gradeRank,
        gradeLabel: (`D${gradeRank}`) as 'D4' | 'D3' | 'D2' | 'D1',
        isSunAnchor,
        isInteracting: isPlanetInteracting || inLiveEvent,
        interactionKind,
      };
      teamStars.push(star);
      stars.push(star);

      // Silent planets have 0 lines; ONLY actively interacting planets connect to their Sun!
      if (isPlanetInteracting && commanderNodeId && commanderNodeId !== m.id) {
        sunPlanetLinks.push({
          id: `sp-${commanderNodeId}-${m.id}`,
          sunNodeId: commanderNodeId,
          planetNodeId: m.id,
          teamId: teamNode.id,
          kind: interactionKind ?? 'dispatch',
          phaseOffset: hashUnit(`${m.id}:ph`),
          curveSign: u2 >= 0.5 ? 1 : -1,
        });
      }
    }

    const minStarSep = Math.max(0.028, Math.min(0.050, (clusterR * 0.46) / Math.sqrt(Math.max(3, mCount))));
    for (let pass = 0; pass < 5; pass++) {
      for (let i = 0; i < teamStars.length; i++) {
        for (let j = i + 1; j < teamStars.length; j++) {
          const a = teamStars[i].pos;
          const b = teamStars[j].pos;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const sep = i === 0 ? Math.max(minStarSep * 1.30, 0.040) : minStarSep;
          if (d > 1e-5 && d < sep) {
            const push = (sep - d) * 0.42;
            const nx = dx / d;
            const ny = dy / d;
            if (i === 0) {
              b.x += nx * push * 1.6;
              b.y += ny * push * 1.6;
            } else {
              a.x -= nx * push;
              a.y -= ny * push;
              b.x += nx * push;
              b.y += ny * push;
            }
          }
        }
      }
    }
    for (const ts of teamStars) {
      ts.localOffset = {
        x: ts.pos.x - centerPos.x,
        y: ts.pos.y - centerPos.y,
        z: ts.pos.z - centerPos.z,
      };
    }

    return teamNode;
  };

  const tmaiSpiralSlots: ReadonlyArray<{ x: number; y: number }> = [
    { x: -0.02, y: 0.22 },
    { x: -0.22, y: -0.18 },
    { x: -0.78, y: 0.22 },
    { x: -0.76, y: -0.16 },
    { x: -0.32, y: 0.48 },
    { x: -0.52, y: -0.28 },
    { x: -1.12, y: -0.01 },
    { x: -0.66, y: 0.50 },
    { x: -0.50, y: -0.54 },
    { x: -1.04, y: 0.40 },
    { x: 0.06, y: 0.54 },
    { x: -0.92, y: -0.44 },
  ];

  const anetSpiralSlots: ReadonlyArray<{ x: number; y: number }> = [
    { x: 0.78, y: 0.22 },
    { x: 0.58, y: -0.22 },
    { x: 0.92, y: -0.20 },
  ];

  const otherSpiralSlots: ReadonlyArray<{ x: number; y: number }> = [
    { x: -0.08, y: -0.54 },
    { x: 0.38, y: -0.52 },
  ];

  for (let dIdx = 0; dIdx < majorGroups.length; dIdx++) {
    const g = majorGroups[dIdx];
    const domain = domains[dIdx];
    const corePos = { ...domain.commanderPos };

    const l1CoreBucket = g.buckets.find(b => b.isDomainCore && b.members.length > 0) ?? null;
    const l2Buckets = g.buckets
      .filter(b => b.orgLevel === 2)
      .sort((a, b) => subtreeMemberCount(b) - subtreeMemberCount(a) || a.name.localeCompare(b.name, 'zh'));
    const l3Buckets = g.buckets.filter(b => b.orgLevel === 3);

    let domainCoreTeam: Panorama3DTeamNode | null = null;
    if (l1CoreBucket) {
      const coreR = Math.min(0.098, Math.max(0.046, 0.026 + Math.sqrt(l1CoreBucket.members.length) * 0.016));
      domainCoreTeam = pushTeamStarSystem(l1CoreBucket, domain, corePos, coreR, 'primary');
      domain.commanderNodeId = domainCoreTeam.commanderNodeId;
      domain.coreTeamId = domainCoreTeam.id;
    }

    const slotTable =
      dIdx === 0 && l2Buckets.length >= 5
        ? tmaiSpiralSlots
        : dIdx === 1 && l2Buckets.length > 0 && l2Buckets.length <= 4
          ? anetSpiralSlots
          : dIdx === 2 && l2Buckets.length === 2
            ? otherSpiralSlots
            : null;

    const allPlaced: Array<{
      b: RawOrgBucket;
      x: number;
      y: number;
      cr: number;
      isL3: boolean;
      parentIdx: number;
    }> = [];

    for (let i = 0; i < l2Buckets.length; i++) {
      const b = l2Buckets[i];
      const cr = Math.min(0.125, Math.max(0.054, 0.030 + Math.sqrt(Math.max(3, b.members.length)) * 0.0175));
      const preset = slotTable?.[i];
      const spAng = i * 2.399963 + dIdx * 1.1;
      const spRad = 0.24 + Math.sqrt(i + 1) * 0.14;
      allPlaced.push({
        b,
        x: preset ? preset.x : corePos.x + Math.cos(spAng) * spRad,
        y: preset ? preset.y : corePos.y + Math.sin(spAng) * spRad * 0.78,
        cr,
        isL3: false,
        parentIdx: -1,
      });
    }

    const l2Count = allPlaced.length;
    for (let pIdx = 0; pIdx < l2Count; pIdx++) {
      const parent = allPlaced[pIdx];
      const kids = l3Buckets
        .filter(k => k.parentTeamId === parent.b.id)
        .sort((a, b) => b.members.length - a.members.length || a.name.localeCompare(b.name, 'zh'));
      if (kids.length === 0) continue;

      const outAng = Math.atan2(parent.y - corePos.y, parent.x - corePos.x);
      const spreadStep = kids.length === 1 ? 0 : 0.86;
      for (let kIdx = 0; kIdx < kids.length; kIdx++) {
        const kb = kids[kIdx];
        const l3R = Math.min(0.074, Math.max(0.048, 0.028 + Math.sqrt(Math.max(3, kb.members.length)) * 0.013));
        const angOffset = kids.length === 1 ? 0.32 : (kIdx - (kids.length - 1) * 0.5) * spreadStep;
        const ang = outAng + angOffset;
        const dist = parent.cr + l3R + 0.102;
        allPlaced.push({
          b: kb,
          x: parent.x + Math.cos(ang) * dist,
          y: parent.y + Math.sin(ang) * dist,
          cr: l3R,
          isL3: true,
          parentIdx: pIdx,
        });
      }
    }

    const createdNodes: Panorama3DTeamNode[] = [];
    for (let i = 0; i < allPlaced.length; i++) {
      const p = allPlaced[i];
      const pos: Vec3 = { x: p.x, y: p.y, z: p.isL3 ? -0.02 : (hashUnit(`${p.b.id}:z`) - 0.5) * 0.06 };
      const tNode = pushTeamStarSystem(p.b, domain, pos, p.cr, !p.isL3 && i < 3 ? 'primary' : 'secondary');
      createdNodes.push(tNode);
    }

    const l2Teams = createdNodes.slice(0, l2Count);
    for (let i = l2Count; i < allPlaced.length; i++) {
      const p = allPlaced[i];
      const l3Node = createdNodes[i];
      const l2Parent = createdNodes[p.parentIdx];
      if (l2Parent?.commanderNodeId && l3Node.commanderNodeId) {
        hierarchyEdges.push({
          fromNodeId: l2Parent.commanderNodeId,
          toNodeId: l3Node.commanderNodeId,
          fromTeamId: l2Parent.id,
          toTeamId: l3Node.id,
          domainId: domain.id,
          kind: 'cmd-l2-l3',
          curveSign: i % 2 === 0 ? 1 : -1,
        });
      }
    }

    if (!domain.commanderNodeId) {
      const domStars = stars
        .filter(s => s.domainId === domain.id)
        .sort((a, b) => b.gradeRank - a.gradeRank || a.alias.localeCompare(b.alias));
      const apex = domStars[0];
      if (apex) {
        // Only promote to D4 anchor if apex had no explicit lower grade, or keep explicit authorized grade
        if (!parseStudioGradeRank(apex.node.grade)) {
          apex.gradeRank = 4;
          apex.gradeLabel = 'D4';
          apex.baseRadius = PANORAMA_GRADE_RADIUS[4];
        }
        apex.isSunAnchor = true;
        domain.commanderNodeId = apex.nodeId;
        domain.commanderPos = { ...apex.pos };
      }
    }

    if (domain.commanderNodeId) {
      for (let idx = 0; idx < l2Teams.length; idx++) {
        const l2Team = l2Teams[idx];
        if (!l2Team.commanderNodeId || l2Team.commanderNodeId === domain.commanderNodeId) continue;
        hierarchyEdges.push({
          fromNodeId: domain.commanderNodeId,
          toNodeId: l2Team.commanderNodeId,
          fromTeamId: domainCoreTeam?.id ?? domain.id,
          toTeamId: l2Team.id,
          domainId: domain.id,
          kind: 'cmd-l1-l2',
          curveSign: idx % 2 === 0 ? 1 : -1,
        });
      }
    }
  }

  for (let i = 0; i < microGroups.length; i++) {
    const b = microGroups[i].buckets.find(bk => bk.members.length > 0);
    if (b) {
      pushTeamStarSystem(b, null, { x: 0.76 + i * 0.16, y: -0.52, z: 0.01 }, 0.035, 'micro');
    }
  }

  // Global force-guided relaxation across ALL star-systems simultaneously
  const starsOfTeam = new Map<string, Panorama3DStar[]>();
  for (const s of stars) {
    const arr = starsOfTeam.get(s.teamId);
    if (arr) arr.push(s);
    else starsOfTeam.set(s.teamId, [s]);
  }
  const shiftTeam = (tm: Panorama3DTeamNode, dx: number, dy: number) => {
    tm.pos.x += dx;
    tm.pos.y += dy;
    for (const s of starsOfTeam.get(tm.id) ?? []) {
      s.pos.x += dx;
      s.pos.y += dy;
    }
    if (tm.isDomainCore && tm.domainId) {
      const dom = domains.find(d => d.id === tm.domainId);
      if (dom) {
        dom.commanderPos.x += dx;
        dom.commanderPos.y += dy;
      }
    }
  };
  const teamById = new Map(teams.map(t => [t.id, t]));
  for (let iter = 0; iter < 18; iter++) {
    for (let i = 0; i < teams.length; i++) {
      const a = teams[i];
      if (a.orgLevel === 3 && a.parentTeamId) {
        const par = teamById.get(a.parentTeamId);
        if (par) {
          const dx = a.pos.x - par.pos.x;
          const dy = a.pos.y - par.pos.y;
          const d = Math.hypot(dx, dy);
          const ideal = par.clusterRadius + a.clusterRadius + 0.105;
          if (d > ideal * 1.25) {
            const pull = (d - ideal) * 0.25;
            shiftTeam(a, -(dx / d) * pull, -(dy / d) * pull);
          }
        }
      }
      for (let j = i + 1; j < teams.length; j++) {
        const b = teams[j];
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const d = Math.hypot(dx, dy);
        const minD = a.clusterRadius + b.clusterRadius + 0.088;
        if (d > 1e-4 && d < minD) {
          const push = (minD - d) * 0.38;
          const nx = dx / d;
          const ny = dy / d;
          if (a.isDomainCore && !b.isDomainCore) {
            shiftTeam(b, nx * push * 1.4, ny * push * 1.4);
          } else if (b.isDomainCore && !a.isDomainCore) {
            shiftTeam(a, -nx * push * 1.4, -ny * push * 1.4);
          } else {
            shiftTeam(a, -nx * push, -ny * push);
            shiftTeam(b, nx * push, ny * push);
          }
        }
      }
      const cx = Math.max(-1.32 + a.clusterRadius, Math.min(1.28 - a.clusterRadius, a.pos.x));
      const cy = Math.max(-0.70 + a.clusterRadius, Math.min(0.68 - a.clusterRadius, a.pos.y));
      if (cx !== a.pos.x || cy !== a.pos.y) {
        shiftTeam(a, cx - a.pos.x, cy - a.pos.y);
      }
    }
  }

  // Organic Dual-Spiral Galactic Stream dispersion for ungrouped / unknown stars
  let ungroupedCount = 0;
  let unknownCount = 0;
  const outerEntries: Array<{ node: StarNode; bucketId: string; bucketName: string }> = [];
  for (const ub of ungroupedBuckets) {
    if (ub.isUnknown) unknownCount += ub.members.length;
    else ungroupedCount += ub.members.length;
    for (const m of ub.members) {
      outerEntries.push({ node: m, bucketId: ub.id, bucketName: ub.name });
    }
  }

  const uN = Math.max(1, outerEntries.length);
  for (let i = 0; i < outerEntries.length; i++) {
    const { node: m, bucketId, bucketName } = outerEntries[i];
    const visualStatus = classifyStarVisualStatus(m.status);
    stats[visualStatus] += 1;
    const gradeRank = resolveNodeGrade(m);
    const u1 = hashUnit(`${m.id}:ux`);
    const u2 = hashUnit(`${m.id}:uy`);
    const u3 = hashUnit(`${m.id}:uz`);

    let x = 0;
    let y = 0;
    let localDensityFade = 0.42;
    for (let attempt = 0; attempt < 22; attempt++) {
      const sA = hashUnit(`${m.id}:sa:${attempt}`);
      const sR = hashUnit(`${m.id}:sr:${attempt}`);
      const arm = (i + attempt) % 2;
      const t = ((i / uN) + attempt * 0.17) % 1;
      let cx: number;
      let cy: number;
      if (sA < 0.68) {
        const spiralTheta = t * Math.PI * 2.15 + (arm === 0 ? 0.18 : Math.PI + 0.18);
        const spiralR = 0.24 + Math.pow(t, 0.76) * 1.16;
        const spread = (sR - 0.5) * (0.22 + t * 0.26);
        cx = Math.cos(spiralTheta) * spiralR * 1.12 + Math.cos(spiralTheta + 1.57) * spread;
        cy = Math.sin(spiralTheta) * spiralR * 0.66 + Math.sin(spiralTheta + 1.57) * spread * 0.75;
        localDensityFade = Math.max(0.22, 0.56 - t * 0.24);
      } else {
        const ang = sA * Math.PI * 2 * 3.1;
        const rad = 0.35 + Math.pow(sR, 0.72) * 1.18;
        cx = Math.cos(ang) * rad * 1.18;
        cy = Math.sin(ang) * rad * 0.68;
        localDensityFade = 0.26 + (1 - sR) * 0.20;
      }

      const insideTeamCore = teams.some(tm => Math.hypot(cx - tm.pos.x, cy - tm.pos.y) < tm.clusterRadius * 1.04 + 0.038);
      const inLegendZone = cx < -0.32 && cy < -0.73;
      const inTopBar = cx > 0.32 && cy > 0.73;
      if (!insideTeamCore && !inLegendZone && !inTopBar && Math.abs(cx) <= 1.54 && Math.abs(cy) <= 0.88) {
        x = cx;
        y = cy;
        break;
      }
      x = cx;
      y = cy;
    }
    const z = (u3 - 0.5) * 0.36 - 0.08;
    const edgeFade = localDensityFade * (0.76 + u1 * 0.28);

    stars.push({
      node: m,
      nodeId: m.id,
      alias: m.alias,
      displayName: m.alias,
      teamId: bucketId,
      teamName: bucketName,
      domainId: null,
      domainTint: u2 > 0.62 ? 'champagne' : u2 > 0.30 ? 'periwinkle' : 'ice',
      orgLevel: 0,
      isUngrouped: true,
      visualStatus,
      reportedOnline: isNodeReportedOnline(m.status),
      pos: { x, y, z },
      localOffset: { x: 0, y: 0, z: 0 },
      baseRadius: PANORAMA_GRADE_RADIUS[gradeRank],
      edgeFade,
      gradeRank,
      gradeLabel: (`D${gradeRank}`) as 'D4' | 'D3' | 'D2' | 'D1',
      isSunAnchor: false,
      isInteracting: false,
      interactionKind: null,
    });
  }

  // Far-field non-node cosmetic stardust (0.52-0.94px, alpha 0.055-0.15)
  const ambientDust: PanoramaAmbientDust[] = [];
  for (let i = 0; i < 180; i++) {
    const ux = hashUnit(`dust:${i}:x`);
    const uy = hashUnit(`dust:${i}:y`);
    const uz = hashUnit(`dust:${i}:z`);
    const ur = hashUnit(`dust:${i}:r`);
    const bandT = (ux - 0.5) * 2;
    const bandY = -bandT * 0.24 + (uy - 0.5) * 1.55;
    ambientDust.push({
      x: bandT * 1.58,
      y: Math.max(-0.92, Math.min(0.92, bandY)),
      z: -0.35 - uz * 0.45,
      r: 0.52 + ur * 0.42,
      alpha: 0.055 + (1 - Math.abs(uy - 0.5) * 1.4) * 0.095,
    });
  }

  // Cross-department real collaboration light-arcs
  const starById = new Map(stars.map(s => [s.nodeId, s]));
  const maxArcs = Math.min(PANORAMA_3D_MAX_ARCS, Math.max(0, input.maxArcs ?? PANORAMA_3D_MAX_ARCS));
  const rawFlows: Panorama3DFlowEdge[] = [];
  const seenFlow = new Set<string>();
  const addFlow = (
    id: string,
    src: Panorama3DStar | undefined,
    dst: Panorama3DStar | undefined,
    delivery: boolean,
    label: string,
    score: number,
  ) => {
    if (!src || !dst || src.nodeId === dst.nodeId) return;
    const key = `${src.nodeId}->${dst.nodeId}:${delivery ? 'd' : 'm'}`;
    if (seenFlow.has(key)) return;
    seenFlow.add(key);
    src.isInteracting = true;
    dst.isInteracting = true;
    if (!src.interactionKind) src.interactionKind = delivery ? 'delivery' : 'dispatch';
    if (!dst.interactionKind) dst.interactionKind = delivery ? 'delivery' : 'dispatch';
    const crossTeamBonus = src.teamId !== dst.teamId ? 5 : 0;
    const crossDomainBonus = src.domainId && dst.domainId && src.domainId !== dst.domainId ? 8 : 0;
    rawFlows.push({
      id: id || key,
      fromNodeId: src.nodeId,
      toNodeId: dst.nodeId,
      fromTeamId: src.teamId,
      toTeamId: dst.teamId,
      kind: delivery ? 'delivery' : 'dispatch',
      label: label.trim(),
      score: score + crossTeamBonus + crossDomainBonus,
    });
  };

  for (const fl of input.liveFlows ?? []) {
    if (fl.networkId !== input.networkId) continue;
    const deliv = fl.kind === 'reply';
    addFlow(fl.id, starById.get(fl.from), starById.get(fl.to), deliv, '', deliv ? 4 : 3);
  }
  for (const rec of input.records ?? []) {
    const deliv = rec.files.length > 0;
    addFlow(rec.id, starById.get(rec.from), starById.get(rec.to), deliv, rec.files[0] ?? '', deliv ? 3 : 2);
  }

  const flows = rawFlows
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, maxArcs);

  return {
    networkId: input.networkId,
    domains,
    teams,
    stars,
    ambientDust,
    hierarchyEdges,
    sunPlanetLinks,
    flows,
    ungroupedCount,
    unknownCount,
    ungroupedLabel,
    totalCount: uniqueNodes.length,
    stats,
  };
}

function evalQuad2D(
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  t: number,
): { x: number; y: number } {
  const u = 1 - t;
  return {
    x: u * u * x1 + 2 * u * t * cx + t * t * x2,
    y: u * u * y1 + 2 * u * t * cy + t * t * y2,
  };
}

function evalCubic3D(p0: Vec3, c1: Vec3, c2: Vec3, p1: Vec3, t: number): Vec3 {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  return {
    x: u2 * u * p0.x + 3 * u2 * t * c1.x + 3 * u * t2 * c2.x + t2 * t * p1.x,
    y: u2 * u * p0.y + 3 * u2 * t * c1.y + 3 * u * t2 * c2.y + t2 * t * p1.y,
    z: u2 * u * p0.z + 3 * u2 * t * c1.z + 3 * u * t2 * c2.z + t2 * t * p1.z,
  };
}

export function projectPanorama3DFrame(input: {
  scene: Panorama3DScene;
  camera: Panorama3DCamera;
  width: number;
  height: number;
  pulsePhase?: number;
  cards?: readonly Card[];
}): ProjectedPanorama3DFrame {
  const width = Math.max(320, Math.round(input.width));
  const height = Math.max(240, Math.round(input.height));
  const camera = clampPanorama3DCamera(input.camera);
  const cam3D = buildCamera3D(camera, width, height);
  const size = { width, height };
  const refScale = Math.min(width / 978, height / 584);
  const zoomScale = Math.max(0.76, Math.min(1.22, refScale)) * Math.pow(camera.zoom, 0.48);
  const pulsePhase = input.pulsePhase ?? 0.58;

  const zoomStage: PanoramaSemanticZoomStage =
    camera.zoom < 1.32 ? 'out' : camera.zoom < 2.15 ? 'mid' : 'in';
  const lodT = smoothstep((camera.zoom - 1.24) / (2.15 - 1.24));

  const teamById = new Map(input.scene.teams.map(t => [t.id, t]));
  const focusRoot = camera.focusTeamId ? teamById.get(camera.focusTeamId) ?? null : null;
  const focusedSubtreeTeamIds = new Set<string>(focusRoot ? focusRoot.subtreeTeamIds : []);

  const projectSafe = (p: Vec3) => projectPoint3D(p, cam3D, size);
  const stageCenterPr = projectSafe({ x: 0, y: 0, z: 0 });
  const stageCenter = stageCenterPr ? { x: stageCenterPr.x, y: stageCenterPr.y } : { x: width * 0.5, y: height * 0.505 };

  const starDynamicWorld = new Map<string, Vec3>();
  for (const s of input.scene.stars) {
    if (!s.isUngrouped && lodT > 0) {
      const inFocused = focusedSubtreeTeamIds.size > 0 ? focusedSubtreeTeamIds.has(s.teamId) : true;
      if (inFocused) {
        const expand = 1 + 0.42 * lodT;
        const tm = teamById.get(s.teamId);
        if (tm) {
          starDynamicWorld.set(s.nodeId, {
            x: tm.pos.x + s.localOffset.x * expand,
            y: tm.pos.y + s.localOffset.y * expand,
            z: tm.pos.z + s.localOffset.z,
          });
          continue;
        }
      }
    }
    starDynamicWorld.set(s.nodeId, s.pos);
  }

  // 0. Project far-field cosmetic stardust
  const ambientDust: ProjectedAmbientDust3D[] = [];
  for (const ad of input.scene.ambientDust) {
    const pr = projectSafe(ad);
    if (!pr) continue;
    ambientDust.push({
      x: pr.x,
      y: pr.y,
      r: ad.r,
      alpha: ad.alpha * (1 - lodT * 0.35),
    });
  }

  // 1. Project L1 Domain Headers & homologous temperature centers
  const domains: ProjectedDomainHeader3D[] = [];
  for (const dom of input.scene.domains) {
    const sunPr = projectSafe(dom.commanderPos);
    if (!sunPr) continue;
    if (lodT > 0.25 && (sunPr.x < 56 || sunPr.x > width - 56 || sunPr.y < 36 || sunPr.y > height - 36)) {
      continue;
    }
    const edgePr = projectSafe({ x: dom.commanderPos.x + 0.85, y: dom.commanderPos.y, z: dom.commanderPos.z });
    const atmoR = edgePr ? Math.hypot(edgePr.x - sunPr.x, edgePr.y - sunPr.y) : 280 * camera.zoom;
    domains.push({
      domain: dom,
      sunX: sunPr.x,
      sunY: sunPr.y,
      labelX: Math.max(54, Math.min(width - 54, sunPr.x)),
      labelY: Math.max(22, Math.min(height - 42, sunPr.y - 26 * Math.pow(camera.zoom, 0.25))),
      atmoX: sunPr.x,
      atmoY: sunPr.y,
      atmoR,
    });
  }

  // 2. Project all stars — STRICT FIXED GRADE RADIUS (every D1 is 100% uniform!)
  const stars: ProjectedStar3D[] = [];
  let sMinD = Infinity;
  let sMaxD = -Infinity;
  for (const s of input.scene.stars) {
    const wp = starDynamicWorld.get(s.nodeId) ?? s.pos;
    const pr = projectSafe(wp);
    if (!pr) continue;
    if (pr.depth < sMinD) sMinD = pr.depth;
    if (pr.depth > sMaxD) sMaxD = pr.depth;
    stars.push({
      star: s,
      x: pr.x,
      y: pr.y,
      r: s.baseRadius * zoomScale,
      depth: pr.depth,
      depthNorm: 0.5,
      alpha: 1,
    });
  }
  const sSpan = Math.max(0.1, sMaxD - sMinD);
  for (const ps of stars) {
    ps.depthNorm = Math.max(0, Math.min(1, 1 - (ps.depth - sMinD) / sSpan));
    let a = ps.star.isUngrouped
      ? (0.45 + 0.55 * ps.depthNorm) * ps.star.edgeFade
      : ps.star.gradeRank >= 3
        ? 1.0
        : 0.86 + 0.14 * ps.depthNorm;
    if (focusedSubtreeTeamIds.size > 0 && lodT > 0 && !focusedSubtreeTeamIds.has(ps.star.teamId)) {
      a *= lerp(1, 0.28, lodT);
    }
    ps.alpha = a;
  }
  stars.sort((a, b) => a.star.gradeRank - b.star.gradeRank || b.depth - a.depth);
  const starProjById = new Map(stars.map(s => [s.star.nodeId, s]));

  // 3. Project L1->L2 & L2->L3 downward commander hierarchy threads
  const hierarchyEdges: ProjectedHierarchyEdge3D[] = [];
  for (const he of input.scene.hierarchyEdges) {
    const a = starProjById.get(he.fromNodeId);
    const b = starProjById.get(he.toNodeId);
    if (!a || !b) continue;
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const arch = Math.min(16, len * 0.08) * he.curveSign;
    const inFocus =
      focusedSubtreeTeamIds.size === 0
      || (focusedSubtreeTeamIds.has(he.fromTeamId) && focusedSubtreeTeamIds.has(he.toTeamId))
      || focusedSubtreeTeamIds.has(he.toTeamId);
    const baseAlpha = he.kind === 'cmd-l1-l2' ? 0.19 : 0.17;
    hierarchyEdges.push({
      fromNodeId: he.fromNodeId,
      toNodeId: he.toNodeId,
      fromTeamId: he.fromTeamId,
      toTeamId: he.toTeamId,
      domainId: he.domainId,
      kind: he.kind,
      x1: a.x,
      y1: a.y,
      cx: mx - (dy / len) * arch,
      cy: my + (dx / len) * arch,
      x2: b.x,
      y2: b.y,
      alpha: focusedSubtreeTeamIds.size > 0 && !inFocus ? baseAlpha * lerp(1, 0.24, lodT) : baseAlpha,
    });
  }

  // 4. Project Sun <-> Actively Interacting Planet filaments + flowing pulse photons
  const sunPlanetLinks: ProjectedSunPlanetLink3D[] = [];
  for (const sp of input.scene.sunPlanetLinks) {
    const sun = starProjById.get(sp.sunNodeId);
    const planet = starProjById.get(sp.planetNodeId);
    if (!sun || !planet) continue;
    const mx = (sun.x + planet.x) * 0.5;
    const my = (sun.y + planet.y) * 0.5;
    const dx = planet.x - sun.x;
    const dy = planet.y - sun.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const arch = Math.min(13, Math.max(3.5, len * 0.16)) * sp.curveSign;
    const cx = mx - (dy / len) * arch;
    const cy = my + (dx / len) * arch;
    const rawT = (pulsePhase + sp.phaseOffset) % 1;
    const pulseT = sp.kind === 'delivery' ? 0.82 - rawT * 0.62 : 0.22 + rawT * 0.62;
    const pulsePt = evalQuad2D(sun.x, sun.y, cx, cy, planet.x, planet.y, pulseT);

    sunPlanetLinks.push({
      id: sp.id,
      sunNodeId: sp.sunNodeId,
      planetNodeId: sp.planetNodeId,
      teamId: sp.teamId,
      kind: sp.kind,
      x1: sun.x,
      y1: sun.y,
      cx,
      cy,
      x2: planet.x,
      y2: planet.y,
      pulseX: pulsePt.x,
      pulseY: pulsePt.y,
    });
  }

  // 5. Project L1/L2/L3 star-system clusters & zero-overlap frameless department titles
  const rawTeams: ProjectedTeamCluster3D[] = [];
  let tMinD = Infinity;
  let tMaxD = -Infinity;
  for (const team of input.scene.teams) {
    const pr = projectSafe(team.pos);
    if (!pr) continue;
    if (pr.depth < tMinD) tMinD = pr.depth;
    if (pr.depth > tMaxD) tMaxD = pr.depth;
    const expand = (focusedSubtreeTeamIds.size === 0 || focusedSubtreeTeamIds.has(team.id)) ? (1 + 0.36 * lodT) : 1;
    const edgePr = projectSafe({ x: team.pos.x + team.clusterRadius * expand, y: team.pos.y, z: team.pos.z });
    const r = edgePr ? Math.max(12, Math.hypot(edgePr.x - pr.x, edgePr.y - pr.y)) : team.clusterRadius * 280;
    rawTeams.push({
      team,
      x: pr.x,
      y: pr.y,
      r,
      depth: pr.depth,
      depthNorm: 0.5,
      labelX: pr.x,
      labelY: pr.y + r + 10,
      showLabel: false,
    });
  }
  const tSpan = Math.max(0.1, tMaxD - tMinD);
  for (const t of rawTeams) {
    t.depthNorm = Math.max(0, Math.min(1, 1 - (t.depth - tMinD) / tSpan));
  }

  const occupied: Array<{ x: number; y: number; w: number; h: number }> = [
    { x: width - 210, y: 26, w: 420, h: 44 },
    { x: 230, y: height - 24, w: 440, h: 40 },
    { x: width - 110, y: height - 24, w: 220, h: 40 },
  ];
  for (const d of domains) {
    occupied.push({
      x: d.labelX,
      y: d.labelY,
      w: estimateLabelWidth(`${d.domain.name} ${d.domain.count}`, 15) + 26,
      h: 24,
    });
  }
  for (const ps of stars) {
    if (ps.star.gradeRank >= 3) {
      occupied.push({ x: ps.x, y: ps.y, w: ps.r * 2 + 14, h: ps.r * 2 + 12 });
    } else if (ps.star.gradeRank === 2) {
      occupied.push({ x: ps.x, y: ps.y, w: ps.r * 2 + 8, h: ps.r * 2 + 8 });
    } else if (!ps.star.isUngrouped && ps.star.orgLevel === 3) {
      occupied.push({ x: ps.x, y: ps.y, w: ps.r * 2 + 3, h: ps.r * 2 + 3 });
    }
  }
  for (const td of rawTeams) {
    occupied.push({ x: td.x, y: td.y, w: td.r * 0.98, h: td.r * 0.98 });
  }

  const totalUngrouped = input.scene.ungroupedCount + input.scene.unknownCount;
  const ungroupedAnchorPr = projectSafe({ x: 0.34, y: 0.64, z: -0.05 });
  const ungroupedCaption = totalUngrouped > 0 && ungroupedAnchorPr && lodT < 0.55
    ? {
        nameText: input.scene.ungroupedLabel,
        countText: String(totalUngrouped),
        x: Math.max(80, Math.min(width - 90, ungroupedAnchorPr.x)),
        y: Math.max(54, Math.min(height - 36, ungroupedAnchorPr.y)),
      }
    : null;
  if (ungroupedCaption) {
    occupied.push({
      x: ungroupedCaption.x,
      y: ungroupedCaption.y,
      w: estimateLabelWidth(`${ungroupedCaption.nameText} ${ungroupedCaption.countText}`, 11) + 16,
      h: 18,
    });
  }

  const overlapsBox = (cx: number, cy: number, bw: number, bh: number): boolean => {
    if (cx - bw * 0.5 < 10 || cx + bw * 0.5 > width - 10 || cy - bh * 0.5 < 16 || cy + bh * 0.5 > height - 10) {
      return true;
    }
    for (const box of occupied) {
      if (Math.abs(cx - box.x) < (bw + box.w) * 0.5 && Math.abs(cy - box.y) < (bh + box.h) * 0.5) {
        return true;
      }
    }
    return false;
  };

  const labelCandidates = [...rawTeams].sort((a, b) => {
    const fA = focusedSubtreeTeamIds.has(a.team.id) ? 0 : 1;
    const fB = focusedSubtreeTeamIds.has(b.team.id) ? 0 : 1;
    if (fA !== fB) return fA - fB;
    const prioA = a.team.orgLevel === 2 ? 0 : a.team.orgLevel === 3 ? 1 : 2;
    const prioB = b.team.orgLevel === 2 ? 0 : b.team.orgLevel === 3 ? 1 : 2;
    return prioA - prioB || b.team.subtreeCount - a.team.subtreeCount || a.team.rank - b.team.rank;
  });

  for (const td of labelCandidates) {
    if (td.team.isDomainCore) {
      td.showLabel = false;
      continue;
    }
    const fs = td.team.orgLevel === 3 ? 10.0 : 11.4;
    const w = Math.ceil(estimateLabelWidth(td.team.displayLabel, fs) + 10);
    const h = td.team.orgLevel === 3 ? 14 : 16;
    const angles = [
      Math.PI * 0.5,
      -Math.PI * 0.5,
      Math.PI * 0.32,
      Math.PI * 0.68,
      -Math.PI * 0.32,
      -Math.PI * 0.68,
      0,
      Math.PI,
    ];
    for (const distMult of [1.06, 1.26, 1.46]) {
      let placed = false;
      for (const ang of angles) {
        const dist = (td.r + 9) * distMult;
        const cx = td.x + Math.cos(ang) * dist;
        const cy = td.y + Math.sin(ang) * dist;
        if (!overlapsBox(cx, cy, w + 4, h + 3)) {
          td.labelX = cx;
          td.labelY = cy;
          td.showLabel = true;
          occupied.push({ x: cx, y: cy, w: w + 4, h: h + 3 });
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
  }

  const teams = rawTeams.sort((a, b) => b.depth - a.depth);

  // 6. Progressive Semantic Zoom Member & Active-Task Labels (Stage 'mid' & 'in')
  const memberLabels: ProjectedMemberLabel3D[] = [];
  if (zoomStage !== 'out') {
    const taskByOwner = new Map<string, string>();
    for (const card of input.cards ?? []) {
      const ownerId = card.agent_owner?.id;
      if (ownerId && card.column !== 'done' && !taskByOwner.has(ownerId)) {
        const shortTitle = card.name.length > 12 ? `${card.name.slice(0, 11)}…` : card.name;
        taskByOwner.set(ownerId, `#${card.seq} ${shortTitle}`);
      }
    }

    const candidateStars = stars
      .filter(ps => {
        if (ps.star.isUngrouped) return false;
        if (focusedSubtreeTeamIds.size > 0) return focusedSubtreeTeamIds.has(ps.star.teamId);
        return ps.x >= 40 && ps.x <= width - 40 && ps.y >= 46 && ps.y <= height - 46;
      })
      .filter(ps => {
        if (zoomStage === 'in') return true;
        return ps.star.gradeRank >= 2 || ps.star.isInteracting || ps.star.visualStatus === 'working';
      })
      .sort((a, b) => {
        const ga = a.star.gradeRank;
        const gb = b.star.gradeRank;
        if (gb !== ga) return gb - ga;
        const wa = a.star.visualStatus === 'working' ? 2 : a.star.isInteracting ? 1 : 0;
        const wb = b.star.visualStatus === 'working' ? 2 : b.star.isInteracting ? 1 : 0;
        return wb - wa || a.star.alias.localeCompare(b.star.alias);
      });

    const memberOccupied: Array<{ x: number; y: number; w: number; h: number }> = [
      { x: width - 210, y: 26, w: 420, h: 44 },
      { x: 230, y: height - 24, w: 440, h: 40 },
      { x: width - 110, y: height - 24, w: 220, h: 40 },
    ];
    if (focusedSubtreeTeamIds.size > 0 && width >= 680) {
      memberOccupied.push({ x: width - 156, y: height * 0.5, w: 316, h: height - 80 });
    }
    for (const d of domains) {
      memberOccupied.push({
        x: d.labelX,
        y: d.labelY,
        w: estimateLabelWidth(`${d.domain.name} ${d.domain.count}`, 15) + 18,
        h: 22,
      });
    }
    for (const td of rawTeams) {
      if (!td.showLabel) continue;
      const fs = td.team.orgLevel === 3 ? 10.0 : 11.4;
      memberOccupied.push({
        x: td.labelX,
        y: td.labelY,
        w: Math.ceil(estimateLabelWidth(td.team.displayLabel, fs) + 12),
        h: 17,
      });
    }
    for (const ps of candidateStars) {
      memberOccupied.push({ x: ps.x, y: ps.y, w: ps.r * 2 + 4, h: ps.r * 2 + 4 });
    }

    const overlapsMemberBox = (cx: number, cy: number, bw: number, bh: number): boolean => {
      if (cx - bw * 0.5 < 10 || cx + bw * 0.5 > width - 10 || cy - bh * 0.5 < 16 || cy + bh * 0.5 > height - 10) {
        return true;
      }
      for (const box of memberOccupied) {
        if (Math.abs(cx - box.x) < (bw + box.w) * 0.5 && Math.abs(cy - box.y) < (bh + box.h) * 0.5) {
          return true;
        }
      }
      return false;
    };

    const maxMemberLabels = zoomStage === 'in' ? 38 : 20;
    const labelAlpha = smoothstep((camera.zoom - 1.30) / 0.35);

    for (const ps of candidateStars) {
      if (memberLabels.length >= maxMemberLabels) break;
      const rawName = ps.star.displayName || ps.star.alias;
      const nameText = rawName.length > 11 ? `${rawName.slice(0, 10)}…` : rawName;
      const badgeText = ps.star.gradeLabel;
      const taskChip = (zoomStage === 'in' || ps.star.gradeRank >= 2 || ps.star.visualStatus === 'working')
        ? (taskByOwner.get(ps.star.nodeId) ?? null)
        : null;
      const mainW = Math.ceil(estimateLabelWidth(`${nameText} ${badgeText}`, 10.2) + 14);
      const chipW = taskChip ? Math.ceil(estimateLabelWidth(taskChip, 9.2) + 12) : 0;
      const w = Math.max(mainW, chipW);
      const h = taskChip ? 25 : 14;

      const cands = [
        { x: ps.x, y: ps.y + ps.r + h * 0.5 + 5 },
        { x: ps.x, y: ps.y - ps.r - h * 0.5 - 5 },
        { x: ps.x + ps.r + w * 0.5 + 7, y: ps.y },
        { x: ps.x - ps.r - w * 0.5 - 7, y: ps.y },
        { x: ps.x + ps.r + w * 0.44 + 6, y: ps.y + ps.r + h * 0.5 + 6 },
        { x: ps.x - ps.r - w * 0.44 - 6, y: ps.y + ps.r + h * 0.5 + 6 },
        { x: ps.x + ps.r + w * 0.44 + 6, y: ps.y - ps.r - h * 0.5 - 6 },
        { x: ps.x - ps.r - w * 0.44 - 6, y: ps.y - ps.r - h * 0.5 - 6 },
        { x: ps.x, y: ps.y + ps.r + h * 0.5 + 15 },
        { x: ps.x, y: ps.y - ps.r - h * 0.5 - 15 },
      ];
      for (const c of cands) {
        if (!overlapsMemberBox(c.x, c.y, w + 4, h + 2)) {
          memberLabels.push({
            nodeId: ps.star.nodeId,
            teamId: ps.star.teamId,
            nameText,
            badgeText,
            taskChip,
            x: c.x,
            y: c.y,
            w,
            h,
            alpha: labelAlpha,
            status: ps.star.visualStatus,
            gradeRank: ps.star.gradeRank,
          });
          memberOccupied.push({ x: c.x, y: c.y, w: w + 4, h: h + 2 });
          break;
        }
      }
    }
  }

  // 7. Project cross-department real collaboration micro-arcs
  const arcs: ProjectedArc3D[] = [];
  for (let i = 0; i < input.scene.flows.length; i++) {
    const fl = input.scene.flows[i];
    const p0 = starDynamicWorld.get(fl.fromNodeId);
    const p1 = starDynamicWorld.get(fl.toNodeId);
    if (!p0 || !p1) continue;

    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const dz = p1.z - p0.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.06) continue;

    const inv2 = Math.max(0.05, Math.hypot(dx, dy));
    const perpX = -dy / inv2;
    const perpY = dx / inv2;
    const bowSign = i % 2 === 0 ? 1 : -1;
    const bowMag = Math.min(0.24, Math.max(0.09, dist * 0.17)) * bowSign;
    const zLift = 0.13 + (i % 3) * 0.03;

    const c1: Vec3 = {
      x: p0.x + dx * 0.32 + perpX * bowMag,
      y: p0.y + dy * 0.32 + perpY * bowMag,
      z: p0.z + dz * 0.32 + zLift,
    };
    const c2: Vec3 = {
      x: p0.x + dx * 0.68 + perpX * bowMag * 0.9,
      y: p0.y + dy * 0.68 + perpY * bowMag * 0.9,
      z: p0.z + dz * 0.68 + zLift,
    };

    const steps = 40;
    const pts: Array<{ x: number; y: number }> = [];
    for (let s = 0; s <= steps; s++) {
      const pr = projectSafe(evalCubic3D(p0, c1, c2, p1, s / steps));
      if (!pr) break;
      pts.push({ x: pr.x, y: pr.y });
    }
    if (pts.length < steps + 1) continue;

    const pathD = pts.map((pt, idx) => `${idx ? 'L' : 'M'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');
    const headT = 0.38 + (((pulsePhase + i * 0.17) % 1) * 0.30);
    const tailLen = 0.28;
    const tailStart = Math.max(0.04, headT - tailLen);
    const tailPoints: Array<{ x: number; y: number }> = [];
    for (let k = 0; k <= 22; k++) {
      const tt = tailStart + ((headT - tailStart) * k) / 22;
      const pr = projectSafe(evalCubic3D(p0, c1, c2, p1, tt));
      if (pr) tailPoints.push({ x: pr.x, y: pr.y });
    }
    const headPr = projectSafe(evalCubic3D(p0, c1, c2, p1, headT));
    const prevPr = projectSafe(evalCubic3D(p0, c1, c2, p1, Math.max(0, headT - 0.018)));
    if (!headPr || !prevPr) continue;
    const headAngle = (Math.atan2(headPr.y - prevPr.y, headPr.x - prevPr.x) * 180) / Math.PI;

    arcs.push({
      id: fl.id,
      fromNodeId: fl.fromNodeId,
      toNodeId: fl.toNodeId,
      fromTeamId: fl.fromTeamId,
      toTeamId: fl.toTeamId,
      kind: fl.kind,
      label: fl.label,
      points: pts,
      pathD,
      headX: headPr.x,
      headY: headPr.y,
      headAngle,
      tailPoints,
    });
  }

  return {
    width,
    height,
    camera,
    zoomStage,
    lodT,
    focusTeamId: focusRoot?.id ?? null,
    focusedSubtreeTeamIds,
    ambientDust,
    domains,
    teams,
    stars,
    hierarchyEdges,
    sunPlanetLinks,
    arcs,
    memberLabels,
    ungroupedCaption,
    stageCenter,
    stats: input.scene.stats,
  };
}

export function hitTestPanorama3D(frame: ProjectedPanorama3DFrame, x: number, y: number): Panorama3DHitResult {
  if (frame.zoomStage !== 'out') {
    let bestStar: ProjectedStar3D | null = null;
    let bestDist = Infinity;
    for (const ps of frame.stars) {
      if (ps.star.isUngrouped) continue;
      if (ps.star.isSunAnchor && ps.star.teamId !== frame.focusTeamId) continue;
      const d = Math.hypot(ps.x - x, ps.y - y);
      if (d <= Math.max(10, ps.r + 6) && d < bestDist) {
        bestDist = d;
        bestStar = ps;
      }
    }
    if (bestStar && !bestStar.star.isSunAnchor) {
      return { kind: 'star', star: bestStar };
    }
  }

  let bestTeam: ProjectedTeamCluster3D | null = null;
  let bestNorm = Infinity;
  for (const td of frame.teams) {
    const hitR = Math.max(20, td.r * 1.06);
    const d = Math.hypot(x - td.x, y - td.y);
    if (d <= hitR) {
      const norm = d / hitR + (td.team.isDomainCore ? 0.12 : 0);
      if (norm < bestNorm) {
        bestNorm = norm;
        bestTeam = td;
      }
    }
  }
  if (bestTeam) return { kind: 'team', team: bestTeam };

  let bestOuter: ProjectedStar3D | null = null;
  let bestScore = Infinity;
  for (const ps of frame.stars) {
    const d = Math.hypot(ps.x - x, ps.y - y);
    if (d <= Math.max(9, ps.r + 6)) {
      const score = d + (1 - ps.depthNorm) * 2;
      if (score < bestScore) {
        bestScore = score;
        bestOuter = ps;
      }
    }
  }
  if (bestOuter) return { kind: 'star', star: bestOuter };
  return null;
}

/**
 * Compute Studio v4 focus state.
 * Final convergence per admin ("就先这样吧，其他不用highlight"):
 * - When `hoveredTeamId` is set (and no search query / status filter):
 *   - Highlights ONLY `hoveredTeamId` itself (ZERO subtree / parent / sibling / cross-dept highlight!).
 *   - `nonMatchDim` stays `1.0` (ZERO heavy background dimming contrast across the rest of the galaxy!).
 * - When `searchQuery` or `statusFilter !== 'all'` is active:
 *   - Filters across matching stars and sets `nonMatchDim = 0.20` so search/filter hits stand out clearly.
 */
export function computePanorama3DFocus(
  scene: Panorama3DScene,
  state: { hoveredTeamId?: string | null; statusFilter: StarFilter; searchQuery: string },
): Panorama3DFocusResult {
  const hoveredTeamId = state.hoveredTeamId?.trim() || null;
  const query = state.searchQuery.trim().toLowerCase();
  const hasFilter = state.statusFilter !== 'all';
  const hasSearch = query.length > 0;
  if (!hoveredTeamId && !hasFilter && !hasSearch) {
    return {
      active: false,
      isHoverOnly: false,
      nonMatchDim: 1.0,
      highlightedNodeIds: new Set(),
      highlightedTeamIds: new Set(),
      calloutNodeIds: [],
      primaryMatchStar: null,
      matchedCount: scene.stars.length,
    };
  }

  const isHoverOnly = Boolean(hoveredTeamId && !hasFilter && !hasSearch);
  if (isHoverOnly && hoveredTeamId) {
    const highlightedTeamIds = new Set<string>([hoveredTeamId]);
    const highlightedNodeIds = new Set<string>();
    let primaryMatchStar: Panorama3DStar | null = null;
    for (const s of scene.stars) {
      if (s.teamId === hoveredTeamId) {
        highlightedNodeIds.add(s.nodeId);
        if (!primaryMatchStar) primaryMatchStar = s;
      }
    }
    return {
      active: true,
      isHoverOnly: true,
      nonMatchDim: 1.0,
      highlightedNodeIds,
      highlightedTeamIds,
      calloutNodeIds: [],
      primaryMatchStar,
      matchedCount: highlightedNodeIds.size,
    };
  }

  const highlightedNodeIds = new Set<string>();
  const highlightedTeamIds = new Set<string>();
  const calloutNodeIds: string[] = [];
  let primaryMatchStar: Panorama3DStar | null = null;

  for (const s of scene.stars) {
    if (hoveredTeamId && s.teamId !== hoveredTeamId) continue;
    if (hasFilter) {
      if (state.statusFilter === 'working' && s.visualStatus !== 'working') continue;
      if (state.statusFilter === 'error' && s.visualStatus !== 'fault' && s.node.status !== 'error') continue;
    }
    if (hasSearch && ![s.displayName, s.alias, s.nodeId, s.node.path ?? '', s.teamName].some(v => v.toLowerCase().includes(query))) {
      continue;
    }
    highlightedNodeIds.add(s.nodeId);
    highlightedTeamIds.add(s.teamId);
    if (!primaryMatchStar) primaryMatchStar = s;
    if (hasSearch && calloutNodeIds.length < 6) calloutNodeIds.push(s.nodeId);
  }

  return {
    active: true,
    isHoverOnly: false,
    nonMatchDim: 0.20,
    highlightedNodeIds,
    highlightedTeamIds,
    calloutNodeIds,
    primaryMatchStar,
    matchedCount: highlightedNodeIds.size,
  };
}

export function computeFlyInCameraForCluster(
  scene: Panorama3DScene,
  teamId: string,
  width: number,
  height: number,
  opts?: { drawerRightPx?: number; drawerBottomPx?: number; currentYaw?: number; currentPitch?: number },
): Panorama3DCamera {
  const tm = scene.teams.find(t => t.id === teamId);
  if (!tm) return PANORAMA_3D_HOME_CAMERA;

  const focusTeams = tm.orgLevel === 2
    ? scene.teams.filter(t => tm.subtreeTeamIds.includes(t.id))
    : [tm];
  let cx3 = 0;
  let cy3 = 0;
  let cz3 = 0;
  let weightSum = 0;
  for (const ft of focusTeams) {
    const w = ft.id === tm.id ? 2.0 : 1.0;
    cx3 += ft.pos.x * w;
    cy3 += ft.pos.y * w;
    cz3 += ft.pos.z * w;
    weightSum += w;
  }
  const targetWorld: Vec3 = {
    x: cx3 / Math.max(1, weightSum),
    y: cy3 / Math.max(1, weightSum),
    z: cz3 / Math.max(1, weightSum),
  };

  const targetZoom =
    tm.orgLevel === 1 ? 1.78
    : tm.childTeamIds.length > 0 ? 1.98
    : 2.22;

  const yaw = opts?.currentYaw ?? PANORAMA_3D_HOME_CAMERA.yaw;
  const pitch = opts?.currentPitch ?? PANORAMA_3D_HOME_CAMERA.pitch;
  const zeroPanCam: Panorama3DCamera = { yaw, pitch, zoom: targetZoom, panX: 0, panY: 0, focusTeamId: tm.id };
  const pr = projectPoint3D(targetWorld, buildCamera3D(zeroPanCam, width, height), { width, height });
  if (!pr) return zeroPanCam;

  const drawerRight = opts?.drawerRightPx ?? 0;
  const drawerBottom = opts?.drawerBottomPx ?? 0;
  const visibleCenterX = (width - drawerRight) * 0.49;
  const visibleCenterY = (height - drawerBottom) * 0.50;

  return clampPanorama3DCamera({
    yaw,
    pitch,
    zoom: targetZoom,
    panX: visibleCenterX - pr.x,
    panY: visibleCenterY - pr.y,
    focusTeamId: tm.id,
  });
}

function cardProgressPct(card: Card): number {
  if (card.column === 'done') return 100;
  const list = card.checklist_count;
  if (list && list.total > 0 && list.done >= 0) {
    return Math.round(Math.min(1, list.done / list.total) * 100);
  }
  return card.column === 'doing' ? 55 : 10;
}

export function buildPanoramaClusterSummary(input: {
  scene: Panorama3DScene;
  frame: ProjectedPanorama3DFrame;
  teamId: string;
  cards?: readonly Card[];
  records?: readonly Exchange[];
  rawTasks?: readonly Task[];
}): PanoramaClusterSummary | null {
  const tm = input.scene.teams.find(t => t.id === input.teamId);
  if (!tm) return null;
  const proj = input.frame.teams.find(pt => pt.team.id === tm.id);

  const subtreeNodeSet = new Set(tm.subtreeNodeIds);
  const starById = new Map(input.scene.stars.map(s => [s.nodeId, s]));
  const clusterStars: Panorama3DStar[] = [];
  for (const nid of tm.subtreeNodeIds) {
    const s = starById.get(nid);
    if (s) clusterStars.push(s);
  }
  clusterStars.sort((a, b) => compareNodesByGrade(a.node, b.node));

  const subTeams = input.scene.teams
    .filter(other => other.id !== tm.id && tm.subtreeTeamIds.includes(other.id))
    .sort((a, b) => a.orgLevel - b.orgLevel || b.subtreeCount - a.subtreeCount);

  const activeTasks: PanoramaClusterTaskItem[] = [];
  for (const c of input.cards ?? []) {
    const ownerId = c.agent_owner?.id;
    if (c.column !== 'done' && ownerId && subtreeNodeSet.has(ownerId)) {
      const ownerStar = starById.get(ownerId);
      activeTasks.push({
        id: c.id,
        code: `#${c.seq}`,
        title: c.name,
        progressPct: cardProgressPct(c),
        ownerLabel: ownerStar?.alias ?? '',
        ownerNodeId: ownerId,
      });
    }
  }

  const taskById = new Map((input.rawTasks ?? []).map(t => [t.task_id, t]));
  const liveFlows: PanoramaClusterFlowItem[] = [];
  for (const rec of input.records ?? []) {
    if (subtreeNodeSet.has(rec.from) || subtreeNodeSet.has(rec.to)) {
      const rawTask = taskById.get(rec.id);
      const preview = (
        rec.files[0]
        || rawTask?.title
        || rawTask?.summary
        || rawTask?.task
        || ''
      ).trim().split('\n')[0].slice(0, 22);
      liveFlows.push({
        id: rec.id,
        fromId: rec.from,
        toId: rec.to,
        fromName: starById.get(rec.from)?.alias ?? rec.from,
        toName: starById.get(rec.to)?.alias ?? rec.to,
        isDelivery: rec.files.length > 0,
        preview,
      });
    }
  }

  const commanderStar = (tm.commanderNodeId ? starById.get(tm.commanderNodeId) ?? null : null) ?? clusterStars[0] ?? null;

  return {
    team: tm,
    anchorX: proj?.x ?? input.frame.stageCenter.x,
    anchorY: proj?.y ?? input.frame.stageCenter.y,
    clusterR: proj?.r ?? 36,
    orgLevel: tm.orgLevel,
    displayName: sanitizeTeamDisplayName(tm.name),
    parentDisplayName: tm.parentTeamName ? sanitizeTeamDisplayName(tm.parentTeamName) : null,
    commanderName: tm.commanderName,
    commanderGrade: tm.commanderGrade,
    commanderStar,
    totalCount: tm.subtreeCount,
    onlineCount: tm.onlineCount,
    workingCount: tm.workingCount,
    faultCount: tm.faultCount,
    l3SubGroupCount: tm.l3SubGroupCount,
    subTeams,
    activeTasks,
    liveFlows,
    members: clusterStars,
  };
}
