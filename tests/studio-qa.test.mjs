import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { studioScope, matchesPath, mesPath } from '../app/studio/source';

test('演示标识在宿主工具条内，独立于 iframe 成功或失败分支',()=>{
  const read = file => readFileSync(new URL(`../app/studio/${file}.tsx`,import.meta.url),'utf8');
  const label = '基于真实开发过程的演示系统';
  expect(read('Panels').match(/<dialog[^>]*>\s*<div>([\s\S]*?)<\/div>/)?.[1]).toContain(label);
  expect(read('Canvas').match(/<footer>([\s\S]*?)<\/footer>/)?.[1]).toContain(label);
});
test('路径检索与数据域同步，缺失和同名歧义时禁用实景',()=>{
  const choices=[{id:'a',path:'合成组织 / 研发'},{id:'b',path:mesPath}];
  expect(choices.filter(c=>matchesPath(c.path,'mes  tmai'))).toEqual([choices[1]]);
  expect(['a','b','a','b',''].map(id=>studioScope(choices,id).requested)).toEqual([false,true,false,true,false]);
  expect(studioScope([], 'b').requested).toBe(false);
  expect(studioScope([...choices,{id:'c',path:mesPath}], 'b').requested).toBe(false);
});
