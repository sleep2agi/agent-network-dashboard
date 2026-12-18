import { test, expect } from 'bun:test';
import { starMap, matchesStar, visibleFlows, camera,home,hit,arc } from '../app/studio/star-map';
import {roster} from '../app/studio/star-data';

const nodes=Array.from({length:507},(_,i)=>({networkId:'local',id:String(i),alias:`Node${i}`,status:'offline',
  team:i<215?{id:'a',name:'甲'}:i<424?null:i<470?{id:'b',name:'其他',aggregate:true}:i<506?{id:'c',name:'丙'}:{id:'d',name:'丁'}}));

test('三维独立落点，状态更新和输入顺序不影响席位，未分组位于远景',()=>{
  const {stars,teams}=starMap('local',[...nodes,nodes[0],{...nodes[0],id:'hidden',networkId:'foreign'}]);
  expect(teams.map(t=>t.count)).toEqual([215,36,1,46,209]);
  expect(stars.filter(s=>s.z < -300)).toHaveLength(209);
  const points=list=>list.map(s=>[s.node.id,s.x,s.y,s.z]);
  expect(points(starMap('local',nodes.map(n=>({...n,status:'working'})).reverse()).stars)).toEqual(points(stars));
  expect(new Set(stars.map(s=>`${s.x},${s.y},${s.z}`)).size).toBe(507);
  expect(starMap('local',nodes.concat(nodes.map(n=>({...n,id:'more'+n.id})))).stars).toHaveLength(1014);
});

test('同名分支按 ID 拆分，孙级归属首层，直属单列，空分支不参与',()=>{
  const departments=[{id:'r',name:'甲'},...['a','b','c'].map(id=>({id,parent_id:'r',name:'组'})),{id:'d',parent_id:'a',name:'孙'}];
  const members=roster('local',{departments},[],['r','a','b','d'].map(id=>({node_id:id,department_id:id})));
  expect(starMap('local',members).teams.map(t=>[t.key,t.parent,t.count])).toEqual([['team:a','甲',2],['team:b','甲',1],['team:r','甲',1]]);
});
test('近大远小，旋转一周归位，重叠时命中前景，弧线抬升',()=>{
  const p={x:0,y:0,z:100},q={...p,z:-100},project=camera(home,1200,650);
  expect(project(p).k).toBeGreaterThan(project(q).k);
  expect(camera({...home,yaw:Math.PI*2},1200,650)(p).x).toBeCloseTo(600);
  const pts=[q,p].map(v=>({...project(v),r:3}));
  expect(hit(pts,600,325).z).toBe(100);
  expect(hit(pts,604,325)).toBeUndefined();
  expect(arc(p,q,.5).z).toBeGreaterThan(0);
});
test('缺少归属不等于明确未分组；名称和状态取交集',()=>{
  expect(starMap('local',[nodes[220],{...nodes[0],team:undefined}]).teams).toHaveLength(2);
  expect(matchesStar({...nodes[0],status:'error'},' NODE0 ','error')).toBe(true);
  expect(matchesStar(nodes[0],'node','working')).toBe(false);
  expect(matchesStar(nodes[0],'','all')).toBe(true);
});

test('实时箭头限三条，去重、合并同向同类，排除失权端点、过期和跨网事件',()=>{
  const event={networkId:'local',id:'1',from:'a',to:'b',at:99,kind:'task'};
  const list=[event,event,{...event,id:'2'},{...event,id:'3',from:'b',to:'a'}, {...event,id:'4',kind:'reply'}, {...event,id:'5',to:'c'}];
  const ids=new Set(['a','b','c']);
  expect(visibleFlows('local',ids,list,100).map(f=>f.count)).toEqual([2,1,1]);
  expect(visibleFlows('local',ids,list,2099)).toHaveLength(0);
  expect(visibleFlows('local',ids,[{...event,to:'hidden'},{...event,networkId:'foreign'}],100)).toHaveLength(0);
});
