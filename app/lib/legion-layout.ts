/**
 * 军团（组织架构图）布局 —— #1636 / owner 2026-10-25 指令。
 *
 * 客户端目前只有「部门/成员管理」，没有可对齐的组织图，所以这张图是
 * Dashboard 单独做的：把 Hub 通讯录投影（人 → 部门 → 名下 Agent）画成
 * 三层同心环。布局必须是**纯函数**，理由和 requirements-paging 一样：
 * 角度分配、分组顺序、Agent 扇形这些只要错一点，画出来就是一堆重叠的圆，
 * 而「截图里看着还行」不能当断言。所以坐标在这里算，行为在
 * legion-layout.test.mjs 里钉住，组件只负责把它们画出来。
 *
 * v3（2026-10-25 晚）支持**任意深度的真实部门树**。客户端用的是
 * `GET /api/networks/{id}/departments`（`src/org-api.ts`），带 parent_id /
 * leader_user_id / 成员表；只按 `person.department.name` 分组画出来的是
 * 「人按部门名分堆」，不是编制。现在两种输入共用一套递归分配：
 *   - 传了 `departments` → 按树递归，半径随深度从 0.30 递增到 0.50；
 *   - 没传（老 Hub 404）→ 合成一层扁平部门，几何与 v2 一致（回退不是降级）。
 *
 * 坐标约定：以 (0,0) 为圆心、半径 1 为最外环的归一化平面；
 * angle 从 12 点方向起顺时针（0 = 正上方）。
 *   x = r * sin(angle)
 *   y = -r * cos(angle)
 */

import { LEGION_LABEL_PEOPLE } from './legion-view-constants';

export type LegionNodeKind = 'core' | 'group' | 'person' | 'agent';

export interface LegionPerson {
  user_id: string;
  username: string;
  display_name: string;
  role: string;
  department: { id: string; name: string } | null;
  agents: LegionAgentRef[];
}

export interface LegionAgentRef {
  node_id: string;
  alias: string;
  department_id?: string | null;
  updated_at?: string;
  lifecycle_state?: string | null;
}

/** Hub `/api/networks/{id}/departments` 的一行（客户端 `src/org-model.ts` 同构）。 */
export interface LegionDepartment {
  id: string;
  name: string;
  parent_id?: string | null;
  leader_user_id?: string | null;
  sort?: number;
}

/** Hub 成员表的落位（members: [{ user_id, department_id }]）。 */
export interface LegionMember {
  user_id: string;
  department_id: string | null;
}

export interface LegionInput {
  people: LegionPerson[];
  /** 不属于任何人的 Agent（Hub 的 agents_without_owner）。 */
  orphans?: LegionAgentRef[];
  /** 真实部门树；缺省或空数组时回退到扁平分组。 */
  departments?: LegionDepartment[];
  /** 成员落位表；缺省时用 `person.department.id`。 */
  members?: LegionMember[];
  /** 圆心标题，默认「军团」。 */
  title?: string;
  /**
   * 已折叠的部门节点 id（形如 `dept:<department_id>`）。折叠的部门不再
   * 递归展开下级，扇区只保留最小份额，把角度让给同级的其它部门。
   * 传的是**布局节点 id**而不是 Hub 的 department_id，避免两个命名空间混用。
   */
  collapsed?: string[];
}

export interface LegionNode {
  id: string;
  kind: LegionNodeKind;
  label: string;
  sublabel?: string;
  /** 0 圆心 / 1 部门 / 2 人 / 3 Agent */
  ring: 0 | 1 | 2 | 3;
  /** 部门在树里的层级（1 = 顶层部门）；人 / Agent / 圆心为 undefined。 */
  depth?: number;
  angle: number;
  radius: number;
  x: number;
  y: number;
  parentId: string | null;
  /** 该人 / 该部门名下 Agent 数（Agent 节点为 0）。 */
  agentCount: number;
  /** 该部门子树里的人数（含下级部门）；非部门节点为 0。 */
  memberCount: number;
  /** 部门负责人显示名；没配负责人时 undefined。 */
  leader?: string;
  /** 排序键，保证同一份输入永远得到同一张图。 */
  order: number;
  /** 仅部门节点：该部门在圆环上占的弧度与起点（顺时针，0 = 12 点）。 */
  span?: number;
  spanStart?: number;
  /** 仅部门节点：下级是否被折叠。 */
  collapsed?: boolean;
  /** 折叠时藏起来的子树人数 / Agent 数（用于画「+N」角标）。 */
  hiddenMembers?: number;
  hiddenAgents?: number;
  /** 大规模外环（>180 Agent）在 3D 轨道塔里的垂直抖动衰减系数（默认 1）。 */
  jitterScale?: number;
}

export interface LegionEdge {
  id: string;
  from: string;
  to: string;
}

export interface LegionLayout {
  nodes: LegionNode[];
  edges: LegionEdge[];
  stats: { groups: number; people: number; agents: number; orphans: number; depth: number; collapsed: number };
  /** 每个环的归一化半径，供组件画参考圆。 */
  rings: { ring: 1 | 2 | 3; radius: number }[];
}

export const UNGROUPED = '未分组';
export const ORPHAN_GROUP = '无主 Agent';
/** Agent 自报了一个部门 id，但当前部门树里没有它：不能吞掉，也不能并入真实部门。 */
export const UNKNOWN_DEPT = '未知部门';

