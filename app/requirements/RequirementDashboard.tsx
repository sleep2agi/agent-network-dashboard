'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { peopleOptions } from '../lib/requirement-people';
import { projectOptions } from '../lib/requirement-projects';
import { loadDashboard, periods, states, type DashboardData, type Day, type Period } from '../lib/requirement-dashboard';
import { REQUIREMENT_COLUMN_LABEL } from '../lib/status';
import { useProjectCatalog } from './ProjectFilter';
import { useRequirementPeople } from './ResponsibilityFilter';
import TaskNodeUsage from './TaskNodeUsage';
import css from './RequirementDashboard.module.css';

function setParam(key: string, value: string) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  window.history.replaceState(null, '', url);
}

function listHref(project: string, status: string, tag?: string) {
  const params = new URLSearchParams({ status, include_archived: '0' });
  if (project) params.set('project_id', project);
  if (tag) params.set('tag', tag);
  return `/requirements?${params}`;
}

export default function RequirementDashboard({ networkId, children }: { networkId: string; children: ReactNode }) {
  const params = useSearchParams();
  const raw = params.get('period') ?? '';
  const period = Object.hasOwn(periods, raw) ? raw as Period : 'week';
  const project = params.get('project_id') || '';
  const [refresh, setRefresh] = useState(0);
  const { catalog } = useProjectCatalog(networkId, refresh);
  const { catalog: people } = useRequirementPeople(refresh, networkId);
  const projects = catalog.status === 'ready' ? projectOptions(catalog.projects) : [];
  const names = new Map(people.status === 'ready' ? peopleOptions(people.people).map(p => [p.value, p.label]) : []);
  const projectNames = new Map(projects.map(p => [p.id, p.label]));

  return (
    <div className={css.page} data-requirements-root data-testid="requirements-dashboard">
      <header className={css.header}><h1>需求</h1>{children}</header>
      <div className={css.toolbar}>
        <div className={css.periods} role="group" aria-label="时间范围">
          {Object.entries(periods).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={id === period} onClick={() => setParam('period', id)}>{label}</button>
          ))}
        </div>
        <div className={css.actions}>
          <select aria-label="筛选项目" value={project} onChange={event => setParam('project_id', event.target.value)}>
            <option value="">全部项目</option>
            <option value="none">无项目</option>
            {project && project !== 'none' && !projectNames.has(project) && <option value={project}>{project}</option>}
            {projects.map(p => <option key={p.id} value={p.id}>{p.label}{p.archived ? '（已归档）' : ''}</option>)}
          </select>
          <button type="button" onClick={() => setRefresh(n => n + 1)}>刷新</button>
        </div>
      </div>
      {catalog.status === 'failed' || catalog.status === 'mismatch' ? <p role="status">项目列表不可用，可点击刷新重试。</p> : null}
      <Results key={JSON.stringify([networkId, project, period])} network={networkId} project={project} period={period}
        refresh={refresh} projectNames={projectNames} names={names} back={params.toString()} />
    </div>
  );
}

type Scope = { network: string; project: string; period: Period; refresh: number };
type Labels = { names: Map<string, string>; projectNames: Map<string, string>; back: string };

function Results({ network, project, period, refresh, ...labels }: Scope & Labels) {
  const [result, setResult] = useState<{ data?: DashboardData; error?: string; refresh: number }>({ refresh: -1 });
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort('timeout'), 20000);
    let active = true;
    loadDashboard(network, project, period, controller.signal)
      .then(data => { if (active) setResult({ data, refresh }); })
      .catch(err => {
        if (!active) return;
        const error = controller.signal.aborted ? '读取超时，请刷新重试。' : err instanceof Error ? err.message : '读取失败，请刷新重试。';
        setResult({ error, refresh });
      })
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [network, project, period, refresh]);

  const { data } = result;
  return (
    <>
      {result.refresh !== refresh ? <p role="status">{data ? '正在更新，暂时显示上次统计…' : '正在加载仪表盘…'}</p>
        : result.error ? <p role="alert">{result.error}</p> : null}
      {data && <Overview data={data} period={period} project={project} network={network} refresh={refresh} {...labels} />}
    </>
  );
}

