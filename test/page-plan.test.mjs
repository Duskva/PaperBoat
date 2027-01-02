import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PagePlan} from '../src/page-plan.mjs'

const order=plan=>plan.pages.map(p=>p.page)
const turns=plan=>plan.pages.map(p=>p.turn)
const selected=plan=>[...plan.chosen].sort((a,b)=>a-b)
const state=plan=>({order:order(plan),turns:turns(plan),selected:selected(plan)})
function choose(plan,...indices){
  indices.forEach((i,j)=>plan.select(i,j>0))
}

test('不连续多选按纸面顺序复制，旋转副本不改变原页，删除后选中相邻页',()=>{
  const plan=new PagePlan(5)
  choose(plan,3,1)
  plan.edit('left')
  plan.edit('duplicate')
  assert.deepEqual(order(plan),[1,2,3,4,2,4,5])
  assert.deepEqual(selected(plan),[4,5])
  assert.equal(new Set(plan.pages).size,7)
  plan.edit('right')
  assert.deepEqual(turns(plan),[0,270,0,270,0,0,0])
  choose(plan,3,1)
  plan.edit('remove')
  assert.deepEqual(order(plan),[1,3,2,4,5])
  assert.deepEqual(selected(plan),[1])
  choose(plan,4,3)
  plan.edit('remove')
  assert.deepEqual(order(plan),[1,3,2])
  assert.deepEqual(selected(plan),[2])
})

test('前后移动按连续选区移动一步，边界选区停留，且不改变各组相对顺序',()=>{
  // Reversing click order must not change which pages move. Check every
  // selection in a seven-page document, including no selection and all pages.
  const count=7
  for(let mask=0;mask<1<<count;mask++)for(const action of ['before','after']){
    const plan=new PagePlan(count)
    const chosen=i=>!!(mask&(1<<i))
    const indices=[...plan.pages.keys()].filter(chosen)
    if(indices.length)choose(plan,...indices.slice().reverse())
    else plan.select(0,true)
    const expected=indices.map(i=>{
      if(action==='before')return indices.indexOf(i)===i?i:i-1
      return indices.length-indices.indexOf(i)===count-i?i:i+1
    })
    const moved=expected.some((v,i)=>v!==indices[i])
    assert.equal(plan.can(action),moved)
    plan.edit(action)
    assert.equal(plan.can('undo'),moved)
    assert.deepEqual(selected(plan),expected)
    assert.deepEqual(expected.map(i=>plan.pages[i].page),indices.map(i=>i+1))
    assert.deepEqual(order(plan).filter((_,i)=>!plan.chosen.has(i)),
      Array.from({length:count},(_,i)=>i+1).filter(n=>!chosen(n-1)))
  }
})

test('倒序、拖动、还原均可撤销与重做，恢复当时页序、选区和旋转',()=>{
  const plan=new PagePlan(6)
  choose(plan,4,0,2)
  const steps=[state(plan)]
  plan.edit('right')
  steps.push(state(plan))
  plan.edit('reverse')
  assert.deepEqual(order(plan),[6,5,4,3,2,1])
  assert.deepEqual(selected(plan),[1,3,5])
  steps.push(state(plan))
  plan.edit('move',5,1)
  assert.deepEqual(order(plan),[6,1,5,4,3,2])
  assert.deepEqual(selected(plan),[1])
  steps.push(state(plan))
  plan.edit('move',0,5)
  assert.deepEqual(order(plan),[1,5,4,3,2,6])
  assert.deepEqual(selected(plan),[5])
  steps.push(state(plan))
  assert.equal(plan.changed,true)
  plan.edit('reset')
  assert.equal(plan.changed,false)
  assert.deepEqual(state(plan),state(new PagePlan(6)))
  steps.push(state(plan))
  for(let i=steps.length-2;i>=0;i--){
    plan.edit('undo')
    assert.deepEqual(state(plan),steps[i])
  }
  assert.equal(plan.can('undo'),false)
  for(const snapshot of steps.slice(1)){
    plan.edit('redo')
    assert.deepEqual(state(plan),snapshot)
  }
  assert.equal(plan.can('redo'),false)
})

test('新选择不产生撤销记录，只有有效编辑才能清空重做分支',()=>{
  const plan=new PagePlan(3)
  plan.select(2)
  plan.edit('after')
  plan.edit('move',1,1)
  plan.edit('move',1,3)
  plan.edit('move',-1,0)
  assert.equal(plan.can('undo'),false)
  plan.edit('remove')
  plan.edit('undo')
  assert.deepEqual(selected(plan),[2])
  plan.select(0)
  plan.edit('before')
  assert.equal(plan.can('redo'),true)
  plan.edit('right')
  assert.equal(plan.can('redo'),false)
  plan.edit('redo')
  assert.deepEqual(turns(plan),[90,0,0])
  plan.edit('undo')
  assert.deepEqual(selected(plan),[0])
})

test('不能删空或超出 500 页，空选区禁用局部编辑，整圈旋转恢复原稿',()=>{
  for(const n of [0,-1,501,1.5,NaN,'2'])assert.throws(()=>new PagePlan(n))
  const plan=new PagePlan(499)
  plan.edit('duplicate')
  assert.equal(plan.pages.length,500)
  assert.equal(plan.can('duplicate'),false)
  plan.edit('duplicate')
  assert.equal(plan.pages.length,500)
  plan.edit('undo')
  assert.equal(plan.pages.length,499)
  choose(plan,0,1)
  assert.equal(plan.can('duplicate'),false)
  const one=new PagePlan(1)
  for(const key of ['before','after','reverse','remove','reset']){
    assert.equal(one.can(key),false)
    one.edit(key)
  }
  assert.equal(one.can('undo'),false)
  for(let i=0;i<4;i++)one.edit('left')
  assert.equal(one.changed,false)
  one.select(0,true)
  assert.deepEqual(selected(one),[])
  for(const key of ['before','after','left','right','remove','duplicate'])assert.equal(one.can(key),false)
  const all=new PagePlan(3)
  choose(all,0,1,2)
  all.edit('remove')
  assert.equal(all.can('remove'),false)
  assert.equal(all.changed,false)
})

test('仅保留最近 50 步，越界撤销和重做不改变文档',()=>{
  const plan=new PagePlan(2)
  for(let i=0;i<53;i++)plan.edit('right')
  for(let i=0;i<51;i++)plan.edit('undo')
  assert.deepEqual(turns(plan),[270,0])
  assert.equal(plan.can('undo'),false)
  for(let i=0;i<51;i++)plan.edit('redo')
  assert.deepEqual(turns(plan),[90,0])
  assert.equal(plan.can('redo'),false)
})