/** 环半径：部门贴近圆心，人第二层，Agent 在最外。 */
export const RING_RADIUS = { core: 0, group: 0.5, person: 0.84, agent: 1 } as const;
/**
 * 多层部门时，最内层（depth 1）到最外层（最深）的半径带。0.26→0.54：
 * 0.30→0.50 在 375px 屏上只留 29px 环差，而部门圆直径 44px，父子部门
 * 会叠在一起；拉开到 0.28 环差后窄屏才放得下（节点半径同时按屏幕缩放）。
 */
// 部门环整体外移：生产 13 个部门，内圈 0.34 会被压成「顶部一团」。
const DEPT_BAND = { inner: 0.56, outer: 0.74 } as const;

/** Agent 扇形：相邻 Agent 的角度间隔与最大半宽。 */
const AGENT_STEP = 0.075;
// 一个人名下可能有 20+ 个 Agent：原来 0.2 rad 的上限会把它们挤成一坨，
// 放到 0.42 rad（约 24°），并配合多圈半径错开。
const AGENT_MAX_HALF_WIDTH = 0.42;
/** 同一 owner 的 Agent 交替落在两个半径上：纯角度摊开在窄屏仍会互相压住。 */
const AGENT_RING_ALT = 0.9;

const TAU = Math.PI * 2;

function polar(radius: number, angle: number): { x: number; y: number } {
  return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle) };
}

/** 角度按 12 点起顺时针增长；排序与比较都走这里，避免 -π/π 处的跳变。 */
function normalize(angle: number): number {
  const a = angle % TAU;
  return a < 0 ? a + TAU : a;
}

interface DeptNode {
  id: string;
  label: string;
  parentId: string | null;
  depth: number;
  sort: number;
  leader?: string;
  children: DeptNode[];
  people: LegionPerson[];
  orphans: LegionAgentRef[];
  weight: number;
  memberCount: number;
  agentCount: number;
}

function personName(person: LegionPerson): string {
  return person.display_name || person.username;
}

/** 深度优先算 weight / memberCount / agentCount（子树口径）。 */
function measure(node: DeptNode): void {
  node.memberCount = node.people.length;
  node.agentCount = node.people.reduce((n, p) => n + p.agents.length, 0) + node.orphans.length;
  for (const child of node.children) {
    measure(child);
    node.memberCount += child.memberCount;
    node.agentCount += child.agentCount;
  }
  // 权重用人数，空部门也占一档，否则它会被挤成看不见的一条线。
  node.weight = Math.max(node.memberCount + node.orphans.length * 0.5, 1);
}

/**
 * 建树。扁平回退时合成一层部门节点，parentId = 'core'。
 * 输入顺序不影响输出：部门按 sort → 名称排，人按显示名排。
 */
