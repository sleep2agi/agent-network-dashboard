export function deleteConfirmation(target: string, zh: boolean) {
  return zh
    ? `删除「${target}」的登记记录？节点心跳或重启不会自动恢复记录。只有重新登录该账号或手动重新同步时，才会再次登记。`
    : `Delete the record for ${target}? Node heartbeats and restarts won't restore it. The account will only be registered again when you sign in again or manually resync it.`;
}

export async function deleteFailure(response: Response, zh: boolean) {
  if (response.ok) return '';
  const missing = response.status === 404 || (await response.json().catch(() => null))?.error === 'subscription_account_not_found';
  if (missing) return zh ? '账号已不存在或已被删除。' : 'This account no longer exists or has already been deleted.';
  if (response.status === 403) return zh ? '删除失败，当前账号没有删除权限。' : 'You do not have permission to delete this record.';
  return zh ? '删除失败，请稍后重试。' : 'Could not delete the record. Please try again later.';
}

export const brands = { openai:'OpenAI', grok:'Grok', antigravity:'Antigravity' } as const;
export type Provider = keyof typeof brands;
export type WindowQuota = { remaining_pct:number|null; used_pct?:number|null; reset_at:string|null };
export type Subscription = {
  id:string; network_id:string; provider:Provider; account_label:string|null; is_anonymous_fallback:boolean;
  plan_type:string|null; status:'ok'|'exhausted'|'error'|'unknown'; low_quota:boolean;
  online_node_count:number; total_node_count:number;
  nodes:{ node_id:string; alias:string; online:boolean; status:string; login_state:string; last_seen_at:string|null }[];
  quota:{ observed_at:string|null; five_hour:WindowQuota|null; weekly:WindowQuota|null; monthly:WindowQuota|null;
    billing_cycle?:'weekly'|'monthly'|null; remaining_usd?:number|null; limit_usd?:number|null;
    groups?:{ name:string; buckets:(WindowQuota & {id:string;window:string})[] }[]; active_group?:string|null };
};
export type Overview = { ok:true; network_id:string; accounts:Subscription[];
  summary:{total_accounts:number;low_quota_count:number;by_provider:Record<Provider,number>} };

type Identity = { user?:{role?:string}; credential?:{kind?:string}; networks?:{network_id:string;role:string}[] };
export function canDelete(me:Identity|undefined, network:string) {
  if (!network || !me || me.credential?.kind==='node') return false;
  return me.user?.role==='admin' || !!me.networks?.some(n=>n.network_id===network && ['owner','admin'].includes(n.role));
}

export function remaining(q:WindowQuota|null) {
  const pct=q?.remaining_pct ?? (q?.used_pct == null ? null : 100-q.used_pct);
  return pct !== null && Number.isFinite(pct) && pct>=0 && pct<=100 ? pct : null;
}

export function countdown(reset:string|null, now:number, zh:boolean) {
  if (!reset || !Number.isFinite(Date.parse(reset))) return '';
  const minutes=Math.ceil((Date.parse(reset)-now)/60000);
  if (minutes<=0) return zh?'待更新':'Awaiting update';
  const units=zh?['天','时','分']:['d','h','m'];
  const duration=[Math.floor(minutes/1440),Math.floor(minutes/60)%24,minutes%60]
    .map((v,i)=>v?`${v}${units[i]}`:'').filter(Boolean).slice(0,2).join(' ');
  return zh?`${duration}后重置`:`Resets in ${duration}`;
}
