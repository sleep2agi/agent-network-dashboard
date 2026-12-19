import { FLEET_CENTER, type FleetLayout } from '../lib/topology-fleet';
import type { Session } from './types';

type Ink = { legendText: string; legendHeadline: string; legendAccent: string; legendBox: { stroke: string; fill: string } };

export function FleetGuides({ fleet, ink, online, count, onFit, activeGroup, onGroup }: {
  fleet: FleetLayout; ink: Ink; online: number; count: number;
  onFit: () => void; activeGroup: string | null; onGroup: (key: string) => void;
}) {
  const { x, y } = FLEET_CENTER;
  if (fleet.rings.length) return (
    <>
      {fleet.rings.map(r => <circle key={r} cx={x} cy={y} r={r} fill="none" stroke={ink.legendText} strokeOpacity=".19" />)}
      <g transform={`translate(${x} ${y})`} textAnchor="middle" role="button" tabIndex={0}
        aria-label="适应画布" style={{ cursor: 'pointer' }} onPointerDown={e => e.stopPropagation()}
        onClick={onFit} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFit(); } }}>
        <circle r="87" fill={ink.legendBox.fill} stroke={ink.legendBox.stroke} />
        <circle r="79" fill="none" stroke={ink.legendAccent} opacity=".15" strokeDasharray="2 5" />
        <text y="-29" fill={ink.legendAccent} fontSize="12" letterSpacing="2" fontWeight="700">ANet</text>
        <text y="13" fill={ink.legendHeadline} fontSize="35" fontWeight="650">{online}</text>
        <text y="39" fill={ink.legendText} fontSize="12">在线 · 共 {count} 个节点</text>
      </g>
    </>
  );
  return (
    <>
      <text x="24" y="38" fontSize="14" fontWeight="650" fill={ink.legendHeadline}>节点分布</text>
      <text x="722" textAnchor="end" y="38" fontSize="12" fill={ink.legendText}>{online} 在线 / 共 {count} 个节点</text>
      {fleet.bands.map(({ x, y, w, h, key, count }) => {
        const selected = !!key && key === activeGroup;
        const size = Math.min(12, h * 0.6);
        const prefix = key?.replace(/[-_ .·/]+$/u, '') || key || '其他';
        const limit = w < 300 ? 3 : 6;
        const letters = [...prefix];
        const label = letters.length <= limit ? prefix : letters.slice(0, limit - 1).join('') + '…';
        const button = key ? {
          role: 'button', tabIndex: 0, 'aria-pressed': selected, 'aria-label': key + ' · ' + count + ' 个节点',
          onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
          onClick: () => onGroup(key),
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onGroup(key); }
          },
        } : {};
        return (
          <g key={key ?? ''} transform={`translate(${x} ${y})`} data-fleet-band={prefix}>
            <rect y={1} width={w} height={Math.max(1, h - 2)} rx={Math.min(h / 4, 8)}
              fill={selected ? ink.legendAccent : ink.legendText} fillOpacity={selected ? 0.13 : 0.06} />
            <g {...button} style={{ cursor: key ? 'pointer' : 'default' }} fontSize={size} dominantBaseline="central">
              <title>{prefix} · {count}</title>
              <rect width={w < 300 ? 80 : 118} height={h} fill="transparent" />
              <text x={10} y={h / 2} fontWeight="550" fill={selected ? ink.legendAccent : ink.legendHeadline}>{label}</text>
              <text x={w < 300 ? 73 : 108} y={h / 2} fill={ink.legendText} textAnchor="end">{count}</text>
            </g>
          </g>
        );
      })}
    </>
  );
}

export function FleetInspector({ ink, nodes, online, focus, query, onQuery, onFocus, onOpen }: {
  ink: Ink; nodes: Session[]; online: number; focus: string | null; query: string;
  onQuery: (value: string) => void; onFocus: (alias: string | null) => void; onOpen: (alias: string) => void;
}) {
  const needle = query.trim().toLowerCase();
  const matches = nodes.filter(s => s.alias.toLowerCase().includes(needle));
  const selected = nodes.find(s => s.alias === focus);
  const offline = new Set(nodes.slice(online).map(s => s.alias));
  const label = (s: Session) => offline.has(s.alias) ? '离线' : s.status === 'working' ? '工作中' : '空闲';
  return (
    <foreignObject x="760" y="120" width="224" height="418" data-fleet-inspector
      onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      <section style={{ color: ink.legendHeadline, fontSize: 13, lineHeight: 1.5 }}>
        <input aria-label="搜索节点" type="search" placeholder="按名称查找节点" value={query}
          onChange={e => { onFocus(null); onQuery(e.target.value); }} onKeyDown={e => {
            if (e.key === 'Enter' && matches.length && !e.nativeEvent.isComposing) onOpen(matches[0].alias);
            if (e.key === 'Escape') onQuery('');
          }}
          style={{ borderRadius: 9, width: '100%', padding: '9px 12px', background: ink.legendBox.fill,
            border: '1px solid ' + ink.legendBox.stroke, color: ink.legendHeadline }} />
        <div style={{ marginTop: 16, padding: '0 4px 6px', color: ink.legendText, fontSize: 12 }}>
          {needle ? `匹配 ${matches.length} 个节点` : '节点列表'}
        </div>
        <div style={{ overflowY: 'auto', height: 208, overscrollBehavior: 'contain' }} data-fleet-results>
          {matches.map(s => (
            <button type="button" key={s.alias} onPointerEnter={() => onFocus(s.alias)}
              onPointerLeave={() => onFocus(null)} onFocus={() => onFocus(s.alias)} onBlur={() => onFocus(null)}
              onClick={() => onOpen(s.alias)}
              style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', padding: '6px 5px',
                textAlign: 'left', cursor: 'pointer', color: focus === s.alias ? ink.legendAccent : ink.legendHeadline }}>
              <span style={{ flex: 1, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{s.alias}</span>
              <span style={{ color: ink.legendText, fontSize: 11 }}>{label(s)}</span>
            </button>
          ))}
          {!matches.length && <p style={{ padding: 6 }}>换个名称或清空搜索</p>}
        </div>
        <div style={{ borderTop: '1px solid ' + ink.legendBox.stroke, padding: '14px 4px', marginTop: 12 }}>
          {selected ? <>
            <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.alias}</b>
            <div style={{ color: ink.legendText, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label(selected)} · {selected.runtime || selected.agent}</div>
            <div style={{ color: ink.legendText, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.model}</div>
          </> : <p style={{ color: ink.legendText }}>悬停查看节点，点击打开对话。<br />按 + 或 − 缩放，按 F 看全图。</p>}
        </div>
      </section>
    </foreignObject>
  );
}