function buildTree(input: LegionInput): { roots: DeptNode[]; depth: number } {
  const depts = input.departments ?? [];
  const peopleById = new Map(input.people.map(p => [p.user_id, p]));
  const placement = new Map<string, string | null>();
  for (const person of input.people) placement.set(person.user_id, person.department?.id ?? null);
  for (const m of input.members ?? []) {
    if (peopleById.has(m.user_id)) placement.set(m.user_id, m.department_id ?? null);
  }

  let maxDepth = 1;

  if (depts.length > 0) {
    const byId = new Map<string, DeptNode>();
    for (const d of depts) {
      byId.set(d.id, {
        id: `dept:${d.id}`,
        label: d.name,
        parentId: d.parent_id ?? null,
        depth: 1,
        sort: d.sort ?? 0,
        leader: d.leader_user_id
          ? (() => {
              const p = input.people.find(x => x.user_id === d.leader_user_id);
              return p ? personName(p) : undefined;
            })()
          : undefined,
        children: [],
        people: [],
        orphans: [],
        weight: 1,
        memberCount: 0,
        agentCount: 0,
      });
    }
    const orphans: DeptNode[] = [];
    for (const node of byId.values()) {
      const parent = node.parentId ? byId.get(node.parentId) : undefined;
      if (parent) parent.children.push(node);
      else orphans.push(node);
    }
    for (const person of input.people) {
      const deptId = placement.get(person.user_id);
      const node = deptId ? byId.get(deptId) : undefined;
      const target =
        node ??
        orphans.find(n => n.id === 'dept:none') ??
        (() => {
          const created: DeptNode = {
            id: 'dept:none', label: UNGROUPED, parentId: null, depth: 1, sort: 0,
            children: [], people: [], orphans: [], weight: 1, memberCount: 0, agentCount: 0,
          };
          orphans.push(created);
          return created;
        })();
      target.people.push(person);
    }
    // 无主 Agent（Hub agents_without_owner）同样必须落进这张树。
    // 旧实现只在这个分支放 people 就 return，2D/3D 因此漏画整类 Agent。
    // 归属优先级：Agent 自己的 department_id → 真实部门；null → 无主 Agent 组；
    // 非空但部门树没定义 → 保留一个「未知部门」组，不静默并进别的部门。
    // 合成 id 必须让开真实部门 id：Hub 数据里出现 id='orphans' 的概率不为零，
    // 撞上就会把真实部门和无主 Agent 并成一个节点。
    const taken = new Set([...byId.values()].map(n => n.id));
    const synthetic = new Map<string, DeptNode>();
    const orphanRoot = (key: string, base: string, label: string): DeptNode => {
      const existing = synthetic.get(key);
      if (existing) return existing;
      let id = base, suffix = 2;
      while (taken.has(id)) id = `${base}~${suffix++}`;
      taken.add(id);
      const created: DeptNode = {
        id, label, parentId: null, depth: 1, sort: 0,
        children: [], people: [], orphans: [], weight: 1, memberCount: 0, agentCount: 0,
      };
      orphans.push(created);
      synthetic.set(key, created);
      return created;
    };
    // 未知部门（agent 的 department_id 在部门树里查不到）：**聚合为一个分组**。
    //
    // 2026-11-11（#3070）：旧实现按 id 各建一组，脏数据下 50 个不同未知 id 会让
    // 2D/3D 根环从 14 组涨到 63 组（每扇区 ≈3.4°，标签重新糊成一团）。
    // 原始 id 不丢：agent.department_id 仍在，详情/搜索/URL 都可查。
    const unknownAgg: { node: DeptNode | null; ids: Set<string> } = { node: null, ids: new Set() };
    const unknownGroup = (): DeptNode => {
      if (!unknownAgg.node) {
        unknownAgg.node = orphanRoot('unknown:agg', 'dept:unknown', `${UNKNOWN_DEPT} · 未登记`);
      }
      return unknownAgg.node;
    };
    for (const agent of [...(input.orphans ?? [])].sort((a, b) => a.alias.localeCompare(b.alias, 'zh-Hans-CN') || a.node_id.localeCompare(b.node_id))) {
      const deptId = agent.department_id;
      const dept = deptId ? byId.get(deptId) : undefined;
      let target: DeptNode;
      if (dept) {
        target = dept;
      } else if (deptId) {
        target = unknownGroup();
        unknownAgg.ids.add(deptId);
      } else {
        target = orphanRoot('none', 'dept:orphans', ORPHAN_GROUP);
      }
      target.orphans.push(agent);
    }
    if (unknownAgg.node) {
      // 标签必须是**数量在前**：2D 在窄屏按盘半径截断标签
      // （page.tsx: label.slice(0, r>=24?4 : r>=12?3 : 2)），
      // 写成「未知部门 · N 个未登记」时 390 上只剩「未知部」——数量被截掉，
      // 等于修了聚合、又丢了「有多少」这个核心信息。
      // 数量在前：390 截到 2~4 字符时仍保留数字（如「50」「50 个」）。
      unknownAgg.node.label = `${unknownAgg.ids.size} 个`;
    }
    // 部门存在但一个人都没有：仍然画出来（编制的空位也是信息）。
    const roots = [...orphans];
    // 部门 id 里找不到 parent 的，按顶层处理（Hub 数据脏时不能整棵树消失）。
    const assignDepth = (node: DeptNode, depth: number) => {
      node.depth = depth;
      maxDepth = Math.max(maxDepth, depth);
      node.children.sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, 'zh-Hans-CN'));
      for (const child of node.children) assignDepth(child, depth + 1);
    };
    for (const root of roots) assignDepth(root, 1);
    for (const root of roots) measure(root);
    for (const root of roots) {
      root.people.sort((a, b) => personName(a).localeCompare(personName(b), 'zh-Hans-CN') || a.user_id.localeCompare(b.user_id));
    }
    return { roots, depth: maxDepth };
  }

  // ── 回退：只有通讯录，按 department.name 合成一层 ──
  const map = new Map<string, DeptNode>();
  for (const person of input.people) {
    const id = person.department ? `dept:${person.department.id}` : 'dept:none';
    const label = person.department?.name ?? UNGROUPED;
    const node = map.get(id) ?? {
      id, label, parentId: null, depth: 1, sort: 0,
      children: [], people: [], orphans: [], weight: 1, memberCount: 0, agentCount: 0,
    };
    node.people.push(person);
    map.set(id, node);
  }
  const orphanList = input.orphans ?? [];
  if (orphanList.length > 0) {
    map.set('dept:orphans', {
      id: 'dept:orphans', label: ORPHAN_GROUP, parentId: null, depth: 1, sort: 0,
      children: [], people: [], orphans: orphanList, weight: 1, memberCount: 0, agentCount: 0,
    });
  }
  const roots = [...map.values()];
  const rank = (n: DeptNode) => (n.id === 'dept:orphans' ? 2 : n.id === 'dept:none' ? 1 : 0);
  roots.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label, 'zh-Hans-CN'));
  for (const root of roots) {
    root.people.sort((a, b) => personName(a).localeCompare(personName(b), 'zh-Hans-CN') || a.user_id.localeCompare(b.user_id));
    measure(root);
  }
  return { roots, depth: 1 };
}

/** 深度 → 半径。一层时保持 v2 的 0.5，多层时在最内 0.30 与 0.50 之间插值。 */
/** 部门节点在世界坐标里的半径：层级越深越小（内层环会挤，必须收）。 */
export function deptWorldRadius(depth: number): number {
  return depth <= 1 ? 0.05 : 0.042;
}

function deptRadius(depth: number, maxDepth: number, groupRadius?: number): number {
  if (maxDepth <= 1) return groupRadius ?? RING_RADIUS.group;
  const t = (depth - 1) / (maxDepth - 1);
  return DEPT_BAND.inner + (DEPT_BAND.outer - DEPT_BAND.inner) * t;
}

interface Slot {
  weight: number;
  apply: (start: number, span: number) => void;
}

/**
 * 按权重切扇区，但每项保底一小段（0.12 rad）：否则某个 1 人的子部门
 * 在几十人的网络里会退化成 0.01 弧度，人和标签全部叠死。
 */
