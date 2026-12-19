import { test, expect } from 'bun:test';
import { starMap, matchesStar, visibleFlows, camera,home,hit,arc,discPosition,horizon,satellitePosition } from '../app/studio/star-map';
import {roster} from '../app/studio/star-data';
import {seats} from '../app/studio/star-lens';

test('特写席位按椭圆分排，姓名有独立行宽，密集部门不丢节点',()=>{
  for(const size of [1,21,36,55,285]){
    const layout=seats(size,1000,490);
    expect(layout.length).toBe(size);
    for(const [i,p] of layout.entries()){
      expect(Math.hypot(p.x/500,p.y/245)).toBeLessThan(1);
      if(size<=55)expect(Math.min(p.dy,p.dx)).toBeGreaterThan(45);
      for(const q of layout.slice(i+1))expect(Math.abs(p.x-q.x)>=p.dx-.01 || Math.abs(p.y-q.y)>=p.dy-.01).toBe(true);
    }
  }
});
import {placeLabel,routeFlow} from '../app/studio/star-screen';

const nodes=Array.from({length:507},(_,i)=>({networkId:'local',id:String(i),alias:`Node${i}`,status:'offline',
  team:i<215?{id:'a',name:'甲'}:i<424?null:i<470?{id:'b',name:'其他',aggregate:true}:i<506?{id:'c',name:'丙'}:{id:'d',name:'丁'}}));

const sample=[52,42,21,18,14,12,12,9,9,8,6,4,24,22,36,26,285].flatMap((count,j)=>
  Array.from({length:count},(_,i)=>({networkId:'local',id:`${j}:${i}`,alias:`N${i}`,team:j===16?null:{id:String(j),name:`group${j}`}})));
test('首帧和旋转 25° 员工围绕所属部门，远景星尘不裁切，部门核互不相交',()=>{
  const {stars,teams}=starMap('local',sample);
  expect(stars.filter(s=>s.team==='ungrouped')).toHaveLength(285);
  for(const [w,h] of [[1204,660],[1684,840]])for(const yaw of [0,25*Math.PI/180]){
    const pose={...home,yaw},points=stars.map(s=>satellitePosition(s,pose,w,h));
    for(const team of teams.filter(t=>!t.dust)){
      const core=discPosition(team.slot,pose,w,h),members=stars.filter(s=>s.node.team?.id===team.key.slice(5));
      expect(members).toHaveLength(team.count);
      for(const m of members){
        const p=satellitePosition(m,pose,w,h),dx=p.x-core.x,dy=p.y-core.y;
        expect(Math.hypot(dx,dy)/p.k).toBeLessThanOrEqual(team.radius+1);
        expect(Math.hypot(dx/team.width,dy/team.height)/p.k).toBeGreaterThan(.53);
      }
    }
    expect(points.filter(p=>p.x>6 && p.x<w-6 && p.y>6 && p.y<h-6)).toHaveLength(600);
    const discs=teams.map(t=>{const p=discPosition(t.slot,pose,w,h),scale=p.k*t.slot.scale*Math.min(w/1200,h/650);
      return {...p,rx:t.width*scale/2,ry:t.height*scale/2}});
    for(const [i,p] of discs.entries())for(const q of discs.slice(i+1))
      expect(Math.hypot((p.x-q.x)/(p.rx+q.rx),(p.y-q.y)/(p.ry+q.ry))).toBeGreaterThan(1);
  }
});

test('三维独立落点，状态更新和输入顺序不影响席位，未分组融入外围',()=>{
  const {stars,teams}=starMap('local',[...nodes,nodes[0],{...nodes[0],id:'hidden',networkId:'foreign'}]);
  expect(teams.map(t=>t.count)).toEqual([215,36,1,46,209]);
  expect(new Set(stars.filter(s=>s.team==='ungrouped').map(s=>s.band)).size).toBe(5);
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
  expect(hit(pts,600,650*horizon).z).toBe(100);
  expect(hit(pts,604,650*horizon)).toBeUndefined();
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
test('前景跨团队光弧切换弯向，整段留在画布内',()=>{
  const path=routeFlow({x:20,y:92,z:0},{x:180,y:92,z:0},p=>p,[],[],{width:200,height:100});
  expect(path.every(p=>p.y<=96 && p.y>=4)).toBe(true);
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
