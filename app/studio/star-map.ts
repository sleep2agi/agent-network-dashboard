// One authorized network per map. null means explicitly ungrouped; absent means unknown.
import {
  PANORAMA_3D_ZOOM_MAX,
  PANORAMA_3D_ZOOM_MIN,
  PANORAMA_UNKNOWN_ID,
  buildPanorama3DScene,
  classifyStarVisualStatus,
  type StudioDepartmentRow,
} from './star-v4';

export * from './star-v4';

export type StarNode = {
  networkId: string;
  id: string;
  alias: string;
  status?: string;
  grade?: string;
  group?: string;
  label?: string;
  team?: { id: string; name: string; parent?: string; parentId?: string; order?: number; aggregate?: boolean } | null;
  path?: string;
  ownerId?: string;
};
export type StarFilter = 'all' | 'working' | 'error';
export type LiveFlow = { networkId: string; id: string; from: string; to: string; kind: 'task' | 'reply'; at: number };

export type Point = { x: number; y: number; z: number };
const deg = Math.PI / 180;
const focal = 6200;

export const home = { yaw: 0, pitch: -27 * deg, zoom: 1 };
export const zoomLimit = (n: number) => Math.max(PANORAMA_3D_ZOOM_MIN, Math.min(PANORAMA_3D_ZOOM_MAX, n));
export const pitchLimit = (n: number) => Math.max(-52 * deg, Math.min(45 * deg, n));
export const horizon = 0.555;

export function camera({ yaw, pitch, zoom }: typeof home, w: number, h: number) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const u = Math.cos(pitch);
  const v = Math.sin(pitch);
  return ({ x, y, z }: Point) => {
    const d = z * c - x * s;
    const depth = d * u + y * v;
    const k = (zoom * focal) / (focal - depth);
    return { x: w * (0.5 + ((x * c + z * s) * k) / 1200), y: h * (horizon + ((y * u - d * v) * k) / 650), z: depth, k };
  };
}

export function hit<T extends Point & { r: number }>(points: T[], x: number, y: number) {
  // Reverse painter order: an occluded point must not steal a click.
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i];
    if ((p.x - x) ** 2 + (p.y - y) ** 2 <= p.r ** 2) return p;
  }
}

export function arc(a: Point, b: Point, t: number) {
  const bend = t * (1 - t);
  return {
    x: a.x + (b.x - a.x) * t - (b.y - a.y) * bend * 0.55,
    y: a.y + (b.y - a.y) * t + (b.x - a.x) * bend * 0.55,
    z: a.z + (b.z - a.z) * t + 480 * bend,
  };
}

export function starMap(
  networkId: string,
  nodes: readonly StarNode[],
  departments?: readonly StudioDepartmentRow[],
) {
  const scene = buildPanorama3DScene({ networkId, nodes, departments });
  const teams = [
    ...scene.teams.map(t => ({
      key: `team:${t.id}`,
      id: t.id,
      drillKey: t.drillDeptId ? `team:${t.drillDeptId}` : `team:${t.id}`,
      parent: t.parentTeamName ?? t.parentName ?? undefined,
      name: t.name,
      cleanName: t.cleanName,
      count: t.count,
      subtreeCount: t.subtreeCount,
      orgLevel: t.orgLevel,
      isDomainCore: t.isDomainCore,
      pos: t.pos,
      clusterRadius: t.clusterRadius,
      rings: 0 as const,
      dust: false as const,
    })),
    ...(scene.ungroupedCount > 0
      ? [{
          key: 'ungrouped',
          id: 'ungrouped',
          drillKey: 'ungrouped',
          parent: undefined,
          name: scene.ungroupedLabel,
          cleanName: scene.ungroupedLabel,
          count: scene.ungroupedCount,
          subtreeCount: scene.ungroupedCount,
          orgLevel: 0 as const,
          isDomainCore: false,
          pos: { x: 0, y: 0, z: -0.08 },
          clusterRadius: 0,
          rings: 0 as const,
          dust: true as const,
        }]
      : []),
    ...(scene.unknownCount > 0
      ? [{
          key: PANORAMA_UNKNOWN_ID,
          id: PANORAMA_UNKNOWN_ID,
          drillKey: PANORAMA_UNKNOWN_ID,
          parent: undefined,
          name: '归属未知',
          cleanName: '归属未知',
          count: scene.unknownCount,
          subtreeCount: scene.unknownCount,
          orgLevel: 0 as const,
          isDomainCore: false,
          pos: { x: 0, y: 0, z: -0.08 },
          clusterRadius: 0,
          rings: 0 as const,
          dust: true as const,
        }]
      : []),
  ];

  const stars = scene.stars.map(s => ({
    node: s.node,
    team: s.isUngrouped ? s.teamId : `team:${s.teamId}`,
    x: s.pos.x,
    y: s.pos.y,
    z: s.pos.z,
    r: s.baseRadius,
    gradeRank: s.gradeRank,
    gradeLabel: s.gradeLabel,
    isUngrouped: s.isUngrouped,
    isSunAnchor: s.isSunAnchor,
    isInteracting: s.isInteracting,
    dust: s.isUngrouped,
  }));

  return { scene, stars, teams };
}

export function matchesStar(node: StarNode, query: string, filter: StarFilter) {
  const q = query.trim().toLowerCase();
  const vs = classifyStarVisualStatus(node.status);
  const statusOk =
    filter === 'all'
    || (filter === 'working' && (node.status === 'working' || vs === 'working'))
    || (filter === 'error' && (node.status === 'error' || vs === 'fault'));
  return (
    statusOk
    && (!q
      || [
        node.alias,
        node.id,
        node.path,
        node.label,
        node.team?.name ?? (node.team === null ? '未分组' : '归属未知'),
      ].some(s => s?.toLowerCase().includes(q)))
  );
}

// Only fresh, directed observer events. The parent supplies the live clock, never snapshot edges.
export function visibleFlows(networkId: string, ids: ReadonlySet<string>, events: readonly LiveFlow[], now: number) {
  const seen = new Set<string>();
  const flows: (LiveFlow & { count: number })[] = [];
  for (const e of [...events].sort((a, b) => b.at - a.at)) {
    if (
      e.networkId !== networkId
      || !e.id
      || !(now >= e.at && now - e.at < 2000)
      || e.from === e.to
      || !ids.has(e.from)
      || !ids.has(e.to)
    ) {
      continue;
    }
    const key = `${e.kind}:${e.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = flows.find(f => f.from === e.from && f.to === e.to && f.kind === e.kind);
    if (existing) existing.count++;
    else if (flows.length < 3) flows.push({ ...e, count: 1 });
  }
  return flows;
}