function distribute(slots: Slot[], start: number, span: number): void {
  if (slots.length === 0) return;
  // 部门节点直径约 0.104（世界坐标），内层环半径只有 0.26：0.22 rad 的扇区
  // 只有 0.057 弧长，6 个一级部门会互相叠住（admin 截图里名字全糊在中心）。
  // 下限按「弧长 ≥ 1.4 个节点直径」估算：0.104*1.4/0.26 ≈ 0.56，取其 0.8 倍。
  const minShare = Math.min(0.45, (span / slots.length) * 0.6);
  const reserved = minShare * slots.length;
  const flexible = Math.max(0, span - reserved);
  const roots = slots.map(s => Math.sqrt(Math.max(0, s.weight)));
  const totalWeight = roots.reduce((n, w) => n + w, 0) || 1;
  let cursor = start;
  for (let i = 0; i < slots.length; i++) {
    const width = minShare + flexible * (roots[i] / totalWeight);
    slots[i].apply(cursor, width);
    cursor += width;
  }
}

export interface LegionAgentBands {
  bandCount: number;
  innerBand: number;
  outerBand: number;
  sparse: boolean;
}

/**
 * 动态外环容量模型：
 * - `<80`（稀疏）与 `80..180`（中小规模）维持原有 3 档 `[0.86..1.00]` 视觉韵律；
 * - `>180`（覆盖 240 / 340 / 500+）突破固定 4 档上限，按每环 ≤64 个 Agent 动态扩环，
 *   保持 `0.062` 世界单位径向环距，使 2D 与 3D 两侧切向/径向净距随规模同步扩容。
 */
export function computeLegionAgentBands(agentCount: number): LegionAgentBands {
  const sparse = agentCount < 80;
  if (agentCount <= 180) {
    return { bandCount: 3, innerBand: 0.86, outerBand: 1, sparse };
  }
  const bandCount = Math.max(4, Math.ceil(agentCount / 64));
  const innerBand = 0.88;
  const outerBand = Number((innerBand + (bandCount - 1) * 0.062).toFixed(4));
  return { bandCount, innerBand, outerBand, sparse: false };
}

/** 排布选项。
 *  projected=true 时角度按「投影后的弧长」均分（3D 画布把 y 压扁约 30%，需补偿）；
 *  2D 是正视图，用等角均分才均匀。默认 false = 2D 行为，3D 页显式传 true。 */
export interface LegionLayoutOptions {
  projected?: boolean;
  /**
   * 单层编制（maxDepth ≤ 1）时第一圈部门的半径，默认 RING_RADIUS.group (0.5)。
   * `.606`：官网 hero 的示例数据是「核心 + 一圈 6 个部门」，核心按 0.22H 放大后
   * 0.5 的环会压到核心环上（负责人截图反馈「财务被核心环挡住」）⇒ demo 用 0.72。
   */
  groupRadius?: number;
}

