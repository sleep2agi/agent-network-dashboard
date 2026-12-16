import {test,expect} from 'bun:test';
import {latestFrames,stamp,pulse,when} from '../app/studio/timeline';

test('每屏仅取最新合法提交，乱序、重复目录和短 SHA 不回退',()=>{
  const old={commit:'a'.repeat(40),ts:'2026-01-01 23:57'};
  const latest={commit:'b'.repeat(40),ts:'2026-01-02 00:03'};
  const list=latestFrames([{screen:'一',revisions:[latest,old]},{screen:'二',revisions:[old]},
    {screen:'一',revisions:[old,{commit:'abc',ts:'2026-01-02 00:30'}]}],'2026-01-02 00:31');
  expect(list.map(f=>[f.screen,f.commit])).toEqual([['一',latest.commit],['二',old.commit]]);
  expect(latestFrames([{screen:'一',revisions:[latest,old]}],'2026-01-02 00:01')[0].commit).toBe(old.commit);
  expect(latestFrames([{screen:'一',revisions:[latest,old]}],'')).toEqual([]);
});
test('Hub 无时区 UTC 与 MES 上海时间落入相同小时',()=>{
  expect(when({created_at:'2026-01-01 16:10:12'})).toBe(stamp('2026-01-02 00:10:12'));
  expect(when({created_at:'2026-01-01T16:10:12Z'})).toBe(stamp('2026-01-02 00:10:12'));
});
test('实时窗口跨午夜补零，不以旧台账末条代替当前小时',()=>{
  const hourly=[{hour:'2026-01-01 22',commits:7},{hour:'2026-01-02 01',commits:11}];
  const now=stamp('2026-01-02 03');
  expect(pulse({dev_ledger:{hourly}},[],now).bars.map(h=>h.value)).toEqual([0,0,7,0,0,11,0,0]);
  expect(pulse({dev_ledger:{hourly}},[],now+86400000).peaks).toEqual([]);
});
