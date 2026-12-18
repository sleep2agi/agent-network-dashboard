import { test, expect } from 'bun:test';
import { starMap, matchesStar, visibleFlows } from '../app/studio/star-map';

const nodes=Array.from({length:507},(_,i)=>({networkId:'local',id:String(i),alias:`Node${i}`,status:'offline',
  team:i<215?{id:'a',name:'甲'}:i<424?null:i<470?{id:'b',name:'其他',aggregate:true}:i<506?{id:'c',name:'丙'}:{id:'d',name:'丁'}}));

test('五圈独立落点，状态更新和输入顺序不影响席位，收纳盘排在业务盘之后',()=>{
  const {stars,radius,teams}=starMap('local',[...nodes,nodes[0],{...nodes[0],id:'hidden',networkId:'foreign'}]);
  expect(teams.map(t=>t.count)).toEqual([215,36,46,209,1]);
  expect([0,1,2,3,4].map(i=>stars.filter(s=>s.ring===i).length)).toEqual([88,95,101,108,115]);
  const points=list=>list.map(s=>[s.node.id,s.x,s.y]);
  expect(points(starMap('local',nodes.map(n=>({...n,status:'working'})).reverse()).stars)).toEqual(points(stars));
  let min=Infinity;
  stars.forEach((a,i)=>{for(const b of stars.slice(i+1))min=Math.min(min,Math.hypot(a.x-b.x,a.y-b.y));});
  expect((min-2*radius)*.461).toBeGreaterThan(3.98);
  expect(starMap('local',nodes.concat(nodes.map(n=>({...n,id:'more'+n.id})))).stars).toHaveLength(1014);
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