export function buildLegionLayout(input: LegionInput, options: LegionLayoutOptions = {}): LegionLayout {
  const projected = options.projected === true;
  const { roots, depth } = buildTree(input);
  const nodes: LegionNode[] = [];
  const edges: LegionEdge[] = [];
  const collapsed = new Set(input.collapsed ?? []);
  const title = input.title ?? '军团';
  const ownedAgentCount = input.people.reduce((n, p) => n + p.agents.length, 0);
  const orphanCount = input.orphans?.length ?? 0;
  // 「这张图上画了多少 Agent」：无主 Agent 也要算，否则圆心/导出副标题
  // 与画布上的点数量对不上（统计 1、图上 4）。
  const agentCount = ownedAgentCount + orphanCount;
  let order = 0;

  nodes.push({
    id: 'core', kind: 'core', label: title, ring: 0, angle: 0, radius: 0,
    ...polar(0, 0), parentId: null, agentCount, memberCount: input.people.length, order: order++,
  });

  const emitDept = (node: DeptNode, start: number, span: number, parentId: string) => {
    // 部门多的时候（生产 13 个）挤在内层环上会互相压：同层交替错开一点半径，
    // 形成两条细环，圆心文字不再叠在一起。
    const radius = deptRadius(node.depth, depth, options.groupRadius) + (node.depth === 1 && order % 2 === 1 ? 0.11 : 0);
    const center = start + span / 2;
    const isCollapsed = collapsed.has(node.id) && (node.children.length > 0 || node.people.length > 0 || node.orphans.length > 0);
    nodes.push({
      id: node.id, kind: 'group', label: node.label,
      // 聚合的未知部门：标签只有「N 个」（窄屏截断安全），语义放这里——
      // 详情面板会渲染 group.sublabel，所以「未登记部门」在可见面上仍存在。
      // 注意：**只给 group 追加**。agent 的 sublabel 是头像地址（getAvatarUrl），
      // 追加文字会把头像变成裂图（单测有 @ 前缀断言兜底）。
      sublabel: (node.memberCount > 0 ? `${node.memberCount} 人 · ${node.agentCount} Agent` : `${node.agentCount} Agent`)
        + (node.id.startsWith('dept:unknown') ? ' · 未登记部门' : ''),
      ring: 1, depth: node.depth, angle: normalize(center), radius,
      ...polar(radius, center),
      parentId, agentCount: node.agentCount, memberCount: node.memberCount, leader: node.leader,
      order: order++, span, spanStart: normalize(start),
      ...(isCollapsed ? { collapsed: true, hiddenMembers: node.memberCount, hiddenAgents: node.agentCount } : {}),
    });
    edges.push({ id: `${parentId}->${node.id}`, from: parentId, to: node.id });
    // 折叠：下钻到此为止。节点本身仍占一个最小扇区（distribute 的 0.12 下限），
    // 剩下的角度按权重分给同级——否则折叠只是「藏起来」，玻璃般的大空弧还在。
    if (isCollapsed) return;

    const slots: Slot[] = [];
    for (const child of node.children) {
      slots.push({ weight: collapsed.has(child.id) ? 1 : child.weight, apply: (s, w) => emitDept(child, s, w, node.id) });
    }
    // 部门自己的直属成员与人一起切扇区：先子部门、后直属，和客户端列表顺序一致。
    for (const person of node.people) {
      slots.push({ weight: 1, apply: (s, w) => emitPerson(person, s + w / 2, node.id) });
    }
    for (const agent of node.orphans) {
      slots.push({ weight: 0.5, apply: (s, w) => emitOrphan(agent, s + w / 2, node.id) });
    }
    distribute(slots, start, span);
  };

  const emitPerson = (person: LegionPerson, angle: number, parentId: string) => {
    const personId = `person:${person.user_id}`;
    nodes.push({
      id: personId, kind: 'person', label: personName(person),
      sublabel: `@${person.username}`, ring: 2, angle: normalize(angle), radius: RING_RADIUS.person,
      ...polar(RING_RADIUS.person, angle),
      parentId, agentCount: person.agents.length, memberCount: 0, order: order++,
    });
    edges.push({ id: `${parentId}->${personId}`, from: parentId, to: personId });

    const agents = person.agents
      .slice()
      .sort((a, b) => a.alias.localeCompare(b.alias, 'zh-Hans-CN') || a.node_id.localeCompare(b.node_id));
    const half = agents.length <= 1 ? 0 : Math.min(((agents.length - 1) / 2) * AGENT_STEP, AGENT_MAX_HALF_WIDTH);
    agents.forEach((agent, index) => {
      const offset = agents.length === 1 ? 0 : -half + (2 * half * index) / (agents.length - 1);
      const agentAngle = angle + offset;
      const agentRadius = RING_RADIUS.agent * (index % 2 === 0 ? 1 : AGENT_RING_ALT);
      const agentId = `agent:${agent.node_id}`;
      nodes.push({
        id: agentId, kind: 'agent', label: agent.alias, ring: 3,
        angle: normalize(agentAngle), radius: agentRadius,
        ...polar(agentRadius, agentAngle),
        parentId: personId, agentCount: 0, memberCount: 0, order: order++,
      });
      edges.push({ id: `${personId}->${agentId}`, from: personId, to: agentId });
    });
  };

  const emitOrphan = (agent: LegionAgentRef, angle: number, parentId: string) => {
    const agentId = `agent:${agent.node_id}`;
    nodes.push({
      id: agentId, kind: 'agent', label: agent.alias, ring: 3,
      angle: normalize(angle), radius: RING_RADIUS.agent,
      ...polar(RING_RADIUS.agent, angle),
      parentId, agentCount: 0, memberCount: 0, order: order++,
    });
    edges.push({ id: `${parentId}->${agentId}`, from: parentId, to: agentId });
  };

  distribute(
    roots.map(root => ({
      weight: collapsed.has(root.id) ? 1 : root.weight,
      apply: (s: number, w: number) => emitDept(root, s, w, 'core'),
    })),
    0,
    TAU,
  );

  // Agent 外层均匀铺满整圈：按所属成员方位排序后再均分。否则一个部门占
  // 9/16 人时，它的几百个 Agent 会全挤在同一侧（admin 截图里的「半边糊、半边空」）。
  //
  // 环带与角度（2026-11-07 实测定稿）：331 个 Agent 原来挤在 3 档上，每档约 110 个，
  // 相邻点屏幕间距中位 9.5px 而头像直径 12.4px → 125 对叠压、最狠一对几乎完全重合。
  // 现在：每档 ≤110 个（331 个时 4 档）、半径 0.86→1.04（径向间距 0.06 ≈ 17px 屏幕）、
  // 头像随规模收缩，实测降到 34 对。同部门 Agent 仍按 parentId 排序后连续分配，方位不变。
  const agentNodes = nodes.filter(n => n.kind === 'agent');
  let outerAgentBand = 1;
  if (agentNodes.length > 1) {
    const byIdMap = new Map(nodes.map(n => [n.id, n]));
    agentNodes.sort((a, b) => {
      const pa = byIdMap.get(a.parentId ?? '')?.angle ?? 0;
      const pb = byIdMap.get(b.parentId ?? '')?.angle ?? 0;
      return pa - pb || a.order - b.order;
    });
    const { bandCount, innerBand, outerBand, sparse } = computeLegionAgentBands(agentNodes.length);
    outerAgentBand = outerBand;
    const step = bandCount > 1 ? (outerBand - innerBand) / (bandCount - 1) : 0;
    // 每档实际落入的槽位数精确整除计数，消除 n % bandCount !== 0 时 12 点接缝处的半槽挤撞。
    const bandTotals = Array.from(
      { length: bandCount },
      (_, b) => Math.floor((agentNodes.length - 1 - b) / bandCount) + 1,
    );
    const jitterScale = agentNodes.length > 180 ? Math.max(0.18, 90 / agentNodes.length) : undefined;
    // 角度不能均分：3D 投影把 y 压扁约 30%，按投影椭圆弧长均分可消除左右两端挤压。
    const q = 0.68;
    const SAMPLES = 720;
    const cum: number[] = [0];
    for (let k = 1; k <= SAMPLES; k += 1) {
      const th = (k / SAMPLES) * TAU;
      cum.push(cum[k - 1] + Math.hypot(Math.cos(th), q * Math.sin(th)));
    }
    const totalArc = cum[SAMPLES];
    const angleAtArc = (fraction: number) => {
      const wrapped = ((fraction % 1) + 1) % 1;
      const target = wrapped * totalArc;
      let lo = 0;
      let hi = SAMPLES;
      while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < target) lo = mid; else hi = mid;
      }
      const span = cum[hi] - cum[lo] || 1;
      return ((lo + (target - cum[lo]) / span) / SAMPLES) * TAU;
    };
    agentNodes.forEach((agent, i) => {
      const band = i % bandCount;
      const slot = Math.floor(i / bandCount);
      const slotsInBand = Math.max(1, bandTotals[band]);
      // 交错：奇数档整体偏移半个槽位，形成蜂窝错位排布。
      const stagger = band % 2 === 0 ? 0 : 0.5;
      // 小规模（<80）保持按节点序号等角均分（满足既有单测等角步进契约）；
      // 密集规模（≥80）在 2D 下用按档精确半槽蜂窝等角排布，3D 下用椭圆弧长补偿半槽排布。
      const angle = normalize(sparse
        ? ((i + 0.5) / agentNodes.length) * TAU
        : !projected
          ? ((slot + 0.5 + stagger) / slotsInBand) * TAU
          : angleAtArc((slot + 0.5 + stagger) / slotsInBand));
      const radius = RING_RADIUS.agent * (innerBand + step * band);
      agent.angle = angle;
      agent.radius = radius;
      if (jitterScale !== undefined) agent.jitterScale = jitterScale;
      const pt = polar(radius, angle);
      agent.x = pt.x;
      agent.y = pt.y;
    });
  }

  return {
    nodes,
    edges,
    stats: {
      groups: roots.length + countDescendants(roots),
      people: input.people.length,
      agents: agentCount,
      orphans: orphanCount,
      depth,
      collapsed: nodes.filter(n => n.kind === 'group' && n.collapsed).length,
    },
    rings: [
      { ring: 1, radius: deptRadius(1, depth, options.groupRadius) },
      { ring: 2, radius: RING_RADIUS.person },
      { ring: 3, radius: RING_RADIUS.agent * outerAgentBand },
    ],
  };
}

