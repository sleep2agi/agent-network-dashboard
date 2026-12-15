'use client';

import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { useNetworkId } from '../lib/network-context';
import { directory, mesPath, options, read, scopedNodes, type Snapshot, type Status, type Tree } from './source';
import s from './studio.module.css';
import { Workspace } from './Workspace';
import { delivery, progress, type Person } from './model';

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
  const nodes = status.data?.sessions && (!id || people.data) ? scopedNodes(status.data, network, id,
    tree.data ?? { departments: [] }, people.data ?? []) : undefined;
  const auto = choice?.path === mesPath;
  const requested = auto || explicit;
  const { data, error, mutate } = useSWR<Snapshot>(requested ? `/api/studio/snapshot${query}` : null,
    read, { refreshInterval: 15000, errorRetryInterval: 30000 });
  const mes = requested && !error && data?.hub_ok && Array.isArray(data.nodes) && Array.isArray(data.groups) ? data : null;
  const live = !!mes;
  const scope = live ? choices.find(c => c.path === mesPath)?.id : id;
  const filter = scope ? `&department_id=${encodeURIComponent(scope)}` : '';
  const cards = useSWR(scope === undefined ? null : `/api/hub/requirements${query}${filter}&view=summary&limit=200`,
    delivery, { refreshInterval: 30000 });
  const rows = cards.data ?? [], pct = progress(rows);
  const stages = [rows.filter(c => c.column === 'pool').length, rows.filter(c => c.column === 'doing' && progress([c]) !== 100).length,
    rows.filter(c => c.column === 'doing' && progress([c]) === 100).length, rows.filter(c => c.column === 'done').length];
  const departments = tree.data?.departments ?? [];
  const lead = departments.find(d => d.id === id)?.leader_user_id;
  const owner = people.data?.flatMap(page => page.people).find(p => p.user_id === lead);
  const staff: Person[] = (mes?.nodes ?? nodes ?? []).map(n => {
    const node = 'dept' in n ? n : status.data?.sessions.find(v => v.alias === n.alias);
    const dept = 'dept' in n ? n.dept : n.group;
    return { alias: n.alias, id: node?.node_id || n.alias, state: 'state' in n ? n.state : n.status,
      group: dept, label: mes ? dept : departments.find(d => d.id === dept)?.name || '未归属',
      pct: node?.node_id ? progress(rows.filter(c => c.agent_owner?.id === node.node_id)) : null };
  });
  const commander = mes && staff.find(p => p.group === '指挥');
  const hub = { id: lead || 'overview', alias: owner?.display_name || choice?.path || '全网总览', group: '',
    state: '组织枢纽', label: '', ...commander, pct };
  const [stream, setStream] = useState('');
  useEffect(() => {
    if (!live) return;
    const events = new EventSource(`/api/studio/events${query}&mode=live`);
    events.onopen = () => setStream('SSE 已连接');
    events.onerror = () => setStream('事件断开 · 轮询中');
    let pending: number | undefined;
    const refresh = () => {
      if (!pending) pending = window.setTimeout(() => { pending = undefined; void mutate(); }, 500);
    };
    events.onmessage = refresh;
    for (const type of ['snapshot', 'event', 'task.dispatch', 'task.deliver', 'task.progress', 'git.push', 'git.merge', 'page.changed', 'artifact.ready']) events.addEventListener(type, refresh);
    return () => { events.close(); window.clearTimeout(pending); };
  }, [query, live, mutate]);

  const issue = tree.error || status.error || cards.error || (id && people.error);
  const mode = mes ? 'MES 实景增强' : requested ? (error || data ? 'MES 不可用 · 已切回 CommHub' : 'CommHub · 正在连接 MES') : 'CommHub 通用模式';
  const key = `${scope}:${live}`;
  return <div className={s.studio}>
    <header>
      <select aria-label="选择组织架构" value={id} onChange={event => { select(event.target.value); setExplicit(false); }}>
        <option value="">全网总览 · All Networks</option>
        {choices.map(row => <option key={row.id} value={row.id}>{row.path}</option>)}
      </select>
      <h1>协同作战台</h1>
      <button type="button" disabled={auto} aria-pressed={requested} onClick={() => setExplicit(!explicit)}>MES 实景</button>
      <span role="status">{mode} {live && stream}</span>
    </header>
    <div className={s.progress}>交付进度 <b>{pct === null ? '—' : `${pct}%`}</b><i><em style={{width:`${pct ?? 0}%`}} /></i>
      {['待启动','进行中','待验收','已完成'].map((label,i) => <small key={label}>{label} {cards.data ? stages[i] : '—'}</small>)}
    </div>
    <Workspace key={key} query={query} hub={hub} people={staff.filter(p => p !== commander)} mes={mes} rows={rows}
      warning={issue ? '数据更新失败，正在重试' : !nodes || !tree.data || (scope !== undefined && !cards.data) ? '正在同步…' : ''} />
  </div>;
}
