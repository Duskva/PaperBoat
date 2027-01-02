import { getDocument, PDFWorker, OPS, Util, PermissionFlag, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument, PDFName } from 'pdf-lib'
import { scriptURL, LocalPDFData, workerJob } from './resources.mjs'
import { fitCanvas, encode, dropCanvas, Recognizer, readBinary } from './images.mjs'
import { wordFile, Presentation } from './outputs.mjs'
import { check, namedAbort, pageList, MIME, outName, pause, MB } from './core.mjs'
import { organizePages, pageWriter } from './pdf-organize.mjs'

export async function organizePDF(file,opt,signal,progress=()=>{}){
  check(signal)
  if(!file.size||file.size>80*MB)throw Error('请选择有效的 PDF 文件，单份不超过 80 MB。')
  progress('读取 PDF 文件',.02)
  const bytes=new Uint8Array(await readBinary(file,signal))
  const plan=opt?.pagePlan
  const result=typeof Worker==='undefined'
    ?await organizePages(bytes,plan,signal,progress)
    :await workerJob('pdfcompress',{action:'organize',bytes,plan},signal,progress)
  progress('整理完成',1)
  check(signal)
  return {name:outName(file.name,'-整理','pdf'),blob:new Blob([result.bytes],{type:MIME.pdf}),
    pages:result.pages,notice:result.notice}
}

export async function openPDF(file,signal,{fontExtraProperties=false}={}) {
  check(signal)
  const url=await scriptURL('pdfworker')
  const bytes=new Uint8Array(await readBinary(file,signal))
  check(signal)
  const port=new Worker(url)
  let worker, task
  let stop, fail
  const timeout=new Promise((_,reject)=>{fail=reject;stop=setTimeout(()=>reject(Error('读取 PDF 超时，请检查文件是否完整。')),90000)})
  port.onerror=()=>fail(Error('系统浏览器不支持 PDF 模块，请先更新。'))
  let closing
  const close=()=>closing??=(async ()=>{
    clearTimeout(stop)
    signal?.removeEventListener('abort',abort)
    // A stalled worker must not keep a cancelled conversion alive waiting
    // for its own acknowledgement. All close callers share one cleanup.
    let timer
    try{
      if(task)await Promise.race([task.destroy(),new Promise(resolve=>{timer=setTimeout(resolve,1500)})])
    }catch{}finally{clearTimeout(timer)}
    port.onerror=null
    try{worker?.destroy()}catch{}
    port.terminate()
  })()
  const abort=()=>{fail(namedAbort());close()}
  signal?.addEventListener('abort',abort,{once:true})
  try{
    check(signal)
    worker=new PDFWorker({port})
    task=getDocument({
      data:bytes,worker,fontExtraProperties,
      useWorkerFetch:false,BinaryDataFactory:LocalPDFData,
      cMapPacked:true, useSystemFonts:true, isEvalSupported:false,
      enableXfa:false,useWasm:true, maxImageSize:64000000,
      verbosity:VerbosityLevel.ERRORS, isOffscreenCanvasSupported:false,
      stopAtErrors:false, disableAutoFetch:true
    })
    const pdf=await Promise.race([task.promise,timeout])
    clearTimeout(stop)
    check(signal)
    if(!pdf.numPages) throw Error('此 PDF 没有有效页面。')
    return {pdf,close}
  }catch(e){await close();check(signal);throw e}
}

export async function renderPage(page,dpi,signal,skip,edge,pixelLimit=14000000,turn=0) {
  check(signal)
  const rotation=(page.rotate+turn)%360
  const base=page.getViewport({scale:1,rotation})
  const max=edge||5000,limit=Math.min(14000000,Math.floor(pixelLimit))
  const {width:w,height:h}=base
  let scale=Math.min(dpi/72,max/Math.max(w,h),Math.sqrt(limit/(w*h)))
  if(!(w>0&&h>0&&scale>0&&Number.isFinite(scale))) throw Error('此 PDF 页面的尺寸无效。')
  let width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale))
  if(width*height>limit){
    // Round down only at the actual pixel ceiling (including narrow pages).
    width=Math.max(1,Math.min(limit,Math.floor(w*scale)))
    height=Math.max(1,Math.min(Math.floor(limit/width),Math.floor(h*scale)))
    scale=Math.min(scale,width/w,height/h)
    width=Math.max(1,Math.round(w*scale))
    height=Math.max(1,Math.round(h*scale))
  }
  const {surface:c,scale:factor}=fitCanvas(width,height,true,signal)
  let render
  const cancel=()=>render.cancel()
  try{
    check(signal)
    const viewport=page.getViewport({scale:scale*factor,rotation})
    render=page.render({canvas:c,canvasContext:c.getContext('2d'),viewport,background:'white',operationsFilter:skip?i=>!skip.has(i):undefined})
    signal?.addEventListener('abort',cancel,{once:true})
    if(signal?.aborted)cancel()
    await render.promise
    check(signal)
    c.wasLimited=factor<1||scale<dpi/72-1e-6
    return c
  }
  catch(e){dropCanvas(c);check(signal);throw e}
  finally{signal?.removeEventListener('abort',cancel)}
}

