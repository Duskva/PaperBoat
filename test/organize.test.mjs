import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {degrees,PDFDocument,PDFName,PDFRawStream,PDFDict,StandardFonts} from 'pdf-lib'
import {unzipSync} from 'fflate'
import {extractPDF,organizePDF} from '../src/pdf.mjs'
import {selectRenderedPages} from '../src/pdf-organize.mjs'
import {batch} from '../src/convert.mjs'
import {repack} from '../src/pdf-compress-core.mjs'

const n=PDFName.of
const get=(obj,key)=>obj.lookup(n(key))
const entry=(page,turn=0)=>({page,turn})
const fileOf=async doc=>new File([await doc.save({updateFieldAppearances:false})],'原件.pdf')
const run=(file,pagePlan,signal,progress=()=>{})=>organizePDF(file,{pagePlan},signal,progress)
const firstStream=page=>page.node.Contents().lookup(0)

async function sample(){
  const doc=await PDFDocument.create()
  const font=await doc.embedFont(StandardFonts.Helvetica)
  const [a,b,c]=[1,2,3].map(i=>{
    const p=doc.addPage([400,i*100+200])
    p.drawText('PAGE '+i,{font,x:12,y:46})
    p.drawLine({start:{x:18,y:35},end:{x:50,y:20}})
    return p
  })
  c.setCropBox(8,9,300,400)
  c.setRotation(degrees(270))
  const link={Type:'Annot',Subtype:'Link',Rect:[10,10,30,30]}
  const annotate=(p,...items)=>p.node.set(n('Annots'),doc.context.obj(items.map(a=>doc.context.register(doc.context.obj({...a,P:p.ref})))))
  annotate(a,{...link,Dest:[c.ref,'Fit']},{...link,Dest:[b.ref,'Fit']},
    {...link,A:{S:'URI',URI:'external'}},{Type:'Annot',Subtype:'Highlight',Rect:[3,4,5,6]})
  annotate(c,{...link,A:{S:'GoTo',D:[a.ref,'XYZ',null,120,null]}})
  return fileOf(doc)
}

// Page counts alone cannot detect a linked but unselected page copied outside
// the visible page tree. This fixture has one distinct drawing stream per page.
async function checkSelection(bytes,original,selected){
  const out=await PDFDocument.load(bytes),pages=out.getPages()
  const objects=out.context.enumerateIndirectObjects().map(([,v])=>v)
  const pageObjects=objects.filter(v=>v instanceof PDFDict&&get(v,'Type')===n('Page'))
  const streams=objects.filter(v=>v instanceof PDFRawStream)
  assert.equal(pages.length,selected.length)
  assert.equal(pageObjects.length,selected.length)
  assert.equal(streams.length,selected.length)
  for(const [i,num] of selected.entries()){
    const source=original.getPage(num-1)
    assert.deepEqual(firstStream(pages[i]).contents,firstStream(source).contents)
    assert.equal(pages[i].getRotation().angle,source.getRotation().angle)
  }
  return pages
}

test('指定页提取不带出未选页的内容流，重排后仅保留选中页间的跳转',async()=>{
  const file=await sample(),original=await PDFDocument.load(await file.arrayBuffer())
  const [one]=await extractPDF(file,{range:'1'},undefined,()=>{})
  const [page]=await checkSelection(await one.blob.arrayBuffer(),original,[1])
  assert.equal(page.node.Annots(),undefined)
  const [pair]=await extractPDF(file,{range:'3,1'},undefined,()=>{})
  const pages=await checkSelection(await pair.blob.arrayBuffer(),original,[3,1])
  for(const [i,p] of pages.entries()){
    assert.equal(p.node.Annots().size(),1)
    assert.equal(get(p.node.Annots().lookup(0),'Dest').get(0),pages[1-i].ref)
  }
})

test('Office 两个引擎的 PDF 选页共用跨页过滤，导出全部页沿用原始字节',async()=>{
  const bytes=new Uint8Array(await (await sample()).arrayBuffer())
  const original=await PDFDocument.load(bytes)
  for(const range of ['','1-3']){
    const all=await selectRenderedPages(bytes,range)
    assert.equal(all.bytes,bytes)
    assert.deepEqual(all.pages,[1,2,3])
  }
  for(const range of ['1','3,1','3,2,1']){
    const result=await selectRenderedPages(bytes,range)
    assert.deepEqual(result.pages,range.split(',').map(Number))
    await checkSelection(result.bytes,original,result.pages)
  }
})

