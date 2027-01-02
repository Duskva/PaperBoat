import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PDFDict,PDFDocument,PDFName,PDFRawStream,degrees} from 'pdf-lib'
import {PermissionFlag} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {chapterIndex,chapterPlan,splitChapters} from '../src/pdf-chapters.mjs'
import {chapterWriter} from '../src/pdf-organize.mjs'

const entry=(title,dest,items=[])=>({title,dest,items})
const mock=(outline,extra={})=>({
  numPages:6,getPermissions:async()=>null,getOutline:async()=>outline,...extra
})
const ref={num:5,gen:0}

test('命名目的地、直接页码和页引用，按同层起页排序、去重，保留前言',async()=>{
  const outline=[
    entry('后篇','end',[entry('后篇正文',[5])]),
    entry('第 1 章',[1],[entry('引言',[1]),entry('正文',[3])]),
    entry('外链',null),entry('同页','end'),entry('又一个同页',[ref]),entry('坏引用',[{num:20,gen:0}]),
    entry('空目标','missing'),entry('越界',[6]),entry('负数',[-1])
  ]
  let names=0,refs=0
  const pdf=mock(outline,{
    getDestination:async name=>{names++;return name==='end'?[ref]:null},
    getPageIndex:async r=>{refs++;if(r===ref)return 4;throw Error('invalid ref')}
  })
  const index=await chapterIndex(pdf)
  assert.deepEqual(index.levels,[1,2])
  assert.equal(names,2)
  assert.equal(refs,2)
  const top=chapterPlan(index,1)
  assert.deepEqual(top.parts,[
    {title:'前言',start:1,end:1},{title:'第 1 章',start:2,end:4},{title:'后篇',start:5,end:6}
  ])
  assert.match(top.notice,/5 个没有有效页码/)
  assert.match(top.notice,/2 个重复/)
  assert.deepEqual(chapterPlan(index,'2').parts.map(x=>[x.start,x.end]),[[1,1],[2,3],[4,5],[6,6]])
  for(const wrong of [0,3,'-',1.5,null])assert.throws(()=>chapterPlan(index,wrong),/层级/)
})

test('空的父节点不影响子书签，以无标题页码兜底，过滤控制字符',async()=>{
  const outline=[entry('',null,[entry(' \n',[0]),entry('文\u202E档\u0000标题',[1]),entry('甲'.repeat(1000),[4])])]
  const index=await chapterIndex(mock(outline))
  assert.deepEqual(index.levels,[2])
  const {parts}=chapterPlan(index,2)
  assert.equal(parts[0].title,'第 1 页')
  assert.equal(parts[1].title,'文 档 标题')
  assert.equal(parts[2].title.length,100)
  assert.equal(parts[2].end,6)
})

test('全枚举小文档任意顺序的起页，不遗漏、不重叠、不生成空章',async()=>{
  for(let mask=1;mask<64;mask++){
    const indices=[5,3,2,4,0,1].filter(i=>mask&(1<<i))
    const index=await chapterIndex(mock(indices.map(i=>entry('标题',[i]))))
    const {parts}=chapterPlan(index,1)
    assert.equal(parts.length,indices.length+Number(!indices.includes(0)))
    assert.ok(parts.every(({start,end})=>start<=end))
    assert.deepEqual(parts.flatMap(({start,end})=>Array.from({length:end-start+1},(_,i)=>start+i)),[1,2,3,4,5,6])
  }
})

test('缺少书签、越界、无权限、嵌套太深、请求取消均停止',async()=>{
  for(const outline of [null,[],[entry('失效',[99])]])await assert.rejects(chapterIndex(mock(outline)),/没有可用的书签/)
  for(const permissions of [[],[PermissionFlag.ASSEMBLE],[PermissionFlag.COPY]]){
    await assert.rejects(chapterIndex(mock([],{getPermissions:()=>permissions})),/限制复制/)
  }
  await assert.rejects(chapterIndex(mock([],{numPages:3001})),/3000/)
  await assert.rejects(chapterIndex(mock(Array(10001).fill(entry('标题',[0])))),/过多/)
  let tree=entry('叶子',[0])
  for(let k=0;k<64;k++)tree=entry('嵌套',[0],[tree])
  await assert.rejects(chapterIndex(mock([tree])),/过深/)
  const cancel=new AbortController()
  await assert.rejects(chapterIndex(mock([entry('取消','target')],{
    getDestination(){cancel.abort();throw Error('cancelled')}
  }),cancel.signal),{name:'AbortError'})
  await assert.rejects(splitChapters(null,{},cancel.signal),{name:'AbortError'})
})

async function sample(){
  const src=await PDFDocument.create()
  const [a,b,c]=[1,2,3].map(i=>{
    const page=src.addPage([270,i*100+200])
    page.setRotation(degrees(i*90))
    page.drawText('CHAPTER '+i,{x:7,y:9})
    return page
  })
  const link=dest=>({Type:'Annot',Subtype:'Link',Rect:[0,0,10,10],Dest:[dest.ref,'Fit']})
  a.node.set(PDFName.of('Annots'),src.context.obj([link(c),link(b)]))
  c.node.set(PDFName.of('Annots'),src.context.obj([link(a)]))
  return src
}

test('逐章写入共享源，保留原页旋转及章内跳转，阻止跨章链接复制隐含页',async()=>{
  const file=await sample()
  const writer=await chapterWriter(await file.save(),3)
  const section1=await writer(1,2),section2=await writer(3,3)
  const first=await PDFDocument.load(section1.bytes),last=await PDFDocument.load(section2.bytes)
  const n=PDFName.of
  assert.equal(section1.skipped,1)
  assert.equal(section2.skipped,1)
  assert.deepEqual(first.getPages().map(p=>p.getRotation().angle),[90,180])
  assert.equal(last.getPage(0).getRotation().angle,270)
  assert.equal(first.getPage(0).node.Annots().size(),1)
  assert.equal(first.getPage(0).node.Annots().lookup(0).lookup(n('Dest')).get(0),first.getPage(1).ref)
  assert.equal(last.getPage(0).node.Annots(),undefined)
  for(const [doc,count] of [[first,2],[last,1]]){
    const objects=doc.context.enumerateIndirectObjects().map(([,v])=>v)
    assert.equal(objects.filter(v=>v instanceof PDFDict&&v.lookup(n('Type'))===n('Page')).length,count)
    assert.equal(objects.filter(v=>v instanceof PDFRawStream).length,count)
  }
})

test('两种解析器页数不一致、提取页不连续、签名、表单和取消',async()=>{
  const bytes=await (await sample()).save()
  await assert.rejects(chapterWriter(bytes,2),/不一致/)
  const ctrl=new AbortController(),writer=await chapterWriter(bytes,3,ctrl.signal)
  for(const [start,end] of [[1,0],[1,4],[2,2],[1,2.5]])await assert.rejects(writer(start,end),/页码/)
  await writer(1,1)
  await assert.rejects(writer(1,2),/页码/)
  ctrl.abort()
  await assert.rejects(writer(2,3),{name:'AbortError'})
  for(const signed of [true,false]){
    const doc=await sample()
    if(signed)doc.context.register(doc.context.obj({Type:'Sig'}))
    else doc.getForm().createTextField('name')
    await assert.rejects(chapterWriter(await doc.save(),3),/签名或交互表单/)
  }
})
