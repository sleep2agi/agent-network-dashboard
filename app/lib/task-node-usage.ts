import { strictTotalTokens } from './token-usage';

export function taskNodeUsage(raw: unknown, network: string, hours: number) {
  const data = raw as Record<string, unknown> | null;
  if (!network || network === 'all' || !data || data.ok === false || data.network_id !== network ||
      data.since_hours !== hours || data.node_id || !Array.isArray(data.nodes)) throw new Error('invalid_usage_scope');

  const ids = new Set<string>();
  const rows = data.nodes.map(row => {
    const id = typeof row?.node_id === 'string' ? row.node_id.trim() : '';
    const label = typeof row?.alias === 'string' ? row.alias.trim() : '';
    if (!id || ids.has(id) || (row.network_id != null && row.network_id !== network)) throw new Error('invalid_usage_node');
    ids.add(id);
    const counters = [row.input_tokens, row.output_tokens, row.cache_read_tokens ?? 0];
    if (counters.some(n => !Number.isSafeInteger(n) || n < 0)) throw new Error('invalid_usage_count');
    return { id, label: label || id, tokens: strictTotalTokens(row.input_tokens, row.output_tokens, row.cache_read_tokens) };
  });
  return nodeChart(rows.sort((a, b) => b.tokens - a.tokens || a.label.localeCompare(b.label) || a.id.localeCompare(b.id)));
}

// The two charts use the same sorted population. Only presentation rounds percentages.
export type NodeVolume = { id: string; label: string; tokens: number };

export function nodeChart(nodes: NodeVolume[]) {
  const total = nodes.reduce((sum, node) => sum + node.tokens, 0);
  if (!Number.isSafeInteger(total)) throw new Error('invalid_usage_total');
  const max = nodes[0]?.tokens || 1;
  let offset = 0;
  const rows = nodes.map(node => {
    const share = total ? node.tokens / total : 0;
    const start = offset;
    offset += node.tokens;
    const pct = share * 100;
    return {
      ...node,
      percent: pct > 0 && pct < 0.1 ? '<0.1%' : pct < 100 && pct > 99.9 ? '>99.9%' : `${+pct.toFixed(1)}%`,
      width: 100 * node.tokens / max,
      // A full circle needs two arcs. Zero-volume nodes still belong in the list.
      path: !node.tokens ? '' : node.tokens === total
        ? 'M50 1 A49 49 0 1 1 50 99 A49 49 0 1 1 50 1 Z'
        : `M50 50 L${point(start / total)} A49 49 0 ${share > 0.5 ? 1 : 0} 1 ${point(offset / total)} Z`,
    };
  });
  return { rows, total };
}

function point(fraction: number) {
  const theta = fraction * Math.PI * 2;
  return `${50 + 49 * Math.sin(theta)} ${50 - 49 * Math.cos(theta)}`;
}
