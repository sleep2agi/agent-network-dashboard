import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { studioScope, matchesPath, mesPath } from '../app/studio/source';

test('Studio 仅连接实时流，画布、全屏及 HUD 不提供时间控制',()=>{
  const read = file => readFileSync(new URL(`../app/studio/${file}.tsx`,import.meta.url),'utf8');
  expect(read('page')).toContain('mode=live');
  for (const file of ['page','Canvas','Workspace','Panels']) expect(read(file)).not.toMatch(/演示|回放|暂停|历史版本|replay|type="range"/i);
  expect(read('Panels')).toContain('sandbox="allow-scripts"');
});
test('路径检索与数据域同步，缺失和同名歧义时禁用实景',()=>{
  const choices=[{id:'a',path:'合成组织 / 研发'},{id:'b',path:mesPath}];
  expect(choices.filter(c=>matchesPath(c.path,'mes  tmai'))).toEqual([choices[1]]);
  expect(['a','b','a','b',''].map(id=>studioScope(choices,id).requested)).toEqual([false,true,false,true,false]);
  expect(studioScope([], 'b').requested).toBe(false);
  expect(studioScope([...choices,{id:'c',path:mesPath}], 'b').requested).toBe(false);
});
