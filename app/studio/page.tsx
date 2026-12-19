'use client';

import { useEffect, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useNetworkId } from '../lib/network-context';
import { directory, matchesPath, options, read, readSnapshot, scopedNodes, studioScope, type Status, type Tree } from './source';
import s from './studio.module.css';
import { Workspace } from './Workspace';
import { roster } from './star-data';
import type { StarView } from './StarCanvas';
import { delivery, muted, progress, type Person } from './model';

export default function StudioPage() {
  const { ready, networkId } = useNetworkId();
  if (!ready || !networkId || networkId === 'all') return <p className="p-6">{ready ? '请先选择网络' : '正在连接网络…'}</p>;
  return <Studio key={networkId} network={networkId} />;
}

function DepartmentPicker({ choices, id, select }: { choices: ReturnType<typeof options>; id: string; select: (id:string)=>void }) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const rows = [{id:'', path:'全网总览 · All Networks'}, ...choices];
  const matches = rows.filter(row => matchesPath(row.path,search));
  function close() { setOpen(false); setSearch(''); }
  function choose(value:string) { select(value); close(); }
  return <div className={s.picker} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}
    onKeyDown={e => { if (e.key==='Escape') { close(); e.currentTarget.querySelector('button')?.focus(); } }}>
    <button aria-label="选择组织架构" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
      {rows.find(row=>row.id===id)?.path} ▾
    </button>
    {open && <div>
      <input autoFocus type="search" aria-label="搜索部门路径" placeholder="搜索部门路径" value={search}
        onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{
          if (e.key==='Enter' && !e.nativeEvent.isComposing && matches.length) choose(matches[0].id);
        }} />
      <small>切换组织架构 · {choices.length} 部门</small>
      {matches.map(row=><button key={row.id} aria-pressed={row.id===id} onClick={()=>choose(row.id)}>{row.path}<small>{row.id===id?'当前 ✓':'切换'}</small></button>)}
      {!matches.length && <p>没有匹配的部门</p>}
    </div>}
  </div>;
}

