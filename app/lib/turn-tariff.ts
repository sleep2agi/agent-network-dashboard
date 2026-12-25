type Rates = { input: number; cache: number; output: number };
export type Period = Rates & { start: number; end: number };
export type Rule = {
  currency: 'USD' | 'CNY';
  billing_mode: 'auto' | 'api' | 'subscription';
  base: Rates;
  periods: Period[];
};
export type Tariff = { revision: number; rule: Rule | null };

export function manualModelId(value: string) {
  const id = value.trim();
  return id && id.length <= 100 && id.toLowerCase() !== 'unknown' ? id : null;
}

export function pricingPath(network: string, node: string, model?: string) {
  const query = new URLSearchParams({ network_id: network, node_id: node });
  if (model) query.set('model', model);
  else query.set('models', '1');
  return '/api/hub/token-usage/pricing?' + query;
}

export function parseRates(form: FormData, ids: number[]): Rule | 'rates' | 'hours' | 'full-day' {
  const currency = form.get('currency'), billing_mode = form.get('billing_mode');
  const read = (name: string) => {
    const raw = form.get(name);
    return typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  };
  const rates = (prefix: string) => {
    const r = { input: read(prefix + 'input'), cache: read(prefix + 'cache'), output: read(prefix + 'output') };
    return Object.values(r).every(n => n >= 0 && n <= 1e9) ? r : null;
  };
  const base = rates('');
  if (!base || (currency !== 'USD' && currency !== 'CNY') ||
      (billing_mode !== 'auto' && billing_mode !== 'subscription' && billing_mode !== 'api')) return 'rates';
  const periods: Period[] = [];
  const covered = new Set<number>();
  if (ids.length > 12) return 'hours';
  for (const id of ids) {
    const key = id + '-';
    const price = rates(key);
    if (!price) return 'rates';
    const start = read(key + 'start'), end = read(key + 'end');
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= 24 ||
        end < 0 || end > 24 || start === end) return 'hours';
    if (start === 0 && end === 24) return 'full-day';
    for (let h = start; h < (end < start ? end + 24 : end); h++) {
      if (covered.has(h % 24)) return 'hours';
      covered.add(h % 24);
    }
    periods.push({ start, end, ...price });
  }
  return { currency, billing_mode, base, periods };
}