const textOps=new Set([OPS.showText,OPS.showSpacedText,OPS.nextLineShowText,OPS.nextLineSetSpacingShowText].filter(Boolean))
async function textBoxes(page,v,signal) {
  const content=await page.getTextContent()
  check(signal)
  const rows=content.items.filter(it=>it.str?.trim())
  if(!rows.length || rows.length>1000) return null
  const ops=await page.getOperatorList()
  check(signal)
  const skip=new Set(), colors=[],stack=[]
  let color='111111',mode=0, n=0
  for(let i=0;i<ops.fnArray.length;i++) {
    const code=ops.fnArray[i], a=ops.argsArray[i]
    if(code===OPS.save || code===OPS.paintFormXObjectBegin) stack.push([color,mode])
    else if((code===OPS.restore||code===OPS.paintFormXObjectEnd) && stack.length) [color,mode]=stack.pop()
    else if(code===OPS.setFillRGBColor) {
      if (typeof a[0]==='string') color=a[0].replace(/^#/,'').slice(0,6)
      else color=Array.from(a).slice(0,3).map(x=>Number(x).toString(16).padStart(2,'0')).join('')
    }else if(code===OPS.setFillGray) color=Math.round(a[0]*255).toString(16).padStart(2,'0').repeat(3)
    else if(code===OPS.setFillColorN) return null
    else if(code===OPS.setTextRenderingMode) mode=a[0]
    else if(textOps.has(code)){
      // Invisible OCR layers, text clips and rotated text stay as a single intact page.
      if(mode>2) return null
      const chars=a?.[0]
      const count=Array.isArray(chars)?chars.reduce((s,c)=>s+(typeof c==='object'&&c?.unicode?.trim()?c.unicode.length:0),0):0
      n+=count
      if(count>0) colors.push({end:n,color})
      skip.add(i)
    }
  }
  const labels=[]
  let pos=0,idx=0
  for (const it of rows) {
    const m=Util.transform(v.transform,it.transform)
    const fontSize=Math.hypot(m[2],m[3])
    if(fontSize<.1||Math.abs(m[1])>fontSize*.03||m[0]<0||Math.abs(m[2])>fontSize*.25||it.dir==='ttb') return null
    if(!Number.isFinite(m[4]+m[5]+fontSize+it.width)) return null
    const st=content.styles[it.fontName]||{}
    const font=page.commonObjs.has(it.fontName)?page.commonObjs.get(it.fontName):null
    const raw=(font?.name||'')+' '+(st.fontFamily||'')
    while(idx<colors.length-1&&colors[idx].end<=pos)idx++
    const color=colors[idx]?.color || '111111'
    pos+=it.str.replace(/\s/g,'').length
    const cjk=/[\u3000-\u9fff\uff01-\uffef]/.test(it.str)
    const serif=/times|simsun|宋体|^serif| serif/i.test(raw)
    const text=it.str.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b]/g,'')
    if(!text.trim()) continue
    if(/[\ufffd\ue000-\uf8ff]/.test(text)) return null
    const item={text,x:m[4],y:m[5]-fontSize*.92,w:Math.max(.2,it.width),h:fontSize*1.15,fontSize,
      family:cjk?(serif?'宋体':'Microsoft YaHei'):(serif?'Times New Roman':'Arial'),
      color:/^[a-f0-9]{6}$/i.test(color)?color:'111111',bold:!!font?.bold||/bold|heavy|black|semibold/i.test(raw),italic:!!font?.italic||/italic|oblique/i.test(raw)}
    const prior=labels[labels.length-1]
    const gap=prior?item.x-prior.x-prior.w:0
    if(prior&&Math.abs(prior.y-item.y)<.08*fontSize&&Math.abs(fontSize-prior.fontSize)<.1&&prior.color===item.color&&prior.family===item.family&&prior.bold===item.bold&&prior.italic===item.italic&&gap>-.05*fontSize&&gap<fontSize*.38){
      prior.text+=(gap>fontSize*.15&&!cjk?' ':'')+item.text
      prior.w=item.x+item.w-prior.x
    }else labels.push(item)
  }
  if(!labels.length||!skip.size||labels.length>500||n>pos*1.35+4) return null
  return {skip,labels}
}
function verifyPDF(doc) {
  if(doc.isEncrypted) throw Error('encrypted')
  if(!doc.getPageCount())throw Error('PDF 内没有页面。')
  if(doc.catalog.get(PDFName.of('AcroForm'))){
    try{
      if(doc.getForm().getFields().length) throw Error('检测到 PDF 表单或签名。请先导出普通 PDF 副本，再整理页面。')
    }catch(e){if(e.message?.includes('检测到')) throw e; throw Error('此 PDF 含特殊表单，请先导出普通 PDF。')}
  }
}
async function loadSource(file,signal) {
  const doc=await PDFDocument.load(await readBinary(file,signal),{updateMetadata:false})
  check(signal)
  verifyPDF(doc)
  return doc
}
async function appendPages(doc,src,indices,signal) {
  check(signal)
  // One copy operation per source preserves sharing of images and fonts
  // between pages. Splitting this call into batches duplicates resources.
  const copied=await doc.copyPages(src,indices)
  check(signal)
  copied.forEach(page=>doc.addPage(page))
}
async function savePDF(doc,signal) {
  check(signal)
  const bytes=await doc.save()
  check(signal)
  return new Blob([bytes],{type:MIME.pdf})
}
export async function mergePDF(inputs,signal,progress) {
  check(signal)
  const doc=await PDFDocument.create()
  doc.setCreator('纸舟')
  for(let i=0;i<inputs.length;i++){
    check(signal)
    progress('合并第 '+(i+1)+' / '+inputs.length+' 份 PDF',i/inputs.length*.9)
    const item=inputs[i]
    let src
    try{
      src=await loadSource(item,signal)
    }catch(e){
      check(signal)
      if(e?.name==='AbortError')throw e
      if(/encrypt|password/i.test(e.message))throw Error('第 '+(i+1)+' 份 PDF 受密码保护，请先另存为普通 PDF。')
      if(/[\u4e00-\u9fff]/.test(e.message)) throw e
      throw Error('第 '+(i+1)+' 份 PDF 无法读取。请检查文件后重试。')
    }
    if(doc.getPageCount()+src.getPageCount()>1500) throw Error('总页数超过 1500 页，请分批合并。')
    await appendPages(doc,src,src.getPageIndices(),signal)
    src=null
    await pause(0)
  }
  check(signal)
  progress('整理合并后的文件',.94)
  return {blob:await savePDF(doc,signal),pages:doc.getPageCount()}
}

