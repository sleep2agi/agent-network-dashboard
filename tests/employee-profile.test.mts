import test from 'node:test';
import assert from 'node:assert/strict';
import { projectEmployee } from '../app/lib/employee-profile.ts';

const base = {ok:true, node_id:'n1', alias:'合成员工', department_path:'演示-开发', has_managed_profile:true};
const card = (fields:Record<string,unknown>) => projectEmployee({...base,...fields},'n1','demo');

test('Hub #4185 preserves live session status but normalizes stale sessions to offline', () => {
  for (const status of ['idle','working','blocked','error','online']) assert.equal(card({status})?.online,true,status);
  assert.equal(card({status:'offline'})?.online,false);
  assert.equal(card({status:null})?.online,undefined);
});

test('only project the requested id or exact alias within the selected network', () => {
  assert.equal(projectEmployee(base,base.alias,'demo')?.node_id,'n1');
  assert.equal(projectEmployee(base,'合成','demo'),null);
  assert.equal(card({network_id:'other'}),null);
  assert.equal(card({ok:false}),null);
});
test('a legacy node cannot inherit stale managed fields or scores', () => {
  const result = card({has_managed_profile:false,governance:{employee_id:'stale'},performance:{tier:'A',score:99}});
  assert.equal(result?.department_path,'演示-开发');
  assert.equal(result?.employee_id,undefined);
  assert.equal(result?.performance,undefined);
  assert.equal(result?.raw_rules_available,false);
});
test('supervisor links require a visible id, raw file requires explicit boolean', () => {
  const governance={supervisor_alias:'负责人',supervisor_emp_id:'DE-001'};
  assert.equal(card({governance})?.supervisor,undefined);
  assert.equal(card({raw_rules_available:'true'})?.raw_rules_available,false);
  assert.equal(card({governance:{...governance,supervisor_node_id:'n1'}})?.supervisor,undefined);
  assert.deepEqual(card({governance:{...governance,supervisor_node_id:'n2'}})?.supervisor,{alias:'负责人',node_id:'n2'});
});
for (const category of ['DE','ME','TR','SYS']) test(`${category} category, KR and asset projection`,()=>{
  const result=card({governance:{category,asset_id:'demo',grade_line:'L3',okrs:[{id:'KR7',text:'目标'},null],redline:'红线'}});
  assert.equal(result?.category,category);
  assert.equal(result?.asset_id,category==='ME'?'demo':undefined);
  assert.deepEqual(result?.okr,['KR7 · 目标']);
  assert.equal(result?.autonomy,'L3');
  assert.deepEqual(result?.red_lines,['红线']);
});
test('zero is a valid score and malformed dimensions are ignored',()=>{
  const valid={name:'交付',weight:30,score:0};
  const result=card({performance:{tier:'D',score:0,dimensions:[null,valid,{...valid,score:120}]}});
  assert.equal(result?.performance?.score,0);
  assert.deepEqual(result?.performance?.dimensions,[valid]);
});