test('逐页拆分和直接打包 ZIP 仅写出各自页面，按所选页序命名',async()=>{
  const file=await sample(),original=await PDFDocument.load(await file.arrayBuffer())
  const opt={single:true,range:'3,1'},names=['原件-第003页.pdf','原件-第001页.pdf']
  const parts=await extractPDF(file,opt,undefined,()=>{})
  assert.deepEqual(parts.map(r=>r.name),names)
  const {results}=await batch([file],'extract',{...opt,zipPages:true},new AbortController().signal,()=>{})
  const zip=unzipSync(new Uint8Array(await results[0].blob.arrayBuffer()))
  assert.deepEqual(Object.keys(zip),names)
  for(const [i,num] of [3,1].entries()){
    for(const bytes of [await parts[i].blob.arrayBuffer(),zip[names[i]]]){
      const [page]=await checkSelection(bytes,original,[num])
      assert.equal(page.node.Annots(),undefined)
    }
  }
})

test('提取保留原页数限制，逐页流式保存只读取一次原稿并按序报告进度',async()=>{
  const doc=await PDFDocument.create()
  for(let i=0;i<1501;i++)doc.addPage([12,30])
  const file=await fileOf(doc)
  await assert.rejects(extractPDF(file,{single:true,range:'1-201'},undefined,()=>{}),/200 页/)
  await assert.rejects(extractPDF(file,{single:false},undefined,()=>{}),/1500 页/)
  await assert.rejects(extractPDF(file,{single:true},undefined,()=>{},()=>{}),/1500 页/)
  let reads=0
  const source={name:file.name,size:file.size,arrayBuffer(){reads++;return file.arrayBuffer()}}
  const updates=[],names=[]
  const out=await extractPDF(source,{single:true,range:'1501,1'},undefined,(_,v)=>updates.push(v),async r=>{
    assert.equal(updates.length,names.length+1)
    names.push(r.name)
  })
  assert.deepEqual(out,[])
  assert.equal(reads,1)
  assert.deepEqual(updates,[0,.5])
  assert.deepEqual(names,['原件-第1501页.pdf','原件-第001页.pdf'])
})

test('提取遇到异常跨页引用或未应用的密文标记时拒绝输出，取消后停止交付',async()=>{
  const src=await PDFDocument.create(),page=src.addPage(),other=src.addPage()
  const sent=[],sink=r=>sent.push(r.name),opt={single:true,range:'1'}
  page.node.Resources().set(n('Other'),other.ref)
  await assert.rejects(extractPDF(await fileOf(src),opt,undefined,()=>{},sink),/特殊引用/)
  page.node.Resources().delete(n('Other'))
  page.node.set(n('Annots'),src.context.obj([{Type:'Annot',Subtype:'Redact',Rect:[0,0,50,100]}]))
  await assert.rejects(extractPDF(await fileOf(src),opt,undefined,()=>{},sink),/密文/)
  assert.deepEqual(sent,[])
  const controller=new AbortController()
  await assert.rejects(extractPDF(await sample(),{single:true},controller.signal,()=>{},r=>{
    sink(r)
    controller.abort()
  }),{name:'AbortError'})
  assert.deepEqual(sent,['原件-第001页.pdf'])
})

test('按计划复制原始页面，旋转独立，文字、矢量、裁剪和共享字体不变',async()=>{
  const file=await sample(),original=await PDFDocument.load(await file.arrayBuffer())
  const updates=[]
  const result=await run(file,[entry(3,90),entry(1,270),entry(3,270)],undefined,(_,v)=>updates.push(v))
  assert.equal(result.name,'原件-整理.pdf')
  assert.equal(result.blob.type,'application/pdf')
  assert.equal(result.pages,3)
  assert.ok(updates.every((v,i)=>v>=0&&v<=1&&(!i||v>=updates[i-1])))
  const out=await PDFDocument.load(await result.blob.arrayBuffer()),pages=out.getPages()
  assert.deepEqual(pages.map(p=>p.getRotation().angle),[0,270,180])
  assert.deepEqual(pages.map(p=>p.getHeight()),[500,300,500])
  assert.deepEqual(pages[0].getCropBox(),original.getPage(2).getCropBox())
  assert.deepEqual(firstStream(pages[0]).contents,firstStream(original.getPage(2)).contents)
  assert.deepEqual(firstStream(pages[1]).contents,firstStream(original.getPage(0)).contents)
  assert.equal(firstStream(pages[0]),firstStream(pages[2]))
  const objects=out.context.enumerateIndirectObjects().map(([,v])=>v)
  const count=type=>objects.filter(v=>v instanceof PDFDict&&get(v,'Type')===n(type)).length
  assert.equal(count('Font'),1)
  assert.equal(count('Page'),3)
  assert.equal(objects.filter(v=>v instanceof PDFRawStream).length,2)
})

