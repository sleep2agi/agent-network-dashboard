'use client';

import { useEffect, useRef, useState } from 'react';
import { useT } from '@/app/lib/ui-lang';
import { manualModelId, parseRates, pricingPath, type Period, type Rule, type Tariff } from '@/app/lib/turn-tariff';

type Node = { node_id: string; alias: string | null; network_id?: string };
type Models = { models: string[]; configured: string[] };
const field = 'block min-h-11 w-full min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 text-base text-[var(--fg)]';
const action = 'min-h-11 min-w-11 rounded-lg bg-[var(--accent)] px-3 text-sm font-medium text-[var(--accent-fg)] disabled:opacity-50';
const ghost = 'min-h-11 min-w-11 text-sm font-medium text-[var(--accent-text)]';

async function read<T,>(url: string, signal: AbortSignal) {
  const res = await fetch(url, { cache: 'no-store', signal });
  if (!res.ok) throw Error();
  return await res.json() as T;
}

export default function TariffEditor({ network, nodes, close }: {
  network: string; nodes: Node[]; close: () => void;
}) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [extra, setExtra] = useState<Node[]>([]);
  const [node, setNode] = useState('');
  const [model, setModel] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const abort = new AbortController();
    const path = '/api/hub/nodes?' + new URLSearchParams({ network_id: network, lite: '1' });
    read<{ nodes: Node[] }>(path, abort.signal).then(data => {
      if (!abort.signal.aborted) setExtra(data.nodes.filter(row => row.network_id === network && row.node_id));
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => { abort.abort(); el.close(); };
  }, [network]);
  const options = new Map([...nodes, ...extra].map(row => [row.node_id, row.alias || row.node_id]));
  return <dialog ref={dialog} aria-labelledby="tariff-title"
    onCancel={e => { e.preventDefault(); if (!saving) close(); }}
    className="m-auto max-h-[90dvh] w-[min(94vw,32rem)] rounded-2xl border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--fg)] shadow-xl backdrop:bg-[var(--scrim)]">
    <div className="space-y-4 p-4 text-sm sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 id="tariff-title" className="text-xl font-semibold">{t('模型费率', 'Model rates')}</h2>
        <button type="button" className={ghost} disabled={saving} onClick={close}>{t('关闭', 'Close')}</button>
      </div>
      {!model ? <>
        <label className="block space-y-1"><span>{t('节点', 'Node')}</span>
          <select className={field} value={node} onChange={e => setNode(e.target.value)}>
            <option value="">{t('选择要设置的节点', 'Choose a node')}</option>
            {[...options].map(([id, label]) => <option value={id} key={id}>{label === id ? label : label + ' · ' + id.slice(-8)}</option>)}
          </select>
        </label>
        {error && <p role="alert">{t('完整列表读取失败，仅显示本期有用量的节点。', 'Only nodes with usage in this period are available.')}</p>}
        {node && <ModelPicker key={node} path={pricingPath(network, node)} select={setModel} />}
      </> : <>
        <div className="flex items-start justify-between gap-3 rounded-lg bg-[var(--bg-elevated)] px-3 py-2">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="font-medium">{options.get(node) || node}</div>
            <div className="text-xs leading-5 text-[var(--fg-muted)]">{model}</div>
          </div>
          <button type="button" className={ghost + ' shrink-0'} disabled={saving} onClick={() => setModel('')}>{t('重选', 'Change')}</button>
        </div>
        <Editor key={version} url={pricingPath(network, node, model)} busy={saving} setBusy={setSaving}
          reload={() => setVersion(v => v + 1)} done={close} />
      </>}
    </div>
  </dialog>;
}

