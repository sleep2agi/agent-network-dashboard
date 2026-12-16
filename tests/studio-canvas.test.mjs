import { test, expect } from 'bun:test';
import { arrange, links, progress, muted, nameLines, organisationRoots, router } from '../app/studio/model';

test('组织枢纽按实际分组分流，已有协作线的层不重复出线',()=>{
  const {boxes,height}=arrange(Array.from({length:8},(_,group)=>({group,label:`组${group}`})));
  const roots=organisationRoots(boxes,new Set());
  expect(roots.map(r=>r.label)).toEqual(['组0','组4']);
  const route=router(),hub={col:-1,right:162,y:height/2-80};
  expect(roots.every(r=>route(hub,r))).toBe(true);
  expect(organisationRoots(boxes,new Set([roots[0].band]))).toEqual([roots[1]]);
  expect(organisationRoots([],new Set())).toEqual([]);
});

test('13 字同头尾员工名完整显示，徽章取区别所在的组别',()=>{
  const names=['生产线零部件一组质量检验员','生产线零部件二组质量检验员','下一排'];
  const {positions}=arrange(names.map((alias,id)=>({alias,id,group:'QA'})));
  for(const p of positions) expect(nameLines(p.alias).join('')).toBe(p.alias);
  expect(positions.slice(0,2).map(p=>p.badge)).toEqual(['一组','二组']);
  expect(positions[2].y-positions[0].y).toBeGreaterThan(144);
});

test('同前后缀员工名常显且为第二行预留空间',()=>{
  const names=['生产线质量检验员','生产线装配检验员','生产线零部件质量检员','生产线成品检员'];
  for(const alias of names) expect(nameLines(alias).join('')).toBe(alias);
  const {positions}=arrange(names.map(alias=>({alias,group:'QA'})));
  expect(positions[2].y-positions[0].y).toBeGreaterThan(125);
});

test('同列间距内拒绝交叉主线，下一列独立排线',()=>{
  const route=router();
  const port=(col,y)=>({col,y,band:0,left:col*390,right:col*390+232});
  expect(route(port(0,80),port(1,230))).toBeTruthy();
  expect(route(port(0,230),port(1,80))).toBeNull();
  expect(route(port(1,230),port(2,80))).toBeTruthy();
});

test('仅相邻层顺流，单段曲线避开头像、名称、徽章及标题', () => {
  const staff = [6,3,2,2,2,2,2,1].flatMap((n,group)=>Array.from({length:n},()=>({group})));
  const {positions,boxes,height,width}=arrange(staff);
  const route=router();
  const nodes=[{x:86,y:height/2-80,right:162,col:-1},...positions];
  for(const [a,b] of [[0,20],[1,19],[7,1],[2,3],[12,14]]) expect(route(nodes[a],nodes[b])).toBeNull();
  for (const [a,b] of [[0,1],[0,14],[3,7],[9,10],[11,12],[14,16],[17,18],[19,20]]) {
    const d=route(nodes[a],nodes[b]);
    expect(d).toMatch(/^M[^A-Z]+ C[^A-Z]+$/);
    const [start,...parts]=d.slice(1).split(' C').map(part=>part.split(/[ ,]/).map(Number));
    let [x,y]=start;
    for (const [cx,cy,dx,dy,u,v] of parts) {
      expect(x).toBeLessThan(u);
      expect([cx,cy,dx,dy]).toEqual([(x+u)/2,y,(x+u)/2,v]);
      for(let i=0;i<=100;i++) {
        const t=i/100,s=1-t;
        const px=s**3*x+3*s*s*t*cx+3*s*t*t*dx+t**3*u;
        const py=s**3*y+3*s*s*t*cy+3*s*t*t*dy+t**3*v;
        const hit=nodes.some(p=>Math.hypot(px-p.x,py-p.y)<34 || (Math.abs(px-p.x)<51 && py>p.y+38 && py<p.y+74)) ||
          boxes.some(r=>px>r.x && px<r.x+232 && py>r.y && py<r.y+35);
        if(hit || px<0 || py<0 || px>width || py>height) throw Error(`${a}→${b} at ${px},${py}`);
      }
      x=u;y=v;
    }
  }
});

test('大组总览保留反选员工，展开后显示全员', () => {
  const staff = Array.from({length:35},(_,id)=>({id:String(id),group:id<21?0:1+Math.floor((id-21)/2)}));
  const overview = arrange(staff,true,'20');
  expect(overview.positions.map(p=>p.id)).toContain('20');
  expect(overview.positions.length).toBe(18);
  expect(overview.height*.58).toBeLessThan(430);
  expect(arrange(staff).positions.length).toBe(35);
});
test('头像与详情共用故障、离线和换人判据',()=>{
  expect(['offline','fault','error','换人','working'].map(state=>muted({state}))).toEqual([true,true,true,true,false]);
});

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
  const send = {id:1,type:'task.dispatch',from_node:hub.id,to_node:p.alias};
  const paths = links([send,send,{...send,id:2,type:'task.deliver'},
    {...send,id:3,to_node:'未知'}, {id:4,type:'git.merge',from_node:p.alias},
    {...send,id:5,type:'task.rollback'}, {...send,id:6,type:'task.progress',from_node:'未知'}], [], [p], hub);
  expect(paths.map(l=>[l.a,l.b,l.action,l.weight])).toEqual([['h','p','回执',2],['p','h','合并',1]]);
});

const team = [{id:'n1',alias:'合成甲'},{id:'n4',alias:'合成乙'}], hub = {id:'h',alias:'指挥'};
const dispatch = {type:'task.dispatch',task_id:'t',id:1};
function edges(...events) {
  return links(events,[{task_id:'t',from_name:'指挥',to_name:'合成乙'}],team,hub).map(p=>[p.a,p.b,p.action,p.weight]);
}
test('员工真实端点优先于任务，按方向去重加权',()=>{
  const e={...dispatch,from_node:'n1',to_node:'n4'};
  expect(edges(e,e,{...dispatch,id:2,from:'合成甲',to:'合成乙'})).toEqual([['n1','n4','派工',2]]);
});
test('指挥派工仅补缺失字段',()=>{
  expect(edges({...dispatch,to_node:'n1'})).toEqual([['h','n1','派工',1]]);
  expect(edges({...dispatch,from_node:'n1'})).toEqual([['n1','n4','派工',1]]);
});
test('反向回执保留独立方向',()=>{
  expect(edges({...dispatch,type:'task.deliver',from_node:'n4',to_node:'n1'})).toEqual([['n4','n1','回执',1]]);
});
test('无来源、未知来源和未知目标都不造边',()=>{
  expect(edges({...dispatch,task_id:null,to_node:'n4',actor:'h'}, {...dispatch,id:2,from_node:'未知'},
    {...dispatch,id:3,to_node:'未知'}, {...dispatch,id:4,task_id:null,from_node:'n1'})).toEqual([]);
});
