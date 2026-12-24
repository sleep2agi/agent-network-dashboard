export type Usage = {
  has_turn_usage: boolean;
  turn_count: number;
  uncached_input_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens?: number;
  output_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  actual_cost_usd: number | null;
  estimated_cost_usd: number | null;
  api_equivalent_usd: number | null;
  pricing_status: 'known' | 'partial' | 'unknown';
};

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });
function price(value: number | null) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value > 0 && value < 0.000001 ? '<$0.000001' : usd.format(value);
}

export function usageLabels(u: Usage, zh: boolean) {
  const writes = u.cache_write_tokens ?? 0;
  if (u.has_turn_usage !== true || ![u.uncached_input_tokens, u.cache_read_tokens, writes, u.output_tokens,
    u.reasoning_tokens, u.total_tokens].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  const cache = u.cache_read_tokens + writes;
  const input = u.uncached_input_tokens + cache;
  const total = (input + u.output_tokens).toLocaleString('en-US');
  const cached = cache ? (zh ? `（含缓存 ${cache}）` : ` (incl. ${cache} cached)`) : '';
  const actual = price(u.actual_cost_usd);
  const estimate = price(u.estimated_cost_usd);
  const equivalent = price(u.api_equivalent_usd);
  const fees: string[] = [];
  if (actual) fees.push(`${zh ? '实付' : 'Paid'} ${actual}`);
  if (u.pricing_status !== 'unknown') {
    if (estimate) fees.push(`${zh ? 'API 估算' : 'API estimate'} ≈ ${estimate}`);
    if (equivalent) fees.push(`${zh ? 'API 等效' : 'API equivalent'} ≈ ${equivalent}`);
  }
  if (!fees.length) fees.push(zh ? '价格未知' : 'Price unknown');
  const partial = u.pricing_status === 'partial' ? (zh ? ' · 含未定价轮次' : ' · Some turns unpriced') : '';
  const writeLabel = writes ? (zh ? `，写入 ${writes}` : `, ${writes} written`) : '';
  const counts = zh
    ? [`输入 ${input}（含缓存命中 ${u.cache_read_tokens}${writeLabel}）`, `输出 ${u.output_tokens}（含思考 ${u.reasoning_tokens}）`]
    : [`Input ${input} (incl. ${u.cache_read_tokens} cached${writeLabel})`, `Output ${u.output_tokens} (incl. ${u.reasoning_tokens} reasoning)`];
  return { summary: `${total} Token${cached} · ${fees[0]}${partial}`, counts, fees };
}

type Identity = { network_id?: string; node_id?: string; from_node_id?: string; session_key?: string };
export type UsageMessage = Identity & {
  id: string; type?: string; status?: string; task_id?: string; from_alias?: string;
  meta?: (Identity & { attachments?: unknown; status?: string }) | null; meta_json?: string | null;
};

// The feed is chronological, not a single chat. Only a reply with an explicit
// session identity can select a session; aliases are display labels only.
export function usageTargets(messages: UsageMessage[], network: string) {
  const turns = new Map<string, string>();
  let session: { path: string; alias?: string; revision: string } | undefined;
  if (!network || network === 'all') return { turns, session };
  const latest = new Map<string, string>();
  for (const m of messages) {
    if (m.type !== 'reply' || (m.network_id && m.network_id !== network)) continue;
    let meta = m.meta;
    if (!meta && m.meta_json) {
      try { meta = JSON.parse(m.meta_json); } catch { /* old text metadata */ }
    }
    const status = m.status ?? meta?.status;
    if (status && !['completed', 'replied', 'done', 'success'].includes(status)) continue;
    if (meta?.network_id && meta.network_id !== network) continue;
    if (m.task_id && /^[A-Za-z0-9_-]{1,128}$/.test(m.task_id)) latest.set(m.task_id, m.id);
    const node = m.node_id ?? m.from_node_id ?? meta?.node_id ?? meta?.from_node_id;
    const key = m.session_key ?? meta?.session_key;
    session = undefined;
    if (typeof node === 'string' && node && typeof key === 'string' && key.trim()) {
      const query = new URLSearchParams({ network_id: network, node_id: node, session_key: key });
      session = { path: `/api/hub/sessions/token-usage?${query}`, alias: m.from_alias, revision: m.id };
    }
  }
  for (const [task, id] of latest) turns.set(id, `/api/hub/tasks/${task}/token-usage?network_id=${encodeURIComponent(network)}`);
  return { turns, session };
}
