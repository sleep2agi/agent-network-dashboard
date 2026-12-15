import { test, expect } from 'bun:test';
import { pulse, previews, stamp, versions, wallTime, replayStart } from '../app/studio/timeline';
import { replayUrls } from '../app/studio/source';

const urls = replayUrls('?network_id=fixture');
test('回放计划和 SSE 均锁定 60 分钟且保留网络',()=>{
  expect(urls.plan).toBe('/api/studio/replay-plan?network_id=fixture&target_minutes=60');
  expect(urls.stream).toBe('/api/studio/events?network_id=fixture&mode=replay&duration_minutes=60');
});
test('page-at 屏幕参数隔离，跨午夜按上海时间展示',()=>{
  const at=stamp('2026-01-01T17:14:00Z');
  const u=new URL(urls.page('一&ts=2',at),'https://example.org');
  expect(u.pathname).toBe('/api/studio/mes/page-at');
  expect(u.searchParams.getAll('ts')).toEqual(['2026-01-01T17:14:00.000Z']);
  expect(u.searchParams.get('screen')).toBe('一&ts=2');
  expect(wallTime(at)).toBe('2026-01-02 01:14');
});
test('首帧采用实际计划秒数，拒绝损坏时钟',()=>{
  const first={planned_seconds:3605.2,first_ts:'2026-01-01T17:14:00Z',count:246};
  expect(replayStart(first)).toEqual(first);
  for(const bad of [{first_ts:'?'},{planned_seconds:0},{count:-1}]) expect(()=>replayStart({...first,...bad})).toThrow();
});

const old = 'a'.repeat(40), latest = 'b'.repeat(40);
const screens = ['one','two','three'].map(screen => ({screen, path:`screens/${screen}`, revisions:[
  {commit:old,ts:'2026-01-01 22:30'}, {commit:latest,ts:'2026-01-02 00:30'}, {commit:'abc',ts:'2026-01-02 01:30'}]}));
test('回放不穿越，页面事件只能选该屏真实版本', () => {
  expect(versions(screens)).toHaveLength(6);
  expect(previews(screens,[],stamp('2026-01-01 23')).map(r=>r.commit)).toEqual([old,old]);
  expect(previews(screens,[{screen:'three',commit:old}],Infinity)[0]).toMatchObject({screen:'three',commit:old});
  expect(previews(screens,[{screen:'three',commit:'abc'}],Infinity)[0].screen).toBe('one');
});
test('跨午夜台账补空小时，标出实际双峰', () => {
  const hourly=[{hour:'2026-01-01 22',commits:7},{hour:'2026-01-02 01',commits:11},{hour:'2026-01-02 03',commits:1}];
  const {bars,peaks}=pulse({dev_ledger:{hourly}},[],0);
  expect(bars.map(h=>h.value)).toEqual([0,0,7,0,0,11,0,1]);
  expect(peaks.map(h=>h.label)).toEqual(['01','22']);
  expect(stamp('2026-01-01 22')).toBe(Date.parse('2026-01-01T14:00:00Z'));
});
