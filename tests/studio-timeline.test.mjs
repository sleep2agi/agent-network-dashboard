import {test,expect} from 'bun:test';
import {latestFrames,mesDisplay,previewFrame,stamp,pulse,when} from '../app/studio/timeline';

test('MES now 信封与平铺时间均可恢复双屏和当前分钟事件',()=>{
  const data={ts:'2026-12-17T03:15:26',display:'2026-12-17 03:15'};
  const screens=['A','B'].map(screen=>({screen,revisions:[{ts:'2026-12-17T03:14:59',commit:'a'.repeat(40)}]}));
  for(const payload of [{ok:true,data},{display:data.display},{data,display:'2026-12-17 02:00'}]) {
    const display=mesDisplay(payload);
    expect(display).toBe(data.display);
    expect(latestFrames(screens,display)).toHaveLength(2);
    expect(when({ts:data.ts})).toBeLessThan(stamp(display)+60000);
  }
  expect(mesDisplay()).toBe('');
  expect(latestFrames(screens,mesDisplay({data:{}}))).toHaveLength(0);
});

test('同屏 20 秒内更新，缺 SHA 的旧事件不能给新屏附上摘要或交接人',()=>{
  const old={ts:'2026-01-01 12:00:00',commit:'b'.repeat(40)};
  const current={ts:'2026-01-01 12:00:20',commit:'c'.repeat(40)};
  const [frame]=latestFrames([{screen:'B.html',revisions:[current,old]}],'2026-01-01 12:01');
  const missing={screen:'B.html',e:{ts:old.ts},summary:'旧版无SHA',direction:'甲 → 乙'};
  const stale=[missing,{...missing,commit:old.commit},{...missing,commit:current.commit.slice(0,8)},
    {...missing,screen:'A.html',commit:current.commit}];
  expect(previewFrame(frame,stale)).toEqual({...frame,caption:undefined,direction:undefined});
  const exact={screen:'B.html',commit:current.commit,summary:'新版',direction:'丙 → 丁'};
  expect(previewFrame(frame,[...stale,exact])).toEqual({...frame,caption:'新版',direction:'丙 → 丁'});
});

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