// Keep the destination document and its serialization buffer out of the
// caller's frame while the ZIP writer or the native storage bridge is busy.
async function extractPiece(write,selected){
  const {bytes,skipped}=await write(selected)
  return {blob:new Blob([bytes],{type:MIME.pdf}),notice:skipped?'部分批注或链接未保留，请核对后保存。':''}
}
export async function extractPDF(file,opt,signal,progress,sink=null) {
  const src=await loadSource(file,signal)
  const pages=pageList(opt.range,src.getPageCount(),opt.single&&!sink?200:1500)
  const write=pageWriter(src,signal)
  const pieces=opt.single?pages.map(n=>[n]):[pages], out=[]
  let size=0
  for(let i=0;i<pieces.length;i++){
    check(signal)
    progress('提取第 '+(i+1)+' / '+pieces.length+' 份',i/pieces.length)
    const {blob,notice}=await extractPiece(write,pieces[i])
    check(signal)
    size+=blob.size
    if(!sink&&size>180*MB) throw Error('提取结果过大，请分几次处理。')
    const r={blob,notice,name:outName(file.name,opt.single?'-第'+String(pieces[i][0]).padStart(3,'0')+'页':'-提取','pdf'),pages:pieces[i].length}
    if(sink)await sink(r)
    else out.push(r)
  }
  check(signal)
  return out
}