test('双向内部链接指向首个保留副本，移除指向已删页面的链接及其他批注',async()=>{
  const result=await run(await sample(),[entry(3),entry(1),entry(3)])
  const out=await PDFDocument.load(await result.blob.arrayBuffer()),pages=out.getPages()
  const destinations=pages.map(p=>{
    assert.equal(p.node.Annots().size(),1)
    const annotation=p.node.Annots().lookup(0)
    assert.equal(annotation.get(n('P')),p.ref)
    return get(annotation,'Dest')
  })
  assert.deepEqual(destinations.map(d=>d.get(0)),[pages[1].ref,pages[0].ref,pages[1].ref])
  assert.equal(destinations[0].toString(),'[ '+pages[1].ref+' /XYZ null 120 null ]')
  assert.match(result.notice,/3 项/)
})

test('继承上层纸张和负旋转，保留自定义单位，忽略常规页外附属引用',async()=>{
  const src=await PDFDocument.create()
  const page=src.addPage(),omitted=src.addPage()
  const parent=page.node.Parent()
  parent.set(n('Rotate'),src.context.obj(-90))
  parent.set(n('MediaBox'),src.context.obj([12,7,512,607]))
  page.node.delete(n('MediaBox'))
  page.node.set(n('UserUnit'),src.context.obj(2))
  page.node.set(n('AA'),src.context.obj({O:{S:'GoTo',D:[omitted.ref,'Fit']}}))
  const result=await run(await fileOf(src),[entry(1,90)])
  const out=await PDFDocument.load(await result.blob.arrayBuffer()),copy=out.getPage(0)
  assert.equal(copy.getRotation().angle,0)
  assert.deepEqual(copy.getMediaBox(),{x:12,y:7,width:500,height:600})
  assert.equal(get(copy.node,'UserUnit').asNumber(),2)
  assert.equal(copy.node.has(n('AA')),false)
})

test('拒绝隐含跨页资源引用及未应用的密文标记，防止泄露已删页或被遮盖的内容',async()=>{
  const src=await PDFDocument.create(),page=src.addPage(),omitted=src.addPage()
  page.node.Resources().set(n('Other'),omitted.ref)
  await assert.rejects(run(await fileOf(src),[entry(1)]),/特殊引用/)
  page.node.Resources().delete(n('Other'))
  page.node.set(n('Annots'),src.context.obj([{Type:'Annot',Subtype:'Redact',Rect:[0,0,50,100]}]))
  await assert.rejects(run(await fileOf(src),[entry(1)]),/密文/)
  assert.equal((await run(await fileOf(src),[entry(2)])).pages,1)
})

test('拒绝空计划、越界、非法角度和超出 500 页的输入或输出',async()=>{
  const file=await sample()
  for(const plan of [null,[],[null],[entry(0)],[entry(1.5)],[entry(4)],[entry(1,45)],[entry(1,'90')],Array(1)]){
    await assert.rejects(run(file,plan),/页/)
  }
  const maximum=Array(500).fill(entry(1))
  await assert.rejects(run(file,[...maximum,entry(1)]),/500/)
  const doc=await PDFDocument.create()
  for(let i=0;i<501;i++)doc.addPage([10,30])
  await assert.rejects(run(await fileOf(doc),[entry(1)]),/500/)
  assert.equal((await run(file,maximum)).pages,500)
})

test('保护加密文件、表单和签名文件，取消前后均不返回结果',async()=>{
  const protectedPDF=new File([readFileSync('test/fixtures/password.pdf')],'加密.pdf')
  await assert.rejects(run(protectedPDF,[entry(1)]),/加密|密码|encrypt/i)
  for(const item of [{Type:'Sig'},{Type:'DocTimeStamp'},{Subtype:'Widget'},{ByteRange:[0,2,4,6]}]){
    const doc=await PDFDocument.create()
    doc.addPage()
    doc.context.register(doc.context.obj(item))
    await assert.rejects(run(await fileOf(doc),[entry(1)]),/签名|表单/)
  }
  const form=await PDFDocument.create()
  form.addPage()
  form.getForm().createTextField('field')
  await assert.rejects(run(await fileOf(form),[entry(1)]),/表单/)
  const file=await sample(),controller=new AbortController()
  await assert.rejects(run(file,[entry(1)],controller.signal,(_,v)=>{if(v>.2)controller.abort()}),{name:'AbortError'})
  await assert.rejects(run(file,[entry(1)],controller.signal),{name:'AbortError'})
})

test('整理后的 PDF 可由原无损压缩路径重新检查',async()=>{
  const result=await run(await sample(),[entry(1),entry(2,90)])
  const bytes=new Uint8Array(await result.blob.arrayBuffer())
  const checked=await repack(bytes,'lossless',16000000,undefined,()=>{})
  assert.equal(checked.pages,2)
  assert.equal(checked.changed,0)
})