function Studio({ network }: { network: string }) {
  const [classic,setClassic]=useState(false);
  const [drill,enter]=useState('');
  const [view,save]=useState<StarView>();
  const [selected, select] = useState('');
  const [previous, remember] = useState('');
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('');
  const query = `?network_id=${encodeURIComponent(network)}`;
  const tree = useSWR<Tree>(`/api/hub/departments${query}`, read, { refreshInterval: 30000 });
  const choices = options(tree.data?.departments ?? []);
  const { choice, id, mesId, requested:mesSelected } = studioScope(choices,selected);
  const requested = mesSelected && !drill;
  function switchTo(next:string) {
    enter('');
    if (next===mesId && !requested) remember(id);
    setSearch('');
    setStage('');
    select(next);
  }
  function openTeam(key:string, snapshot:StarView) {
    save(snapshot);
    history.pushState({studioNetwork:network,studioTeam:key},'',location.href);
    switchTo(key.startsWith('team:')?key.slice(5):'');
    enter(key);
  }
  useEffect(()=>{
    function back(e:PopStateEvent) {
      const key=e.state?.studioNetwork===network ? e.state.studioTeam : '';
      enter(key || '');
      select(key?.startsWith('team:')?key.slice(5):'');
      setSearch(''); setStage('');
    }
    window.addEventListener('popstate',back);
    return ()=>window.removeEventListener('popstate',back);
  },[network]);
  const status = useSWR<Status>(`/api/hub/status${query}`, read, { refreshInterval: 10000 });
  const people = useSWR(`/api/hub/people${query}`, directory, { refreshInterval: 30000 });
  const nodes = status.data?.sessions && (!id || people.data) ? scopedNodes(status.data, network, id,
    tree.data ?? { departments: [] }, people.data ?? []) : undefined;
  const { data, error, mutate } = useSWR(requested ? `/api/studio/snapshot${query}` : null,
    readSnapshot, { refreshInterval: value=>value?.recovering?5000:15000, errorRetryInterval:5000 });
  const mes = requested ? data?.snapshot ?? null : null;
  const recovering = requested && !!(error || data?.recovering);
  const live = !!mes;
  const filter = id ? `&department_id=${encodeURIComponent(id)}` : '';
  const cards = useSWR(`/api/hub/requirements${query}${filter}&view=summary&limit=200`,
    delivery, { refreshInterval: 30000 });
  const panorama=!id && !drill && !classic;
  const members=(panorama || drill) && !requested && !tree.error && !people.error && !status.error && tree.data && people.data && status.data?.sessions
    ? roster(network,tree.data,people.data,status.data.sessions) : [];
  const drillDept = drill.startsWith('team:') ? drill.slice(5) : '';
  const drillSubtree = drillDept ? new Set(choices.filter(c => c.ids.has(drillDept)).map(c => c.id)) : null;
  const team=drill && !requested ? members.filter(n=>
    (n.team?`team:${n.team.id}`:n.team===null?'ungrouped':'unknown')===drill ||
    Boolean(drillSubtree && n.group && drillSubtree.has(n.group))
  ) : null;
  const rows = team && !id ? (cards.data ?? []).filter(c=>team.some(n=>n.id===c.agent_owner?.id)) : cards.data ?? [], pct = progress(rows);
  const stages = [rows.filter(c => c.column === 'pool').length, rows.filter(c => c.column === 'doing' && progress([c]) !== 100).length,
    rows.filter(c => c.column === 'doing' && progress([c]) === 100).length, rows.filter(c => c.column === 'done').length];
  const departments = tree.data?.departments ?? [];
  const lead = departments.find(d => d.id === id)?.leader_user_id;
  const owner = people.data?.flatMap(page => page.people).find(p => p.user_id === lead);
  const staff: Person[] = team ? team.map(n=>({id:n.id,alias:n.alias,state:n.status || '未上报',group:n.group,label:n.label,grade:n.grade,
    pct:progress(rows.filter(c=>c.agent_owner?.id===n.id))})) : (mes?.nodes ?? nodes ?? []).map(n => {
    const node = 'dept' in n ? n : status.data?.sessions.find(v => v.alias === n.alias);
    const dept = 'dept' in n ? n.dept : n.group;
    return { alias: n.alias, id: node?.node_id || n.alias, state: 'state' in n ? n.state : n.status,
      group: dept, label: mes ? dept : departments.find(d => d.id === dept)?.name || '未归属',
      pct: node?.node_id ? progress(rows.filter(c => c.agent_owner?.id === node.node_id)) : null };
  });
  const commander = mes && staff.find(p => p.group === '指挥');
  const hub = { id: lead || 'overview', alias: owner?.display_name || choice?.path || team?.[0]?.label || '全网总览', group: '',
    state: '组织枢纽', label: '', ...commander, pct };
  const [stream, setStream] = useState('');
  const { mutate:refreshKey } = useSWRConfig();
  const key = `${query}:${id}:${live}:${drill}`;
  const refreshCards = cards.mutate;
  useEffect(() => {
    if (!live) return;
    const events = new EventSource(`/api/studio/events${query}&mode=live`);
    let pending: number | undefined;
    const refresh = () => {
      if (!pending) pending = window.setTimeout(() => {
        pending = undefined;
        void mutate();
        void refreshCards();
        void refreshKey(`/api/studio/mes/pages${query}`);
        void refreshKey(`/api/studio/mes/now${query}`);
      }, 500);
    };
    events.onopen = () => { setStream('SSE 已连接'); refresh(); };
    events.onerror = () => setStream('事件断开 · 轮询中');
    events.onmessage = refresh;
    for (const type of ['snapshot', 'event', 'task.dispatch', 'task.deliver', 'task.progress', 'git.push', 'git.merge', 'page.changed', 'artifact.ready']) events.addEventListener(type, refresh);
    return () => { events.close(); window.clearTimeout(pending); setStream(''); };
  }, [query, live, mutate, refreshKey, refreshCards]);

  const issue = tree.error || status.error || cards.error || ((id || panorama || drill) && people.error);
  const mode = recovering ? 'MES · 连接恢复中' : mes ? 'MES 实景增强' : requested ? (data ? 'MES 不可用 · 已切回 CommHub' : 'CommHub · 正在连接 MES') : 'CommHub 通用模式';
  return <div className={s.studio} data-mes-live={live} data-panorama={panorama}>
    <header>
      <DepartmentPicker choices={choices} id={id} select={switchTo} />
      <h1 className="sr-only">协同作战台</h1>
      {team && <button onClick={()=>history.state?.studioTeam===drill ? history.back() : switchTo('')}>← 全网总览</button>}
      {!id && !drill && <div className={s.scope} role="group" aria-label="视图切换">
        <button aria-pressed={!classic} onClick={()=>setClassic(false)}>全景 3D</button>
        <button aria-pressed={classic} onClick={()=>setClassic(true)}>传统视图</button>
      </div>}
      {!panorama && <><input className={s.search} type="search" aria-label="搜索员工、需求或交付引用" placeholder="搜索员工 / 需求 # / PR…"
        value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setSearch('');}} />
      <div className={s.scope} role="group" aria-label="需求状态">
        {['','doing','done'].map((value,i)=><button key={value} aria-pressed={value===stage} onClick={()=>setStage(value)}>
          {['全部','进行中','已交付'][i]} {cards.data ? rows.filter(c=>!value || c.column===value).length : '—'}
        </button>)}
      </div></>}
      <button type="button" disabled={!mesId} aria-pressed={requested} onClick={() => switchTo(requested ? previous : mesId!)}>MES 实景</button>
      <span role="status">{mode} · {recovering ? '自动重试' : live ? stream || '连接中' : '自动同步'} · {panorama ? `${members.filter(n=>n.status && !muted({state:n.status})).length}/${members.length}` : `${staff.filter(p=>!muted(p)).length}/${staff.length}`} 在线</span>
    </header>
    <div className={s.progress}>交付进度 <b>{pct === null ? '—' : `${pct}%`}</b><i><em style={{width:`${pct ?? 0}%`}} /></i>
      {['待启动','进行中','待验收','已完成'].map((label,i) => <small key={label}>{label} {cards.data ? stages[i] : '—'}</small>)}
    </div>
    {recovering && !mes ? <section className={s.canvas} role="status">正在重新核验 MES 访问权限…</section> :
    <Workspace key={key} query={query} hub={hub} people={staff.filter(p => p !== commander)} mes={mes} rows={rows}
      expanded={!!team} overview={panorama ? {networkId:network,nodes:members,departments,cards:rows,onTeam:openTeam,initial:view} : undefined}
      search={search} stage={stage} connection={live ? stream || '连接中' : requested ? 'CommHub 轮询' : '自动同步'}
      warning={recovering ? (error?'连接恢复中 · 显示上次快照':'连接恢复中 · 正在重试 Hub 鉴权') : issue ? '数据更新失败，正在重试' : !nodes || !tree.data || !cards.data ? '正在同步…' : ''} />}
  </div>;
}