function countDescendants(roots: DeptNode[]): number {
  let n = 0;
  const walk = (node: DeptNode) => {
    for (const child of node.children) {
      n += 1;
      walk(child);
    }
  };
  roots.forEach(walk);
  return n;
}

/**
 * 归一化坐标 → 像素。组件在 ResizeObserver 里拿到容器尺寸后调用；
 * radiusFactor 留出标签外沿的空白（0.84 意味着最外环贴到 84% 半径）。
 */
export function toPixel(
  node: { x: number; y: number },
  size: { width: number; height: number },
  radiusFactor = 0.92,
): { x: number; y: number } {
  const radius = (Math.min(size.width, size.height) / 2) * radiusFactor;
  return {
    x: size.width / 2 + node.x * radius,
    y: size.height / 2 + node.y * radius,
  };
}


/**
 * 找某个节点最近的**真实**部门祖先（Agent/成员 → 所属部门）。
 *
 * 为什么不直接看 parentId：`未分组` 与 `无主 Agent` 是合成分组，它们不是部门；
 * 对这两个分组下的节点，UI 不该出现「聚焦所在部门」。
 */
/** 演示巡礼的出场顺序：先按楼层（浅 → 深），同层再按方位角。
 *  原来只按布局数组顺序，镜头会在楼层之间来回跳，看不出「一层一层往下走」；
 *  按层排之后，同一层的部门连续扫过去，再落到下一层。 */
export function tourOrder<T extends { kind: string; depth?: number; angle: number }>(nodes: T[]): T[] {
  return nodes
    .filter(node => node.kind === 'group')
    .slice()
    .sort((a, b) => (a.depth ?? 1) - (b.depth ?? 1) || a.angle - b.angle);
}

export function nearestDept(nodeId: string, nodes: LegionNode[]): LegionNode | null {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const cur = byId.get(nodeId);
  if (!cur) return null;
  for (let parent = cur.parentId ? byId.get(cur.parentId) : null; parent; parent = parent.parentId ? byId.get(parent.parentId) : null) {
    if (parent.kind !== 'group') continue;
    // 合成分组（无部门 / 无主 / 未知部门）不是真实部门，不能当「所属部门」返回。
    // 2026-11-11（#3070）：未知部门改为**聚合**后 id 变成 `dept:unknown`（不再带 `:<id>` 后缀），
    // 原来的 startsWith('dept:unknown:') 就漏掉了它 ⇒ 聚合组会被当成真实部门返回。
    // 这里改成按「合成 id 前缀」判断，并把冲突后缀（~2）一并覆盖。
    const synthetic = (id: string) =>
      id === 'dept:none' || id.startsWith('dept:none~') ||
      id === 'dept:orphans' || id.startsWith('dept:orphans~') ||
      id === 'dept:unknown' || id.startsWith('dept:unknown~');
    if (parent.label === UNGROUPED || parent.label === ORPHAN_GROUP || synthetic(parent.id)) return null;
    return parent;
  }
  return null;
}

export interface Legion2DNodeMetrics {
  /** 实心圆半径（像素） */
  r: number;
  /** 外描边分隔环半径（仅 agent 使用，其余等于 r） */
  strokeRingR: number;
  /** 外描边分隔环线宽（仅 agent 使用，其余为 0） */
  strokeRingWidth: number;
  /** 外描边最外沿半径（实心圆 + 描边外沿，用于碰撞判定） */
  outerStrokeR: number;
  /** 外围柔光环半径 */
  haloR: number;
  /** 透明点击命中半径 */
  hitR: number;
}

