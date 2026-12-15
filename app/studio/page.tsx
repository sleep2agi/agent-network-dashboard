'use client';

import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { useNetworkId } from '../lib/network-context';
import { directory, mesPath, options, read, scopedNodes, type Snapshot, type Status, type Tree } from './source';
import s from './studio.module.css';

export default function StudioPage() {
  const { ready, networkId } = useNetworkId();
  if (!ready || !networkId || networkId === 'all') return <p className="p-6">{ready ? '请先选择网络' : '正在连接网络…'}</p>;
  return <Studio key={networkId} network={networkId} />;
}

function Studio({ network }: { network: string }) {
  const [selected, select] = useState('');
  const [explicit, setExplicit] = useState(false);
  const query = `?network_id=${encodeURIComponent(network)}`;
  const tree = useSWR<Tree>(`/api/hub/departments${query}`, read, { refreshInterval: 30000 });
  const choices = options(tree.data?.departments ?? []);
  const choice = choices.find(c => c.id === selected);
  const id = choice?.id ?? '';
  const status = useSWR<Status>(`/api/hub/status${query}`, read, { refreshInterval: 10000 });
  const people = useSWR(`/api/hub/people${query}`, directory, { refreshInterval: 30000 });
  const filter = id ? `&department_id=${encodeURIComponent(id)}` : '';
  const cards = useSWR<{ requirements: unknown[]; has_more: boolean }>(
    `/api/hub/requirements${query}${filter}&status=doing&view=summary&limit=100`, read, { refreshInterval: 15000 });
  const nodes = status.data?.sessions && (!id || people.data) ? scopedNodes(status.data, network, id,
    tree.data ?? { departments: [] }, people.data ?? []) : undefined;
  const auto = choice?.path === mesPath;
  const requested = auto || explicit;
  const { data, error, mutate } = useSWR<Snapshot>(requested ? `/api/studio/snapshot${query}` : null,
    read, { refreshInterval: 15000, errorRetryInterval: 30000 });
  const mes = requested && !error && data?.hub_ok && Array.isArray(data.nodes) && Array.isArray(data.groups) ? data : null;
  const live = !!mes;
  useEffect(() => {
    if (!live) return;
    const events = new EventSource(`/api/studio/events${query}`);
    let pending: number | undefined;
    const refresh = () => {
      if (!pending) pending = window.setTimeout(() => { pending = undefined; void mutate(); }, 500);
    };
    events.onmessage = refresh;
    events.addEventListener('snapshot', refresh);
    return () => { events.close(); window.clearTimeout(pending); };
  }, [query, live, mutate]);

  const issue = tree.error || status.error || cards.error || (id && people.error);
  const mode = mes ? 'MES 实景增强' : requested ? (error || data ? 'MES 不可用 · 已切回 CommHub' : 'CommHub · 正在连接 MES') : 'CommHub 通用模式';
  const count = mes?.nodes.length ?? nodes?.length;
  return <div className={s.studio}>
    <header>
      <select aria-label="选择组织架构" value={id} onChange={event => { select(event.target.value); setExplicit(false); }}>
        <option value="">全网总览 · All Networks</option>
        {choices.map(row => <option key={row.id} value={row.id}>{row.path}</option>)}
      </select>
      <h1>协同作战台</h1>
      <button type="button" disabled={auto} aria-pressed={requested} onClick={() => setExplicit(!explicit)}>MES 实景</button>
      <span role="status">{mode}</span>
    </header>
    <div className={s.progress}>总体交付进度 <i /> —</div>
    <section className={s.canvas} aria-label="协作拓扑">
      <div><strong>{count ?? '—'}</strong> 节点{mes && ` · ${mes.groups.length} 专业分组`}
        <h2>{mes ? mesPath : choice?.path ?? '全网总览'}</h2>
      </div>
    </section>
    <section className={s.board}><h2>项目管理看板</h2>
      <p>进行中需求 · {cards.data?.requirements?.length ?? '—'}{cards.data?.has_more && '+'}</p>
    </section>
    <aside><h2>实时台账</h2>
      <p>{issue ? '部分数据更新失败，正在重试' : !nodes || !cards.data || !tree.data ? '正在同步…' : 'CommHub · 自动刷新'}</p>
      <div>组织部门 <strong>{choices.length || (tree.data ? 0 : '—')}</strong></div>
      <div>范围内节点 <strong>{nodes?.length ?? '—'}</strong></div>
    </aside>
  </div>;
}