export async function fromPDF(file,id,opt,signal,progress,sink=null) {
  progress('打开 PDF',.03)
  // PDF.js 6 exposes embedded font names only with extra properties enabled.
  // Request the larger font records only when recreating editable text runs.
  const editableSlides=id==='pptx'&&opt.pptMode==='edit'
  const opened=await openPDF(file,signal,{fontExtraProperties:editableSlides})
  const {pdf}=opened
  const isScan=id==='docx'&&opt.docMode==='scan'
  const recognize=isScan?new Recognizer(opt.scanLang,signal):null
  try {
    const perms=await pdf.getPermissions()
    check(signal)
    if(perms&&!perms.includes(PermissionFlag.COPY)) throw Error('此 PDF 限制复制，请使用已授权导出的普通副本。')
    const pages=pageList(opt.range,pdf.numPages,isScan?60:id==='docx'&&opt.docMode==='edit'?350:sink?1000:200)
    const count=pages.length
    if(id==='docx'&&opt.docMode==='edit'){
      // Permissions and page range are verified. Avoid keeping a second
      // PDF parser and its input alive while constructing editable Word.
      await opened.close()
      check(signal)
      let original
      if (opt.range?.trim()){
        const d=await extractPDF(file,{...opt,single:false},signal,()=>{})
        original=d[0].blob
      }else original=file
      const data=await workerJob('office',{action:'word',bytes:new Uint8Array(await readBinary(original,signal))},signal,progress)
      check(signal)
      return [{name:outName(file.name,'-可编辑','docx'),blob:new Blob([data.bytes],{type:MIME.docx}),details:'源文件 '+count+' 页',notice:data.notice}]
    }
    let deck=null,size=0,fallback=0,limited=false,recognized=0
    const result=[],word=[],empty=[]
    for (let i=0;i<count;i++){
      check(signal)
      const n=pages[i], msg=(isScan?'识别':'处理')+'第 '+(i+1)+' / '+count+' 页'
      progress(msg,.05+.87*i/count)
      let c,v,text
      try{
        const page=await pdf.getPage(n)
        try{
          check(signal)
          v=page.getViewport({scale:1})
          if(editableSlides){
            text=await textBoxes(page,v,signal).catch(()=>null)
            if(!text)fallback++
          }
          c=await renderPage(page,isScan?215:opt.dpi,signal,text?.skip,isScan?2650:undefined,opt.pixelLimit)
        }finally{page.cleanup()}
        if(c.wasLimited) limited=true
        if(isScan){
          const text=await recognize.read(c,v=>progress(msg,.05+.87*(i+v)/count),()=>{dropCanvas(c);c=null})
          if(text)recognized++
          else empty.push(n)
          word.push({text})
        }else if(id==='pdfimg'){
          const b=await encode(c,opt.imgType,opt.quality,signal)
          size+=b.size
          const r={name:outName(file.name,'-第'+String(n).padStart(3,'0')+'页',opt.imgType),blob:b,
            details:c.width+' × '+c.height+' px',notice:c.wasLimited?'为避免内存不足，超大页面已等比例缩小。':''}
          if(sink){dropCanvas(c);c=null;await sink(r)}
          else result.push(r)
        }else{
          const jpeg=await encode(c,'jpg',94,signal)
          dropCanvas(c);c=null
          const b=new Uint8Array(await readBinary(jpeg,signal))
          size+=b.length
          if(id==='pptx') {
            if(!deck)deck=new Presentation(v)
            deck.add(v,b,text?.labels)
          }else word.push({jpeg:b,width:v.width,height:v.height})
        }
        if(!sink&&size>160*MB) throw Error('结果体积过大，请分段选择页码或降低清晰度。')
      } finally{dropCanvas(c)}
      await pause(0)
    }
    recognize?.close()
    await opened.close()
    check(signal)
    progress('打包转换结果',.95)
    if(id==='pptx'){
      const hint=opt.pptMode==='edit'?'普通文字已转为文本框，图形为背景图。'+(fallback?fallback+' 页使用整页图片。':''):'每页为一张图片，文字不可单独编辑。'
      result.push({name:outName(file.name,opt.pptMode==='edit'?'-文字版':'-原貌','pptx'),blob:await deck.save(signal),details:count+' 张幻灯片',notice:hint+(limited?' 超大页面已缩小。':'')})
    }else if(id==='docx'){
      if(isScan&&!recognized) throw Error('这些页面未识别到清晰文字，请换清晰的扫描件或选「保留原貌」。')
      result.push({name:outName(file.name,isScan?'-识别':'-原貌','docx'),blob:wordFile(word),details:'原稿 '+count+' 页',
        notice:isScan?('识别文字需要校对。'+(empty.length?'有 '+empty.length+' 页没有识别到文字。':'')):'每页为一张图片，文字不可单独编辑。'})
    }
    return result
  } finally {recognize?.close();await opened.close()}
}
