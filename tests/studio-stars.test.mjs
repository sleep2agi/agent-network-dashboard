import { test, expect } from 'bun:test';
import { starMap, matchesStar, visibleFlows, camera,home,hit,arc } from '../app/studio/star-map';
import {roster} from '../app/studio/star-data';
import {placeLabel,routeFlow} from '../app/studio/star-screen';

const nodes=Array.from({length:507},(_,i)=>({networkId:'local',id:String(i),alias:`Node${i}`,status:'offline',
  team:i<215?{id:'a',name:'甲'}:i<424?null:i<470?{id:'b',name:'其他',aggregate:true}:i<506?{id:'c',name:'丙'}:{id:'d',name:'丁'}}));

const sample=[52,42,21,18,14,12,12,9,9,8,6,4,24,22,36,26,285].flatMap((count,j)=>
  Array.from({length:count},(_,i)=>({networkId:'local',id:`${j}:${i}`,alias:`N${i}`,team:j===16?null:{id:String(j),name:`group${j}`}})));
test('600 点复位态跨团净距 ≥24px，团内实心点分离，未分组全量可见',()=>{
  const {stars}=starMap('local',sample);
  for(const [w,h] of [[1204,660],[1684,840]]){
    const project=camera(home,w,h),points=stars.map(s=>({...project(s),team:s.team,far:s.far}));
    let within=Infinity,between=Infinity;
    for(const [i,p] of points.entries())for(const q of points.slice(i+1)){
      const gap=Math.hypot(p.x-q.x,p.y-q.y)-(p.far?1.7:3.5)*p.k-(q.far?1.7:3.5)*q.k;
      if(p.team===q.team)within=Math.min(within,gap);else between=Math.min(between,gap);
    }
    console.log({w,within,between});
    expect(between).toBeGreaterThanOrEqual(24);
    expect(within).toBeGreaterThan(0);
    expect(points.filter(p=>p.far && p.x>8 && p.x<w-8 && p.y>8 && p.y<h-8)).toHaveLength(285);
  }
});

test('三维独立落点，状态更新和输入顺序不影响席位，未分组位于远景',()=>{
  const {stars,teams}=starMap('local',[...nodes,nodes[0],{...nodes[0],id:'hidden',networkId:'foreign'}]);
  expect(teams.map(t=>t.count)).toEqual([215,36,1,46,209]);
  expect(stars.filter(s=>camera(home,1200,650)(s).z < -160)).toHaveLength(209);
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
  const pose={...home,yaw:0,pitch:0};
  const p={x:0,y:0,z:100},q={...p,z:-100},project=camera(pose,1200,650);
  expect(project(p).k).toBeGreaterThan(project(q).k);
  expect(camera({...pose,yaw:Math.PI*2},1200,650)(p).x).toBeCloseTo(600);
  const pts=[q,p].map(v=>({...project(v),r:3}));
  expect(hit(pts,600,325).z).toBe(100);
  expect(hit(pts,604,325)).toBeUndefined();
  expect(arc(p,q,.5).z).toBeGreaterThan(0);
});
test('标签避开星核及扩展矩形，协作弧绕行或隐藏且不折返',()=>{
  const a={x:10,y:100,z:0},b={x:310,y:100,z:0},center={x:160,y:100};
  const rect=placeLabel(center,158,58,320,240,[],[center]);
  expect(rect.y-rect.halfH).toBeGreaterThanOrEqual(123);
  const second=placeLabel(center,158,58,320,240,[rect],[center]);
  expect(rect.y-second.y).toBeGreaterThanOrEqual(74);
  const obstacle={x:160,y:141,halfW:35,halfH:20};
  const path=routeFlow(a,b,p=>p,[obstacle]);
  expect(path).toHaveLength(33);
  expect(path.every((p,i)=>!i || p.x>path[i-1].x)).toBe(true);
  expect(path.every(p=>Math.abs(p.x-160)>43 || Math.abs(p.y-141)>28)).toBe(true);
  expect(routeFlow(a,b,p=>p,[{...obstacle,...a}])).toBeUndefined();
});
test('跨段交点先换弯，所有弯向均受阻时仅收起后来的弧',()=>{
  const a={x:0,y:0,z:0},b={x:100,y:0,z:0},project=({x,y})=>({x,y});
  const from={x:49,y:4,z:0},to={x:49,y:40,z:0};
  const wall={from,to,path:[from,to]};
  expect(routeFlow(a,b,project,[])[16].y).toBeGreaterThan(0);
  const detour=routeFlow(a,b,project,[],[wall]);
  expect(detour[16].y).toBeLessThan(0);
  expect(detour[0]).toEqual(project(a));
  expect(detour.at(-1)).toEqual(project(b));
  const lower={x:49,y:-40,z:0};
  expect(routeFlow(a,b,project,[],[wall,{from:lower,to:from,path:[lower,from]}])).toBeUndefined();
  expect(wall.path).toEqual([from,to]);
});

test('共享节点可分叉，异节点同投影不能豁免，共端重叠必须绕开',()=>{
  const a={x:0,y:0,z:0},b={x:100,y:0,z:0},c={x:0,y:100,z:0},project=p=>p;
  const first=routeFlow(a,b,project,[]),accepted=[{from:a,to:b,path:first}];
  expect(routeFlow(a,c,project,[],accepted)).toHaveLength(33);
  expect(routeFlow(c,a,project,[],accepted)).toHaveLength(33);
  expect(routeFlow({...a},c,project,[],accepted)).toBeUndefined();
  expect(routeFlow(a,b,project,[],accepted)[16].y).not.toBe(first[16].y);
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