export interface Legion2DGeometry {
  points: Map<string, { x: number; y: number }>;
  angles: Map<string, number>;
  radiusFactor: number;
  baseRadius: number;
  nodeScale: number;
  metrics: Map<string, Legion2DNodeMetrics>;
}

/**
 * `/legion` 2D 同心环纯函数几何解算（不修改传入的 `layout.nodes`）：
 * 1. 当 `N > 180` 动态扩环（`outerRadius > 1`）时，自适应收缩 `radiusFactor`，保证最外环不出画布；
 * 2. 对 2D 平面上的所有部门盘（含跨父子部门与父子盘）及成员节点执行确定性角度松弛（保持 `radius` 层级不变量）；
 * 3. 按实际外环最小像素间距自适应缩放 Agent 实心圆与外描边环/状态光圈半径，消除 `N=240/500` 重叠。
 */
export function buildLegion2DGeometry(
  layout: LegionLayout,
  size: { width: number; height: number },
): Legion2DGeometry {
  const points = new Map<string, { x: number; y: number }>();
  const angles = new Map<string, number>();
  const metrics = new Map<string, Legion2DNodeMetrics>();
  if (size.width <= 0 || size.height <= 0) {
    return { points, angles, radiusFactor: 0.84, baseRadius: 0, nodeScale: 1, metrics };
  }

  let outerRadius = 1;
  for (const ring of layout.rings) outerRadius = Math.max(outerRadius, ring.radius);
  for (const node of layout.nodes) outerRadius = Math.max(outerRadius, node.radius);

  const radiusFactor = outerRadius > 1 ? Math.min(0.84, 0.88 / outerRadius) : 0.84;
  const baseRadius = (Math.min(size.width, size.height) / 2) * radiusFactor;
  const nodeScale = Math.max(0.62, Math.min(1, Math.min(size.width, size.height) / 520));
  const ringCompress = radiusFactor / 0.84;

  // 工作副本：只调 angle 与派生 x/y，绝不改动原 layout.nodes 或任何节点的 radius。
  const work = new Map<string, { id: string; kind: LegionNodeKind; depth: number; angle: number; radius: number; x: number; y: number }>();
  for (const n of layout.nodes) {
    work.set(n.id, {
      id: n.id,
      kind: n.kind,
      depth: n.depth ?? 1,
      angle: n.angle,
      radius: n.radius,
      x: n.x,
      y: n.y,
    });
  }

  const groups = [...work.values()].filter(n => n.kind === 'group');
  const deptCrowd = groups.length > 12 ? Math.max(0.76, Math.sqrt(12 / groups.length)) : 1;
  let deptScale = ringCompress * deptCrowd;
  const groupR = (g: { depth: number }) => (g.depth <= 1 ? 24 : 16) * nodeScale * deptScale;

  if (groups.length >= 2 && baseRadius > 0) {
    const baseGroupAngle = new Map(groups.map(g => [g.id, g.angle]));
    const groupCost = () => {
      let c = 0;
      for (let i = 0; i < groups.length; i++) {
        for (let j = i + 1; j < groups.length; j++) {
          const a = groups[i], b = groups[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y) * baseRadius;
          const need = groupR(a) + groupR(b) + 3;
          if (d < need) c += (need - d) ** 2;
        }
      }
      return c;
    };
    if (groupCost() > 0) {
      for (const step of [0.08, 0.04, 0.02, 0.01, 0.004]) {
        for (let pass = 0; pass < 10; pass++) {
          let improved = false;
          for (const g of groups) {
            const b0 = baseGroupAngle.get(g.id)!;
            let bestA = g.angle;
            let bestC = groupCost();
            for (const dir of [1, -1]) {
              const cand = g.angle + dir * step;
              const delta = Math.abs(((cand - b0 + Math.PI * 3) % TAU) - Math.PI);
              if (delta > 0.65) continue;
              g.angle = normalize(cand);
              const pt = polar(g.radius, g.angle);
              g.x = pt.x;
              g.y = pt.y;
              const c = groupCost();
              if (c < bestC - 1e-9) {
                bestC = c;
                bestA = g.angle;
                improved = true;
              }
            }
            g.angle = bestA;
            const pt = polar(g.radius, g.angle);
            g.x = pt.x;
            g.y = pt.y;
          }
          if (!improved) break;
        }
      }
    }
    let minGroupRatio = 1;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const d = Math.hypot(groups[i].x - groups[j].x, groups[i].y - groups[j].y) * baseRadius;
        const sumR = groupR(groups[i]) + groupR(groups[j]);
        if (sumR > 0 && d < sumR + 1) {
          minGroupRatio = Math.min(minGroupRatio, (d * 0.94) / sumR);
        }
      }
    }
    if (minGroupRatio < 1) deptScale *= Math.max(0.45, minGroupRatio);
  }

  const persons = [...work.values()].filter(n => n.kind === 'person');
  const personCrowd = layout.stats.people > LEGION_LABEL_PEOPLE ? 0.72 : 1;
  let personR = 16 * nodeScale * personCrowd * ringCompress;

  if (persons.length >= 1 && baseRadius > 0) {
    const basePersonAngle = new Map(persons.map(p => [p.id, p.angle]));
    const personCost = () => {
      let c = 0;
      for (let i = 0; i < persons.length; i++) {
        for (let j = i + 1; j < persons.length; j++) {
          const d = Math.hypot(persons[i].x - persons[j].x, persons[i].y - persons[j].y) * baseRadius;
          const need = personR * 2 + 2;
          if (d < need) c += (need - d) ** 2;
        }
        for (const g of groups) {
          const d = Math.hypot(persons[i].x - g.x, persons[i].y - g.y) * baseRadius;
          const need = personR + groupR(g) + 2;
          if (d < need) c += (need - d) ** 2;
        }
      }
      return c;
    };
    if (personCost() > 0) {
      for (const step of [0.05, 0.025, 0.01, 0.004]) {
        for (let pass = 0; pass < 8; pass++) {
          let improved = false;
          for (const p of persons) {
            const b0 = basePersonAngle.get(p.id)!;
            let bestA = p.angle;
            let bestC = personCost();
            for (const dir of [1, -1]) {
              const cand = p.angle + dir * step;
              const delta = Math.abs(((cand - b0 + Math.PI * 3) % TAU) - Math.PI);
              if (delta > 0.45) continue;
              p.angle = normalize(cand);
              const pt = polar(p.radius, p.angle);
              p.x = pt.x;
              p.y = pt.y;
              const c = personCost();
              if (c < bestC - 1e-9) {
                bestC = c;
                bestA = p.angle;
                improved = true;
              }
            }
            p.angle = bestA;
            const pt = polar(p.radius, p.angle);
            p.x = pt.x;
            p.y = pt.y;
          }
          if (!improved) break;
        }
      }
    }
    let minPersonDist = Infinity;
    for (let i = 0; i < persons.length; i++) {
      for (let j = i + 1; j < persons.length; j++) {
        const d = Math.hypot(persons[i].x - persons[j].x, persons[i].y - persons[j].y) * baseRadius;
        if (d < minPersonDist) minPersonDist = d;
      }
    }
    if (Number.isFinite(minPersonDist) && minPersonDist < personR * 2 + 1) {
      personR = Math.max(3.5, minPersonDist * 0.46);
    }
  }

  for (const node of layout.nodes) {
    const w = work.get(node.id)!;
    angles.set(node.id, w.angle);
    points.set(node.id, toPixel(w, size, radiusFactor));
  }

  // 稀疏小图（总节点 ≤32）保留卫星节点离开负责人命中区的偏移约定。
  if (layout.nodes.length <= 32) {
    for (const node of layout.nodes) {
      if (node.kind !== 'agent' || !node.parentId?.startsWith('person:')) continue;
      const owner = points.get(node.parentId);
      const point = points.get(node.id);
      if (!owner || !point) continue;
      const dx = point.x - owner.x, dy = point.y - owner.y;
      if (Math.hypot(dx, dy) >= 36) continue;
      const angle = dx || dy ? Math.atan2(dy, dx) : node.angle;
      points.set(node.id, { x: owner.x + 36 * Math.cos(angle), y: owner.y + 36 * Math.sin(angle) });
    }
  }

  const agentNodes = layout.nodes.filter(n => n.kind === 'agent');
  let minAgentDistPx = Infinity;
  for (let i = 0; i < agentNodes.length; i++) {
    const a = points.get(agentNodes[i].id)!;
    for (let j = i + 1; j < agentNodes.length; j++) {
      const b = points.get(agentNodes[j].id)!;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < minAgentDistPx) minAgentDistPx = d;
    }
  }

  const baseAgentR = 7 * nodeScale;
  const baseOuterStroke = baseAgentR + 4; // r + 3 描边环 + strokeWidth(2)/2
  let agentScale = 1;
  if (agentNodes.length > 80 && Number.isFinite(minAgentDistPx)) {
    const maxAllowedOuter = minAgentDistPx * 0.46;
    if (maxAllowedOuter < baseOuterStroke) {
      agentScale = Math.max(0.28, maxAllowedOuter / baseOuterStroke);
    }
  }
  const agentR = baseAgentR * agentScale;
  const agentStrokeRingR = agentR + 3 * agentScale;
  const agentStrokeWidth = 2 * agentScale;
  const agentOuterStrokeR = agentStrokeRingR + agentStrokeWidth / 2;
  const agentHaloR = Number.isFinite(minAgentDistPx) && agentNodes.length > 80
    ? Math.min(agentR + 5 * agentScale, minAgentDistPx * 0.48)
    : agentR + 5;
  const agentHitR = Number.isFinite(minAgentDistPx) && agentNodes.length > 80
    ? Math.min(agentR + 5, minAgentDistPx * 0.49)
    : agentR + 5;

  for (const node of layout.nodes) {
    if (node.kind === 'core') {
      const r = 48 * nodeScale * ringCompress;
      metrics.set(node.id, { r, strokeRingR: r, strokeRingWidth: 0, outerStrokeR: r + 1, haloR: r, hitR: Math.max(r + 2, 50 * ringCompress) });
    } else if (node.kind === 'group') {
      const r = groupR({ depth: node.depth ?? 1 });
      const haloPad = Math.min(5, r * 0.25);
      metrics.set(node.id, { r, strokeRingR: r, strokeRingWidth: 0, outerStrokeR: r + 1, haloR: r + haloPad, hitR: r + Math.min(6, r * 0.35) });
    } else if (node.kind === 'person') {
      const r = personR;
      const haloPad = Math.min(4, r * 0.28);
      metrics.set(node.id, { r, strokeRingR: r, strokeRingWidth: 0, outerStrokeR: r + 1, haloR: r + haloPad, hitR: r + Math.min(6, r * 0.4) });
    } else {
      metrics.set(node.id, {
        r: agentR,
        strokeRingR: agentStrokeRingR,
        strokeRingWidth: agentStrokeWidth,
        outerStrokeR: agentOuterStrokeR,
        haloR: agentHaloR,
        hitR: agentHitR,
      });
    }
  }

  return { points, angles, radiusFactor, baseRadius, nodeScale, metrics };
}
