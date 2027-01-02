// Run after the normal asset build. Everything else is built in memory.
// Large device tiers are exercised with a rejected canvas allocation, not
// by consuming all of the memory a phone would need.
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const js=await build({stdin:{resolveDir:process.cwd(),contents:[
  "import * as pdf from './src/pdf.mjs'",
  "import * as images from './src/images.mjs'",
  "import {PDFDocument,rgb} from 'pdf-lib'",
  "window.qa={...pdf,...images,PDFDocument,rgb}"
].join('\n')},write:false,bundle:true,minify:true,format:'iife',platform:'browser',
target:['chrome102','safari16.4'],logOverride:{'empty-import-meta':'silent'}})
const engine=wk?await webkit.launch({headless:true}):await chromium.launch({headless:true,
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try{
  const tab=await engine.newPage({offline:true,viewport:{width:390,height:844}}),errors=[]
  tab.on('pageerror',e=>errors.push(e.message))
  tab.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  const worker=readFileSync('build/assets/pkg/pdfworker.bin').toString('base64')
  await tab.setContent('<script type="application/octet-stream" id="data-pdfworker">'+worker+'</script>')
  await tab.addScriptTag({content:js.outputFiles[0].text})
  const report=await tab.evaluate(async()=>{
    const {readBinary,photoCanvas,convertPhoto,canvas,dropCanvas,encode,imagePDF,Recognizer,
      renderPage,openPDF,fromPDF,mergePDF,extractPDF,PDFDocument,rgb}=qa
    const assert=(condition,what)=>{if(!condition)throw Error(what)}
    const results={},pending=()=>new AbortController(),signal=pending().signal
    const noop=()=>{},tick=()=>new Promise(resolve=>setTimeout(resolve,0))
    const fail=async(job,filter)=>{
      let issue
      try{await job}catch(e){issue=e}
      assert(issue&&filter.test(issue.name+' '+issue.message),'expected '+filter+', got '+issue)
    }
    const aborted=async(job,label)=>{
      let timer
      const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('cancel hung: '+label)),10000)})
      try{await fail(Promise.race([job,timeout]),/AbortError/)}
      finally{clearTimeout(timer)}
    }
    const originalCreate=document.createElement,tracked=[]
    document.createElement=function(name,...args){
      const item=originalCreate.call(this,name,...args)
      if(name==='canvas')tracked.push(item)
      return item
    }
    const released=c=>c.width===1&&c.height===1
    const noSurfaces=label=>assert(tracked.every(released),'live surface: '+label)
    const originalWorker=window.Worker,workers=new Set()
    let peak=0
    window.Worker=class extends originalWorker{
      constructor(...args){super(...args);workers.add(this);peak=Math.max(peak,workers.size)}
      terminate(){workers.delete(this);super.terminate()}
    }

    const binary=new Blob([new Uint8Array(1024*1024+93)])
    assert((await readBinary(binary,signal)).byteLength===binary.size,'read large blob')
    const disk=pending(),reading=readBinary(binary,disk.signal)
    disk.abort()
    await aborted(reading,'FileReader')
    const stopped=pending()
    stopped.abort()
    const noRead={arrayBuffer:()=>{throw Error('reading cancelled input')}}
    await aborted(extractPDF(noRead,{},stopped.signal,noop),'extract')
    await aborted(openPDF(noRead,stopped.signal),'preview')
    await aborted(mergePDF([noRead],stopped.signal,noop),'merge')
    results.read='aborted and pre-cancelled'

    const bytes=new Uint8Array(40),view=new DataView(bytes.buffer)
    const oversized=async name=>fail(photoCanvas(new File([bytes],name),0,true,signal),/8000 万/)
    bytes.set([71,73,70,56,57,97])
    view.setUint16(6,16000,true);view.setUint16(8,8000,true)
    await oversized('large.gif')
    view.setUint16(0,0x424d);view.setUint32(14,40,true)
    view.setInt32(18,12000,true);view.setInt32(22,-8000,true)
    await oversized('large.bmp')
    bytes.fill(0);view.setUint32(0,0x89504e47);view.setUint32(4,0x0d0a1a0a)
    view.setUint32(8,13);view.setUint32(12,0x49484452);view.setUint32(16,30000);view.setUint32(20,3000)
    await oversized('large.png')
    bytes.fill(0);view.setUint32(0,0x52494646);view.setUint32(8,0x57454250);view.setUint32(12,0x56503858)
    bytes[20]=8;view.setUint16(24,10000,true);view.setUint16(27,10000,true)
    await oversized('large.webp')
    assert(!tracked.length,'oversized headers reached drawing stage')
    results.headers='BMP, GIF, PNG, WebP'

    const source=canvas(1500,1000,true),g=source.getContext('2d')
    g.fillStyle='#cf2432';g.fillRect(1400,900,100,100)
    const jpeg=new File([await encode(source,'jpg',92,signal)],'sample.jpg',{type:'image/jpeg'})
    dropCanvas(source)
    const context=HTMLCanvasElement.prototype.getContext
    let blocked=0
    HTMLCanvasElement.prototype.getContext=function(...args){
      if(this.width*this.height>1000000){blocked++;return null}
      return context.apply(this,args)
    }
    try{
      const c=await photoCanvas(jpeg,0,true,signal)
      assert(c.wasLimited&&c.width===1125&&c.height===750,'image fallback sizing')
      const [r,b]=c.getContext('2d').getImageData(1100,721,1,1).data
      assert(r>160&&b<80,'image fallback clipped lower corner')
      dropCanvas(c)
      const mock=(w,h,render)=>({getViewport:({scale})=>({width:w*scale,height:h*scale}),render})
      const surface=await renderPage(mock(1500,1000,({viewport})=>{
        assert(viewport.width===1125&&viewport.height===750,'PDF fallback viewport')
        return {promise:Promise.resolve()}
      }),72,signal)
      assert(surface.wasLimited&&surface.width===1125,'PDF fallback size')
      dropCanvas(surface)
      const tiers=[]
      for(const limit of [6000000,10000000,16000000]){
        const start=tracked.length
        const sizes=[]
        HTMLCanvasElement.prototype.getContext=function(){sizes.push(this.width*this.height);return null}
        await fail(renderPage(mock(17319,19345,noop),216,signal,null,5000,limit),/设备无法创建/)
        assert(sizes[0]<=Math.min(limit,14000000)&&sizes[0]>limit*.85,'page budget '+sizes)
        assert(tracked.slice(start).every(released),'failed allocation retained')
        tiers.push(sizes[0])
      }
      assert(blocked===2,'unexpected retry count')
      results.fallback=tiers
    }finally{HTMLCanvasElement.prototype.getContext=context}
    noSurfaces('allocation failure')
    const bmp=window.createImageBitmap
    let deliver,closed=false
    try{
      window.createImageBitmap=()=>new Promise(resolve=>{deliver=resolve})
      const ctrl=pending(),job=photoCanvas(jpeg,64,false,ctrl.signal)
      for(let i=0;i<100&&!deliver;i++)await tick()
      assert(deliver,'bitmap resize request missing')
      ctrl.abort()
      await aborted(job,'bitmap')
      deliver({close(){closed=true}})
      await tick()
      assert(closed,'late bitmap leaked')
    }finally{window.createImageBitmap=bmp}
    const toBlob=HTMLCanvasElement.prototype.toBlob
    try{
      const ctrl=pending()
      HTMLCanvasElement.prototype.toBlob=function(){ctrl.abort()}
      await aborted(convertPhoto(jpeg,{imgType:'jpg',quality:85,edge:128},ctrl.signal),'toBlob')
      noSurfaces('cancelled encoder')
    }finally{HTMLCanvasElement.prototype.toBlob=toBlob}
    const fake=render=>({getViewport:({scale})=>({width:90*scale,height:60*scale}),render})
    await fail(renderPage(fake(()=>{throw Error('sync render failure')}),72,signal),/sync render/)
    const ctrl=pending()
    let cancels=0
    const rendering=renderPage(fake(()=>{
      let reject
      return {promise:new Promise((_,fail)=>{reject=fail}),cancel(){cancels++;reject(Error('cancelled'))}}
    }),72,ctrl.signal)
    ctrl.abort()
    await aborted(rendering,'render')
    assert(cancels===1,'render cancellation count')
    noSurfaces('render cancelled')
    results.cancel='bitmap, encoder and renderer'

    const embed=PDFDocument.prototype.embedJpg
    try{
      PDFDocument.prototype.embedJpg=function(...args){
        noSurfaces('before embedding JPG')
        return embed.apply(this,args)
      }
      const pdf=await imagePDF([jpeg],{paper:'auto',quality:85,edge:200},signal,noop)
      assert(pdf.pages===1&&pdf.blob.size>500,'image PDF output')
    }finally{PDFDocument.prototype.embedJpg=embed}
    const model=new Recognizer('eng',signal)
    model.init=async()=>noSurfaces('before loading OCR model')
    model.send=async()=>{noSurfaces('before OCR');return {text:'TEST'}}
    const recognition=canvas(200,100,true)
    assert(await model.read(recognition,noop,()=>dropCanvas(recognition))==='TEST','OCR handoff')
    model.close()

    const input=await PDFDocument.create()
    for(const [w,h] of [[15000,12000],[200,320],[260,350]]){
      const page=input.addPage([w,h])
      page.drawRectangle({x:w*.15,y:h*.15,width:w*.7,height:h*.7,color:rgb(.1,.2,.8)})
    }
    const raw=await input.save()
    let reads=0
    const file={name:'原件.pdf',size:raw.length,arrayBuffer:async()=>{reads++;return raw.slice().buffer}}
    const widths=async blob=>(await PDFDocument.load(await blob.arrayBuffer())).getPages().map(p=>p.getWidth())
    const combined=await mergePDF([file,file],signal,noop)
    assert(reads===2&&(await widths(combined.blob)).join()==='15000,200,260,15000,200,260','merge reread or order')
    const chunks=[]
    const pieces=await extractPDF(file,{single:true,range:'3,1,2'},signal,noop,async r=>chunks.push(...await widths(r.blob)))
    assert(reads===3&&!pieces.length&&chunks.join()==='260,15000,200','split reread or order')
    const cancelSave=pending(),save=PDFDocument.prototype.save
    let sent=0
    try{
      PDFDocument.prototype.save=async function(...args){
        const out=await save.apply(this,args)
        cancelSave.abort()
        return out
      }
      await aborted(extractPDF(file,{single:true,range:'2'},cancelSave.signal,noop,()=>sent++),'save')
      assert(!sent,'cancelled PDF reached ZIP')
    }finally{PDFDocument.prototype.save=save}
    results.pages='merge, reordered split, cancelled save'

    const limits={range:'1',imgType:'jpg',quality:90,dpi:216,pixelLimit:123457}
    const [image]=await fromPDF(file,'pdfimg',limits,signal,noop)
    assert(image.notice.includes('缩小')&&image.blob.size>800,'large page output')
    const proof=await photoCanvas(image.blob,0,false,signal)
    const pixel=proof.getContext('2d').getImageData(Math.floor(proof.width/2),Math.floor(proof.height/2),1,1).data
    assert(proof.width*proof.height<=limits.pixelLimit&&pixel[2]>160&&pixel[0]<70,'PDF colors or budget')
    results.render=[proof.width,proof.height]
    dropCanvas(proof)
    const zipped=[]
    await fromPDF(file,'pdfimg',{...limits,range:'2,3'},signal,noop,async item=>{zipped.push(item.name)})
    assert(zipped.length===2&&zipped[0].includes('002'),'ordered PDF render sink')
    for(let i=0;i<2;i++){
      const closeCtrl=pending()
      const opened=await openPDF(file,closeCtrl.signal)
      closeCtrl.abort()
      await Promise.all([opened.close(),opened.close()])
      assert(!workers.size,'PDF worker leaked')
    }
    assert(peak===1&&!workers.size,'overlapping PDF workers')
    results.workerPeak=peak
    return results
  })
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Chrome',report)
}finally{await engine.close()}
