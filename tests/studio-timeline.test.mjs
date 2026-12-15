import { test, expect } from 'bun:test';
import { pulse, previews, stamp, versions } from '../app/studio/timeline';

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
