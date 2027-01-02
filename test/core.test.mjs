import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pageList,safeName,uniqueName,outName,tools,candidates,imageSize,escapeXML,ext,defaults} from '../src/core.mjs'
test('page count and explicit ranges are bounded before allocating',()=>{
  assert.throws(()=>pageList('',1000000000),/最多/)
  assert.throws(()=>pageList('1-900000000',1000000000),/最多/)
  assert.throws(()=>pageList('1-3,7-8',100,4),/最多/)
  assert.deepEqual(pageList('2,1,2',25000,2),[2,1])
})

test('页码可乱序、去重，兼容中文标点',()=>{
  assert.deepEqual(pageList('３，1-2、２至４； 6',6),[3,1,2,4,6])
  assert.deepEqual(pageList('1 - 3, 4，5',5),[1,2,3,4,5])
  assert.deepEqual(pageList('',2),[1,2])
})
test('页码越界、逆序、空页和过长表达式',()=>{
  for (const r of ['0','3-1','-1','1,','1-3','1'.repeat(512),'0x2']) assert.throws(()=>pageList(r,2))
  assert.throws(()=>pageList('',0))
})
test('跨平台文件名清理与同名去重',()=>{
  for (const n of ['foo?;.docx','...\\\\a','.. / 123','CON','..','abc\u0000','\u202etxt.exe','A:<>/?.你','😃'.repeat(70)]){
    const clean=safeName(n)
    assert.ok(clean)
    assert.doesNotMatch(clean,/^\.|[<>:"/\\|?*\u0000\u202e]|^CON$/i)
    assert.ok(Buffer.byteLength(clean)<215)
  }
  const names=new Set()
  assert.equal(uniqueName('A.pdf',names),'A.pdf')
  assert.equal(uniqueName('a.PDF',names),'a (2).pdf')
  assert.equal(uniqueName('a.pdf',names),'a (3).pdf')
  for(const c of ['你','😃','a']){
    const name=outName(c.repeat(120)+'.PDF','-第030页','png')
    assert.ok(Buffer.byteLength(name)<220)
    assert.ok(name.endsWith('-第030页.png'))
  }
})
test('自动筛选工具覆盖十七项入口与混合文档',()=>{
  const ids=(...names)=>candidates(names.map(name=>({name}))).map(t=>t.id)
  assert.equal(tools.filter(t=>!t.hidden).length,17)
  assert.ok(ids('a.pdf','b.pdf').includes('pdfcompress'))
  assert.ok(ids('a.pdf','b.pdf').includes('pdftext'))
  assert.ok(!ids('a.pdf','b.pdf').includes('organize'))
  assert.ok(ids('a.pdf').includes('organize'))
  for(const id of ['chapters','pdfexcel']){
    assert.ok(ids('a.pdf').includes(id))
    assert.ok(!ids('a.pdf','b.pdf').includes(id))
  }
  assert.equal(defaults('chapters').zipPages,true)
  assert.equal(defaults('pdfexcel').numbers,true)
  assert.equal(defaults('imgpdf').searchable,false)
  assert.equal(defaults('pdftext').textMode,'auto')
  assert.equal(defaults('pdfcompress').pdfCompression,'balanced')
  assert.deepEqual(ids('x.PptX','X.PPT'),['ppt'])
  assert.deepEqual(ids('a.xlsx','A.DOC','A.PPt'),['office'])
  assert.deepEqual(ids('photo.heic','image.JPG'),['imgpdf','imgfmt','compress','ocr'])
  assert.deepEqual(ids('a.pdf','b.jpg'),[])
  assert.equal(ext('FILE.XLSX'),'xlsx')
  assert.equal(defaults('imgpdf').merge,true)
  assert.equal(defaults('ppt').includeHidden,false)
})
test('图片尺寸与 XML 特殊字符',()=>{
  assert.deepEqual(imageSize(3200,2000,1600),[1600,1000])
  assert.deepEqual(imageSize(500,300,999),[500,300])
  assert.throws(()=>imageSize(-20,2))
  assert.equal(escapeXML('<tag>"&\u0001'), '&lt;tag&gt;&quot;&amp;')
})