const number = new Intl.NumberFormat('zh-CN');
const dateTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const titles = { today: '今天完成', week: '本周完成', month: '本月完成', all: '累计完成' };
function Overview({ data, period, project, names, projectNames, back, network, refresh }: Labels & Scope & { data: DashboardData }) {
  const [more, setMore] = useState(false);
  const t = data.totals;
  const who = (p?: { kind: string; id: string } | null) => p ? names.get(`${p.kind}:${p.id}`) || p.id : '未记录完成者';
  const recent = more ? data.recent : data.recent.slice(0, 5);
  const days = period === 'week' ? (new Date().getDay() + 6) % 7 + 1 : period === 'month' ? new Date().getDate() : 14;
  const spark = data.daily.slice(-days);
  const max = Math.max(1, ...spark.map(d => d.n));
  // Monday at the top, with no synthetic days after today in the final column.
  const elapsedDays = (new Date(data.daily.at(-1)!.date + 'T12:00:00').getDay() + 6) % 7 + 1;
  const lastWeek = data.daily.slice(-days - 7, -7).reduce((sum, d) => sum + d.n, 0);
  const comparison = period === 'today' ? `昨天 ${data.daily.at(-2)!.n} 件` : period === 'week' ? `上周同期 ${lastWeek} 件`
    : period === 'month' ? '1 日至今天' : '全部时间';
  const badge = data.loaded !== undefined || t.done_approx > 0;
  return (
    <div className={css.results}>
      {badge && <div className={css.notes} role="status">
        {data.loaded !== undefined && <span>当前 Hub 未提供完整统计，仅统计已载入的 {data.loaded} 条需求</span>}
        {t.done_approx > 0 && <span>{t.done_approx} 件含估算</span>}
      </div>}
      <section className={css.metrics} aria-label="任务概览">
        <div className={css.card}>
          <h2>{titles[period]}</h2><strong>{number.format(t.done)}</strong>
          <small>{comparison}</small>
          {period !== 'today' && <div aria-hidden className={css.spark}>{spark.map(d =>
            <i key={d.date} style={{ height: `${100 * d.n / max}%` }} />)}</div>}
        </div>
        <div className={css.card}><h2>本期新建</h2><strong>{number.format(t.created)}</strong><small>其中完成 {t.created_done} 件</small></div>
        <Link className={css.card} href={listHref(project, 'doing')}><h2>当前进行中 ›</h2><strong>{number.format(t.doing)}</strong><small>全部未归档</small></Link>
        <div className={css.card}><h2>本期完成率</h2><strong>{t.created ? `${Math.round(100 * t.created_done / t.created)}%` : '—'}</strong>
          <small>{t.created ? `${t.created_done} / ${t.created} 件` : '本期没有新建任务'}</small></div>
      </section>
      <div className={css.pair}>
        <DayChart days={data.daily.slice(-30)} />
        <section className={`${css.card} ${css.recent}`} data-expanded={more}>
          <h2>最近完成 <small>{periods[period]} · 共 {t.done} 件</small></h2>
          {recent.map(r => (
            <Link className={css.row} key={r.id} href={`/requirements/${encodeURIComponent(r.id)}?from=${encodeURIComponent(back)}`}>
              <span><b>{r.seq ? `#${r.seq} ` : ''}{r.name}</b>
                <small>{who(r.completed_by)}{r.archived ? ' · 已归档' : ''}</small></span>
              <time dateTime={r.completed_at}>{r.completed_at_approx ? '约 ' : ''}{dateTime.format(new Date(r.completed_at))}</time>
            </Link>
          ))}
          {!recent.length && <p>{periods[period]}暂无完成记录</p>}
          {data.recent.length > 3 && <button className={data.recent.length <= 5 ? css.mobileMore : undefined} type="button" aria-expanded={more} onClick={() => setMore(!more)}>{more ? '收起' : `显示更多（${data.recent.length} 条）`}</button>}
        </section>
      </div>
      <div className={css.columns}>
        <Ranking title="完成榜" period={period} items={data.leaders.map(p => ({ id: `${p.kind}:${p.id}`, label: who(p), n: p.n }))} />
        <Ranking title="项目分布" period={period} items={data.projects.map(p => ({
          id: p.project_id || 'none', label: p.project_id ? projectNames.get(p.project_id) || p.project_id : '无项目', n: p.n,
        }))} onPick={id => setParam('project_id', id === project ? '' : id)} />
      </div>
      <TaskNodeUsage network={network} refresh={refresh} />
      <div className={css.wideHeat}><DayChart days={data.daily.slice(-(51 * 7 + elapsedDays))} heat /></div>
      <div className={css.narrowHeat}><DayChart days={data.daily.slice(-(11 * 7 + elapsedDays))} heat /></div>
      {data.tags.length > 0 && <section className={`${css.card} ${css.tags}`}>
        <h2>标签状态 <small>当前未归档 · 多个标签分别计入</small></h2>
        <table>
          <thead><tr><th scope="col">标签</th>{states.map(s => <th scope="col" key={s}>{REQUIREMENT_COLUMN_LABEL[s]}</th>)}</tr></thead>
          <tbody>{data.tags.map(row => <tr key={JSON.stringify(row.tag)}>
            <th scope="row">{row.tag || '无标签'}</th>
            {states.map(s => <td key={s}>{row.tag && row[s] ?
              <Link aria-label={`${row.tag} · ${REQUIREMENT_COLUMN_LABEL[s]} ${row[s]} 件`} href={listHref(project, s, row.tag)}>{row[s]}</Link> : row[s]}</td>)}
          </tr>)}</tbody>
        </table>
      </section>}
    </div>
  );
}