function ModelPicker({ path, select }: { path: string; select: (model: string) => void }) {
  const t = useT();
  const [data, setData] = useState<Models>();
  const [typed, setTyped] = useState('');
  const modelId = manualModelId(typed);
  const [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    read<Models>(path, abort.signal).then(result => {
      if (Array.isArray(result.models) && Array.isArray(result.configured)) setData(result);
      else setError(true);
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [path]);
  if (error) return <p role="alert">{t('无法读取模型，请重选节点或检查权限。', 'Check access or choose another node.')}</p>;
  if (!data) return <p role="status">{t('正在读取模型…', 'Loading models…')}</p>;
  return <>
    {!!data.models.length && <div>
      <p className="mb-1">{t('已配置和最近使用的模型', 'Configured and recent models')}</p>
      <div className="max-h-52 divide-y divide-[var(--border)] overflow-y-auto">
        {data.models.map(id => <button type="button" key={id} onClick={() => select(id)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2 text-left hover:bg-[var(--bg-elevated)]">
          <span className="[overflow-wrap:anywhere]">{id}</span>
          <span className="shrink-0 text-xs text-[var(--accent-text)]">{data.configured.includes(id) ? t('编辑费率', 'Edit rates') : t('设置费率', 'Set rates')}</span>
        </button>)}
      </div>
    </div>}
    <form className="space-y-2" onSubmit={e => { e.preventDefault(); if (modelId) select(modelId); }}>
      <label htmlFor="extra-model">{t('其他模型 ID', 'Another model ID')}</label>
      <div className="flex gap-2">
        <input id="extra-model" aria-invalid={!!typed.trim() && !modelId} className={field} value={typed} maxLength={100} autoComplete="off"
          onChange={e => setTyped(e.target.value)} placeholder={t('填写上报的完整 ID', 'Exact reported ID')} />
        <button className={action + ' shrink-0'} disabled={!modelId}>{t('继续', 'Continue')}</button>
      </div>
      {typed.trim() && !modelId && <p className="text-xs text-[var(--fg-muted)]" role="status">
        {t('请填具体模型 ID，不能使用 unknown。', 'Enter a specific model ID instead of unknown.')}
      </p>}
    </form>
  </>;
}

function Editor({ url, busy, setBusy, reload, done }: {
  url: string; busy: boolean; setBusy: (busy: boolean) => void; reload: () => void; done: () => void;
}) {
  const t = useT();
  const [state, setState] = useState<Tariff>();
  const [failure, setFailure] = useState('');
  const [preview, confirm] = useState<Rule | null>();
  const [currency, setCurrency] = useState<Rule['currency']>('USD');
  const [saved, setSaved] = useState(false);
  const [ids, setIds] = useState<number[]>([]);
  const next = useRef(0);
  const [stale, setStale] = useState(false);
  const pendingSave = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    read<Tariff>(url, abort.signal).then(data => {
      if (!Number.isSafeInteger(data.revision) || data.revision < 0 ||
          (data.rule !== null && !Array.isArray(data.rule?.periods))) throw Error();
      if (abort.signal.aborted) return;
      setCurrency(data.rule?.currency ?? 'USD');
      setState(data);
      setIds(data.rule?.periods.map((_, i) => i) ?? []);
      next.current = data.rule?.periods.length ?? 0;
    }).catch(() => { if (!abort.signal.aborted) setStale(true); });
    return () => {
      abort.abort();
      pendingSave.current?.abort();
      pendingSave.current = null;
    };
  }, [url]);
  if (stale) return <div className="space-y-3">
    <p role="alert">{state ? t('费率已变更，为避免覆盖，请重新读取。', 'Rates have changed. Reload before editing.')
      : t('读取失败，请检查权限与模型 ID。', 'Check your access and model ID.')}</p>
    <button type="button" onClick={reload} className={action}>{t('重新读取', 'Reload')}</button>
  </div>;
  if (!state) return <p role="status">{t('读取中…', 'Loading…')}</p>;
  if (saved) return <div className="space-y-3">
    <p role="status">{preview ? t('费率已保存。下一轮按新费率估算。', 'Saved. New rates apply to future turns.')
      : t('已恢复默认计价。', 'Default pricing restored.')}</p>
    <button type="button" onClick={done} className={action}>{t('完成', 'Done')}</button>
  </div>;

  async function save() {
    if (busy || pendingSave.current || !state || preview === undefined) return;
    const saveRequest = new AbortController();
    pendingSave.current = saveRequest;
    const timeout = window.setTimeout(() => saveRequest.abort(), 15000);
    setBusy(true);
    setFailure('');
    try {
      const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: state.revision, rule: preview }), signal: saveRequest.signal });
      if (pendingSave.current !== saveRequest) return;
      if (res.status === 409) { setStale(true); return; }
      if (!res.ok || (await res.json()).revision !== state.revision + 1) throw Error();
      if (pendingSave.current === saveRequest) setSaved(true);
    } catch {
      if (pendingSave.current !== saveRequest) return;
      setFailure(t('未确认保存结果，请重新读取费率并检查权限。', 'Could not confirm the update. Reload and check your permissions.'));
    } finally {
      window.clearTimeout(timeout);
      if (pendingSave.current === saveRequest) {
        pendingSave.current = null;
        setBusy(false);
      }
    }
  }
  const rule = state.rule;
  const original = rule?.currency === currency ? rule : null;
  return <form className="space-y-4" onSubmit={e => {
    e.preventDefault();
    if (preview !== undefined) return;
    const draft = parseRates(new FormData(e.currentTarget), ids);
    if (typeof draft === 'string') {
      setFailure(draft === 'full-day' ? t('全天同价请填写常规单价，并移除该时段。', 'For all-day pricing, use the base rates and remove this time window.')
        : draft === 'hours' ? t('时段不能重叠，开始和结束不得相同。', 'Choose non-overlapping hours with different endpoints.')
        : t('请填写全部单价，免费项目填 0。', 'Fill in every price. Enter 0 for free usage.'));
      return;
    }
    setFailure('');
    confirm(draft);
  }}>
    <fieldset disabled={preview !== undefined} className="min-w-0 space-y-4" hidden={preview === null}>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 sm:grid-cols-2">
        <label>{t('币种', 'Currency')}
          <select className={field + ' !px-1.5 !text-sm'} name="currency" value={currency}
            onChange={e => {
              setCurrency(e.target.value === 'CNY' ? 'CNY' : 'USD');
              setFailure('');
            }}>
            <option value="USD">USD · $</option><option value="CNY">CNY · ¥</option>
          </select>
        </label>
        <label>{t('计费方式', 'Billing')}
          <select className={field + ' !px-1.5 !text-sm'} name="billing_mode" defaultValue={rule?.billing_mode ?? 'api'}>
            <option value="api">{t('按量估算', 'API')}</option><option value="subscription">{t('订阅等效', 'Subscription')}</option>
            <option value="auto">{t('按节点上报', 'Reported mode')}</option>
          </select>
        </label>
      </div>
      <div className="space-y-2">
        <p className="font-medium">{t('每百万 Token 单价', 'Rates per million tokens')} · {currency}</p>
        <Rates currency={currency} value={original?.base} />
      </div>
      {ids.map((id, i) => {
        const period = rule?.periods[id];
        return <section key={id} className="space-y-2 rounded-lg bg-[var(--bg-elevated)] p-2 sm:p-3" aria-label={t('分时费率', 'Time rates')}>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <Hours id={id} period={period} />
            <button type="button" className={ghost + ' text-xl'} aria-label={t(`移除 ${i + 1}`, `Remove ${i + 1}`)}
              onClick={() => setIds(ids.filter(n => n !== id))}>×</button>
          </div>
          <Rates prefix={id + '-'} currency={currency} value={original?.periods[id]} />
        </section>;
      })}
      {preview === undefined && ids.length < 12 && <button type="button" className={ghost} onClick={() => setIds([...ids, next.current++])}>
        {t('+ 添加分时费率', '+ Add time window')}
      </button>}
      {!!ids.length && <p className="text-xs text-[var(--fg-muted)]">{t('北京时间，可跨午夜。到结束整点恢复常规价格。', 'UTC+8, including start and excluding end. Overnight windows are supported.')}</p>}
    </fieldset>
    <div className="[@media(min-height:760px)]:sticky bottom-0 space-y-2 border-t border-[var(--border)] bg-[var(--bg-secondary)] py-3">
      {rule && !original && preview !== null && <p role="status" className="text-sm font-medium">
        {rule.currency} → {currency} · {t('单价按币种分别填写，不自动换算。', 'Enter separate rates for each currency. No conversion.')}
      </p>}
      <p className="text-xs leading-5 text-[var(--fg-muted)]">{preview === null
        ? t('移除自定义费率后，使用内置单价。无可用单价时显示未知。', 'Restore built-in prices. Missing prices will be shown as unknown.')
        : t('仅影响此节点和模型的新记录，历史金额不变。', 'Only future records for this node and model change.')}</p>
      {failure && <div role="alert" className="text-[var(--danger)]">{failure}
        {preview !== undefined && <button type="button" className={ghost + ' px-2'} onClick={reload}>{t('重新读取', 'Reload')}</button>}
      </div>}
      {preview === undefined ? <div className="flex items-center justify-end gap-4">
        {rule && <button type="button" className={ghost} onClick={() => { setFailure(''); confirm(null); }}>{t('恢复默认', 'Reset')}</button>}
        <button className={action} type="submit">{t('核对费率', 'Review')}</button>
      </div> : <div className="flex items-center justify-end gap-4">
        <button type="button" className={ghost} disabled={busy} onClick={() => { confirm(undefined); setFailure(''); }}>{t('返回编辑', 'Back')}</button>
        <button type="button" className={action} disabled={busy} onClick={save}>{busy ? t('保存中…', 'Saving…')
          : preview === null ? t('确认恢复', 'Reset rates') : t('确认保存', 'Save rates')}</button>
      </div>}
    </div>
  </form>;
}

