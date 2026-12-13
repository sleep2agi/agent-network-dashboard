// #6140, Hub contract 87774. Only project fields the card uses.
export type Employee = { alias: string; node_id?: string | null; online?: boolean; department_id?: string; department_path?: string };
export type ReviewScore = {
  period?: string; tier: string; score: number; fpy?: string;
  dimensions: { name: string; weight: number; score: number }[];
  audit_summary?: string; weekly_review_patch?: string;
};
export type Profile = Employee & {
  avatar_url?: string; raw_rules_available?: boolean;
  title?: string; employee_id?: string; category?: 'DE' | 'ME' | 'TR' | 'SYS'; category_label?: string; asset_id?: string;
  grade?: string; autonomy?: string; supervisor?: Employee; human_owner?: string;
  okr?: string[]; mission?: string; responsibilities?: string[]; boundaries?: string[];
  collaboration?: string[]; red_lines?: string[]; performance?: ReviewScore;
};

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function text(value: unknown) {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}
function lines(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).flatMap(item => text(item) ?? []);
}
function percent(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 100;
}
function review(value: unknown): ReviewScore | undefined {
  const p = object(value);
  const tier = text(p.tier);
  if (!tier || !percent(p.score)) return;
  const dimensions = Array.isArray(p.dimensions) ? p.dimensions.flatMap(item => {
    const { name, weight, score } = object(item);
    return typeof name === 'string' && name.trim() && percent(weight) && percent(score) ? [{name,weight,score}] : [];
  }) : [];
  return {tier, score:p.score, dimensions, period:text(p.period), fpy:text(p.fpy),
    audit_summary:text(p.audit_summary), weekly_review_patch:text(p.weekly_review_patch)};
}

export function projectEmployee(value: unknown, ref: string, network: string): Profile | null {
  const data = object(value);
  const node = text(data.node_id), alias = text(data.alias);
  if (data.ok !== true || !node || !alias || (node !== ref && alias !== ref)) return null;
  if (data.network_id != null && data.network_id !== network) return null;
  const avatar = text(data.avatar_url);
  const base: Profile = {
    node_id:node, alias, department_id:text(data.department_id), department_path:text(data.department_path),
    avatar_url: avatar && /^(https:\/\/|\/(?![\/\\])|data:image\/(png|jpeg|webp|gif);base64,)/i.test(avatar) ? avatar : undefined,
    raw_rules_available:data.raw_rules_available === true,
  };
  // Hub #4185 emits offline for stale sessions and preserves live task states.
  const status = text(data.status);
  if (status) base.online = status.toLowerCase() !== 'offline';
  if (data.has_managed_profile !== true || data.profile_source === 'none') return base;
  const g = object(data.governance);
  const category = g.category;
  const supervisorId = text(g.supervisor_node_id);
  const okr = Array.isArray(g.okrs) ? g.okrs.flatMap((item,i) => {
    const kr = object(item), body = text(kr.text);
    return body ? [`${text(kr.id) ?? `KR${i+1}`} · ${body}`] : [];
  }) : [];
  return {
    ...base, title:text(g.standard_name), employee_id:text(g.employee_id),
    category:category === 'DE' || category === 'ME' || category === 'TR' || category === 'SYS' ? category : undefined,
    category_label:text(g.category_label), asset_id:category === 'ME' ? text(g.asset_id) : undefined,
    grade:text(g.grade), autonomy:text(g.grade_line), human_owner:text(g.human_sponsor),
    // An alias in the rules alone is not an ACL-filtered supervisor link.
    supervisor:supervisorId && supervisorId !== node ? {node_id:supervisorId,alias:text(g.supervisor_alias) || supervisorId} : undefined,
    mission:text(g.mission), responsibilities:lines(g.dos), boundaries:lines(g.donts),
    collaboration:lines(g.contract), red_lines:lines(g.redline), okr, performance:review(data.performance),
  };
}