function Ranking({ title, items, period, onPick }: {
  title: string; items: { id: string; label: string; n: number }[]; period: Period; onPick?: (id: string) => void;
}) {
  const [more, setMore] = useState(false);
  const max = Math.max(1, ...items.map(i => i.n));
  return (
    <section className={css.card}>
      <h2>{title} <small>{periods[period]}</small></h2>
      {!items.length && <p>本期暂无记录</p>}
      {(more ? items : items.slice(0, 5)).map((item, index) => {
        const content = <><small>{index + 1}</small><span><b>{item.label}</b><i style={{ width: `${100 * item.n / max}%` }} /></span>{item.n}</>;
        return onPick ? <button key={item.id} type="button" className={css.rank} onClick={() => onPick(item.id)}>{content}</button>
          : <div key={item.id} className={css.rank}>{content}</div>;
      })}
      {items.length > 5 && <button type="button" aria-expanded={more} onClick={() => setMore(!more)}>{more ? '收起' : '显示更多'}</button>}
    </section>
  );
}

function DayChart({ days, heat = false }: { days: Day[]; heat?: boolean }) {
  const [selection, setIndex] = useState<number | null>(null);
  const index = Math.min(selection ?? days.length - 1, days.length - 1);
  const max = Math.max(1, ...days.map(day => day.n));
  const selected = days[index];
  const format = (day: Day) => `${day.date} · ${day.n} 件`;
  const title = heat ? `近 ${Math.ceil(days.length / 7)} 周活跃` : '近 30 天完成趋势';
  return (
    <section className={`${css.card} ${css.chart}`}>
      <h2>{title}<small>共 {number.format(days.reduce((sum, d) => sum + d.n, 0))} 件</small></h2>
      <div className={heat ? css.heat : css.bars} role="group" aria-label={title}>
        {days.map((d, i) => (
          <button type="button" key={d.date} aria-label={format(d)} title={format(d)} aria-pressed={index === i} tabIndex={index === i ? 0 : -1}
            onClick={() => setIndex(i)} onPointerEnter={e => { if (e.pointerType === 'mouse') setIndex(i); }}
            onKeyDown={event => {
              const delta = { ArrowLeft: heat ? -7 : -1, ArrowRight: heat ? 7 : 1, ArrowUp: -1, ArrowDown: 1 }[event.key];
              if (!delta) return;
              event.preventDefault();
              const next = Math.max(0, Math.min(days.length - 1, i + delta));
              setIndex(next);
              event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
            }}
            style={{ '--level': heat && d.n ? Math.ceil(4 * d.n / max) / 4 : d.n / max } as CSSProperties}><i /></button>
        ))}
      </div>
      {!heat && <div className={css.axis}>{[0, 7, 14, 21, 29].map(i => <small key={i}>{days[i].date.slice(5).replace('-', '/')}</small>)}</div>}
      <div className={css.reading}>
        <button type="button" aria-label="查看前一日" disabled={!index} onClick={() => setIndex(index - 1)}>‹</button>
        <output>{format(selected)}</output>
        <button type="button" aria-label="查看后一日" disabled={index === days.length - 1} onClick={() => setIndex(index + 1)}>›</button>
      </div>
    </section>
  );
}