function Rates({ prefix = '', currency, value }: {
  prefix?: string; currency: Rule['currency']; value?: Rule['base'];
}) {
  const t = useT();
  // Preserve unsaved edits, including explicit zeroes, only within their own currency and window.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const labels = { input: t('未命中输入', 'Uncached'), cache: t('缓存读取', 'Cache read'), output: t('输出', 'Output') };
  return <div className="grid grid-cols-3 gap-2">
    {(['input', 'cache', 'output'] as const).map(k =>
      <label key={k} className="text-xs leading-6 text-[var(--fg-muted)]">{labels[k]}
        <input className={field} type="number" inputMode="decimal" min={0} max={1e9} step="any" required
          name={prefix + k} value={drafts[currency + k] ?? value?.[k] ?? ''} placeholder="—"
          onChange={e => setDrafts({ ...drafts, [currency + k]: e.target.value })} />
      </label>)}
  </div>;
}

function Hours({ id, period }: { id: number; period?: Period }) {
  const t = useT();
  return <div className="flex items-center gap-1.5">
    {(['start', 'end'] as const).map(k => <label key={k} className="flex items-center gap-1.5 text-xs">
      {k === 'end' && <span aria-hidden>–</span>}
      <span className="sr-only">{k === 'start' ? t('开始时间', 'Start') : t('结束时间', 'End')}</span>
      <select name={id + '-' + k} className={field + ' !w-auto !px-1 !text-sm'} defaultValue={period?.[k] ?? (k === 'start' ? 22 : 6)}>
        {Array.from({ length: k === 'start' ? 24 : 25 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
      </select>
    </label>)}
  </div>;
}
