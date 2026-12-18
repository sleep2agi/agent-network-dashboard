import {test,expect} from 'bun:test';
import {roster,recent,relations,verdict} from '../app/studio/star-data';
import {arrange} from '../app/studio/model';

const tree={departments:[{id:'root',name:'总队'},{id:'child',name:'小组',parent_id:'root'}]};
const agents=Array.from({length:36},(_,i)=>({node_id:`n${i}`,alias:`星${i}`,grade:`D${i%4+1}`}));
const members=roster('local',tree,[{people:[{user_id:'u',department:{id:'child'},agents}],
  agents_without_owner:[{node_id:'x',department_id:null},{node_id:'y'},{node_id:'z',network_id:'other'}]}],
  [{node_id:'n0',alias:'更新',status:'working'},{node_id:'z',network_id:'other'}]);

test('目录补齐无会话成员，跨网隔离，明确未分组和未知分开',()=>{
  expect(members).toHaveLength(38);
  expect(members.find(n=>n.id==='x').team).toBeNull();
  expect(members.find(n=>n.id==='y').team).toBeUndefined();
  expect(members.find(n=>n.id==='n0').alias).toBe('更新');
});
test('真实父子路径进入 36 人大组，不折叠，同级并列',()=>{
  const team=members.filter(n=>n.team?.id==='root');
  expect(team[0].path).toBe('总队 / 小组');
  const {positions}=arrange(team,false);
  expect(positions).toHaveLength(36);
  expect(positions.map(n=>n.grade)).toEqual(['D4','D3','D2','D1'].flatMap(g=>Array(9).fill(g)));
});
const now=Date.UTC(2026,11,18);
const rows=Array.from({length:8},(_,i)=>({task_id:`t${i}`,from_node_id:'n0',to_node_id:`n${i+1}`,created_at:new Date(now-i*1000).toISOString()}));
test('A 取最近五名，A/B 仅双向已观察到的记录，文件无方向',()=>{
  const data=recent(members,[...rows.reverse(),...rows,{...rows[7],task_id:'r',from_node_id:'n1',to_node_id:'n0',attachments:[{name:'合成.pdf'}]}],now);
  expect(data).toHaveLength(9);
  expect(relations(data,'n0','').edges.map(e=>e.to)).toEqual(['n1','n2','n3','n4','n5']);
  const pair=relations(data,'n0','n1');
  expect(pair.edges).toHaveLength(2);
  expect(pair.records.flatMap(r=>r.files)).toEqual(['合成.pdf']);
  expect(relations(data,'n1','n2').edges).toHaveLength(0);
});
test('不可见 ID 不回退别名，重名、越网、过期和未来事件不画线',()=>{
  const t={...rows[0],from_name:'更新',to_name:'星1'};
  expect(recent(members,[{...t,from_node_id:'hidden'},{...t,network_id:'other'}],now)).toEqual([]);
  expect(recent([...members,{id:'other',alias:'更新'}],[{...t,from_node_id:null}],now)).toEqual([]);
  expect(recent(members,rows,now+900001)).toEqual([]);
  expect(recent(members,rows,now-10000)).toEqual([]);
});
test('权限只接受明确裁决，历史或未知字段绝不推导允许',()=>{
  expect(['allowed','restricted','unknown',true,rows[0],null].map(verdict)).toEqual(['allowed','restricted',...Array(4).fill('unverified')]);
});
