import { test, expect } from 'bun:test';
import { arrange, links, progress } from '../app/studio/model';

test('进度按清单与完成状态计算，空范围无百分比', () => {
  expect(progress([])).toBeNull();
  expect(progress([{column:'done'}, {column:'doing',checklist_count:{done:1,total:4}}])).toBe(63);
});

test('不均匀八组与大部门布局保留所有人且不相交', () => {
  for (const counts of [[6,3,2,2,2,2,2,1], [30,1,1], [1]]) {
    const staff = counts.flatMap((n,group) => Array.from({length:n}, () => ({group})));
    const { positions, boxes } = arrange(staff);
    expect(positions.length).toBe(staff.length);
    for (const a of boxes) for (const b of boxes) if (a !== b && a.x === b.x)
      expect(a.y+a.h <= b.y || b.y+b.h <= a.y).toBe(true);
  }
});

test('派工去重、回执转绿、合并回流，未知目标不连线', () => {
  const hub = {id:'h',alias:'指挥'}, p = {id:'p',alias:'合成一'};
  const send = {id:1,type:'task.dispatch',to_node:p.alias};
  const paths = links([send,send,{...send,id:2,type:'task.deliver'},
    {...send,id:3,to_node:'未知'}, {id:4,type:'git.merge',from_node:p.alias},
    {...send,id:5,type:'task.rollback'}, {...send,id:6,type:'task.progress',from_node:'未知'}], [], [p], hub);
  expect(paths.map(l=>[l.a,l.b,l.action,l.weight])).toEqual([['h','p','回执',2],['p','h','合并',1]]);
});
