/**
 * Run "node test/extra-probe.mjs" for component coverage or pass --app to
 * exercise build/assets/index.html and a mock Android save bridge. --packed
 * verifies the actual optional APK assets instead of the source wrappers.
 * Add --chart to exercise editable chart data and Chinese labels in the UI.
 * Requires Java keytool, Chrome, the release samples, and the four original
 * v0.2.0 .gz files. Only a loopback listener and exact resource paths are used.
 */
import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createReadStream, mkdirSync, readFileSync as read, writeFileSync as write, unlinkSync} from 'node:fs'
import {createServer} from 'node:https'
import {resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createGunzip} from 'node:zlib'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {PDFDocument,PDFDict,PDFName} from 'pdf-lib'
import {chromium} from 'playwright-core'

const packed=process.argv.includes('--packed')
const chart=process.argv.includes('--chart')
const mixed=process.argv.includes('--mixed')
const app=process.argv.includes('--app')||packed||chart
const engine=packed?'build/android-plus/optional/assets/engine/':'android/office-kit/'
const bin=packed?engine+'bin/':'tools/lo/libreoffice-wasm-main/bin/'
const dir='build/office-qa/extra/'
const base='https://appassets.androidplatform.net'
const input=resolve('build/packed-test/01-中文演示.pptx')
const legacy=resolve('test/fixtures/basic_test_ppt_file.ppt')
const mixedDocs=[input,'build/packed-test/02-文字文档.docx','build/packed-test/03-中文表格.xlsx']
mkdirSync(dir,{recursive:true})
const paths=new Map([
  ['/engine/engine.html',[engine+'engine.html','text/html; charset=utf-8']],
  ['/engine/coop.js',[engine+'coop.js','text/javascript']],
  ['/pkg/fonts.bin',[app?'build/assets/pkg/fonts.bin':'vendor/paper-fonts.zip','application/octet-stream']],
  ['/pkg/office.bin',['build/assets/pkg/office.bin','application/octet-stream']],
  ['/pkg/pdfworker.bin',['build/assets/pkg/pdfworker.bin','application/octet-stream']],
  ['/pkg/pdfaux.bin',['build/assets/pkg/pdfaux.bin','application/octet-stream']]
])
for(const [ext,mime] of Object.entries({wasm:'application/wasm',js:'text/javascript',data:'application/octet-stream','data.js.metadata':'application/json'})){
  paths.set('/engine/bin/soffice.'+ext,[bin+'soffice.'+ext+'.gz',mime,true])
}
if(app)paths.set('/index.html',['build/assets/index.html','text/html; charset=utf-8'])

// Short-lived test certificate for the loopback listener, never installed.
const token=randomUUID(),p12=dir+token+'.p12'
execFileSync(process.env.KEYTOOL||'keytool',['-genkeypair','-storetype','PKCS12','-alias','local','-keyalg','EC','-dname','CN=localhost','-validity','1','-keystore',p12,'-storepass',token],{stdio:'pipe',windowsHide:true})
const pfx=read(p12)
unlinkSync(p12)
const requests=[],violations=[]
const server=createServer({pfx,passphrase:token},(req,res)=>{
  if(req.method!=='GET'||req.headers.host!==new URL(base).host||!paths.has(req.url)){
    violations.push(req.method+' '+req.url.slice(0,100))
    res.writeHead(403).end()
    return
  }
  requests.push(req.url)
  if(process.env.OFFICE_QA_TRACE)console.log(new Date().toISOString(),req.url)
  const [path,mime,gzip]=paths.get(req.url)
  const stream=createReadStream(path)
  stream.on('error',err=>{console.error(err.message);res.destroy()})
  res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  if(gzip)stream.pipe(createGunzip()).pipe(res)
  else stream.pipe(res)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const port=server.address().port
const args=['--disable-background-networking','--disable-component-update','--no-first-run','--no-proxy-server',
  '--host-resolver-rules=MAP appassets.androidplatform.net 127.0.0.1:'+port+',MAP * ~NOTFOUND']
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args}).catch(err=>{server.close();throw err})

async function open({tier=2,hasKit=true,disableJSPI=false}={}) {
  const page=await browser.newPage({ignoreHTTPSErrors:true,viewport:{width:412,height:915},serviceWorkers:'block'})
  page.setDefaultTimeout(12000)
  page.on('pageerror',err=>{console.log('page error',err.message.slice(0,220));violations.push(err.message.slice(0,220))})
  page.on('console',msg=>{if(process.env.OFFICE_QA_TRACE||['warning','error'].includes(msg.type()))console.log(msg.type(),msg.text().slice(0,180))})
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===base)return route.continue()
    violations.push('blocked '+url.origin)
    return route.abort()
  })
  await page.addInitScript(({tier,hasKit,disableJSPI})=>{
    if(disableJSPI)Object.defineProperty(WebAssembly,'Suspending',{value:undefined})
    globalThis.PaperBoat={
      officeKit:()=>hasKit,memoryTier:()=>tier,sharedCount:()=>0,theme:()=>{},
      begin(name,mime,size,share){globalThis.saving={name,mime,size,share,chunks:[]};return true},
      append(chunk){globalThis.saving.chunks.push(chunk);return true},
      finish(){globalThis.savedPDF=globalThis.saving;setTimeout(()=>globalThis.boatTransferFinished(true,'已保存'),0);return true},
      cancel(){globalThis.saving=null}
    }
  },{tier,hasKit,disableJSPI})
  if(app)await page.goto(base+'/index.html')
  else {
    await page.route(base+'/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}))
    await page.goto(base+'/')
    const script=(await build({stdin:{contents:"import {createExtraSession,extraSupported} from './src/office-extra.mjs'; globalThis.kit={createExtraSession,extraSupported}",resolveDir:process.cwd()},platform:'browser',format:'iife',bundle:true,write:false})).outputFiles[0].text
    await page.addScriptTag({content:script})
  }
  return page
}

async function verify(name,b,expect) {
  write(dir+name+'.pdf',b)
  assert.equal(b.subarray(0,5).toString(),'%PDF-')
  const doc=await getDocument({data:new Uint8Array(b),isEvalSupported:false}).promise
  const text=[]
  for(let n=1;n<=doc.numPages;n++){
    const p=await doc.getPage(n)
    text.push((await p.getTextContent()).items.map(t=>t.str).join('').replace(/\s+/g,''))
  }
  await doc.loadingTask.destroy()
  console.log(name,b.length,'bytes',text.length,'pages',text.map(line=>line.slice(0,56)))
  if(expect){
    assert.equal(text.length,expect.length)
    expect.forEach((s,i)=>assert.ok(text[i].includes(s),'missing '+s))
    // Page selection reserializes dictionaries in compressed object streams.
    const pdf=await PDFDocument.load(b)
    const fonts=pdf.context.enumerateIndirectObjects().flatMap(([,obj])=>
      obj instanceof PDFDict?[String(obj.get(PDFName.of('BaseFont')))]:[])
    assert.ok(fonts.some(x=>x.includes('NotoSansSC-Regular')))
    if(!mixed)assert.ok(fonts.some(x=>x.includes('NotoSansSC-Bold')))
  } else assert.ok(text.length&&text[0].length)
  return text
}

async function chartInput() {
  const {default:PptxGenJS}=await import('pptxgenjs')
  const slides=new PptxGenJS(),p=slides.addSlide()
  const font='Noto Sans SC'
  p.addText('本季订单',{x:1,y:0.5,w:8,h:0.8,fontFace:font,fontSize:32,bold:true})
  p.addChart(slides.ChartType.bar,[{name:'订单',labels:['杭州','广州','成都'],values:[37,49,62]}],{
    x:1,y:1.5,w:8,h:3.6,barDir:'col',showValue:true,showLegend:false,showTitle:false,
    catAxisLabelFontFace:font,catAxisLabelFontSize:15,dataLabelFormatCode:'0',dataLabelPosition:'outEnd'
  })
  return {name:'带中文图表.pptx',mimeType:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    buffer:await slides.write({outputType:'nodebuffer'})}
}

async function testUI() {
  const selector='[data-choice=engine][data-value=extra]'
  for(const [opts,expected] of [[{disableJSPI:true},'系统 WebView 暂不支持增强模式'],[{tier:1},'增强模式已停用'],[{hasKit:false},'']]){
    const page=await open(opts)
    await page.locator('[data-id=ppt]').first().click()
    await page.locator('#picker').setInputFiles(input)
    assert.equal(await page.locator(selector).count(),0)
    const text=await page.locator('#app').innerText()
    if(expected)assert.ok(text.includes(expected),text)
    else assert.ok(!text.includes('转换引擎'))
    console.log('fallback passed',opts)
    await page.close()
  }
  assert.ok(!requests.some(path=>path.startsWith('/engine/')))
  const page=await open()
  if(!mixed)await page.locator('[data-id=ppt]').first().click()
  const source=mixed?mixedDocs:chart?await chartInput():input
  if(chart)(await import('node:fs')).writeFileSync('build/office-qa/extra/chart.pptx',source.buffer)
  await page.locator('#picker').setInputFiles(source)
  if(!await page.evaluate(()=>typeof WebAssembly.Suspending==='function')){
    assert.equal(await page.locator(selector).count(),0)
    assert.ok((await page.locator('#app').innerText()).includes('系统 WebView 暂不支持增强模式'))
    console.log('No JSPI in this browser, fallback only.')
    return
  }
  await page.locator(selector).click()
  assert.equal(await page.locator(selector).getAttribute('aria-pressed'),'true')
  if(mixed){
    assert.equal(await page.locator('[data-choice=aspect],[data-toggle=fit]').count(),0)
    assert.equal(await page.locator('.file-area .item').count(),mixedDocs.length)
    await page.locator('[data-toggle=merge]').click()
    assert.equal(await page.locator('[data-toggle=merge]').getAttribute('aria-checked'),'true')
  }else if(!chart)await page.locator('[data-field=range]').fill('2,1')
  const start=Date.now()
  await page.locator('[data-action=run]').click()
  try {
    await page.locator('[data-action=save]').first().waitFor({timeout:mixed?280000:95000})
  } catch(error){
    console.log((await page.locator('#app').innerText()).slice(-450));throw error
  }
  console.log('UI converted in',Date.now()-start,'ms')
  assert.equal(await page.locator('.error-panel').count(),0,(await page.locator('#app').innerText()).slice(-500))
  assert.equal(await page.locator('.result').count(),1)
  await page.locator('[data-action=save]').first().click()
  await page.waitForFunction(()=>!!globalThis.savedPDF)
  const saved=await page.evaluate(()=>globalThis.savedPDF)
  assert.equal(saved.mime,'application/pdf')
  assert.match(saved.name,/\.pdf$/)
  const bytes=Buffer.concat(saved.chunks.map(x=>Buffer.from(x,'base64')))
  assert.equal(bytes.length,saved.size)
  if(mixed){
    await verify('mixed-ui',bytes,['中文转换测试','第二页的表格','中文文件转换测试','第一组','第四组','合计'])
    assert.equal(requests.filter(path=>path==='/engine/bin/soffice.wasm').length,3)
  }else if(chart){
    const [text]=await verify('chart',bytes,['本季订单'])
    for(const label of ['杭州','广州','成都','37','49','62'])assert.ok(text.includes(label),'missing chart label '+label)
  }else await verify(packed?'packed':'app',bytes,['第二页的表格','中文转换测试'])
  assert.equal(await page.locator('iframe').count(),0)
  assert.ok(requests.includes('/engine/bin/soffice.wasm'))
  await page.close()
}

async function testMixed(){
  const page=await open()
  const inputs=[...mixedDocs,'test/fixtures/simple.doc','test/fixtures/Simple.xls']
  await page.evaluate(()=>{globalThis.session=globalThis.kit.createExtraSession(new AbortController().signal)})
  const expected=[['中文转换测试','第二页的表格'],['中文文件转换测试'],['第一组','第四组','合计']]
  try{
    for(const [i,path] of inputs.entries()){
      const kind=path.split('.').pop()
      const out=await page.evaluate(async ({kind,b})=>{
        const data=new File([Uint8Array.fromBase64(b)],'中文测试.'+kind)
        const result=await globalThis.session.convert(data,{})
        return {b:result.bytes.toBase64(),notice:result.notice,pages:result.pages}
      },{kind,b:read(path).toString('base64')})
      if(kind.startsWith('xls'))assert.match(out.notice,/打印设置/)
      await verify('batch-'+kind,Buffer.from(out.b,'base64'),expected[i])
      assert.equal(await page.locator('iframe').count(),0)
    }
  }finally{
    await page.evaluate(()=>globalThis.session.close())
    await page.close()
  }
  assert.equal(requests.filter(p=>p==='/pkg/fonts.bin').length,1)
  assert.equal(requests.filter(p=>p==='/engine/bin/soffice.wasm').length,inputs.length)
}

async function testComponent() {
  const page=await open()
  const pptx=unzipSync(read(input))
  const slide='ppt/slides/slide1.xml'
  pptx[slide]=strToU8(strFromU8(pptx[slide]).replace('<p:sld ','<p:sld show="false" '))
  const data=await page.evaluate(async ([original,hidden,old])=>{
    const {createExtraSession,extraSupported}=globalThis.kit
    if(!extraSupported())throw Error('This Chrome lacks JSPI')
    const file=(b,name)=>new File([Uint8Array.fromBase64(b)],name)
    const session=createExtraSession(new AbortController().signal)
    const used=[],results=[]
    let peakFrames=0
    const observer=new MutationObserver(()=>{peakFrames=Math.max(peakFrames,document.querySelectorAll('iframe').length)})
    observer.observe(document.body,{childList:true})
    const prepare=async (input,opt,id)=>{
      const out=await session.convert(input,opt,(m,n)=>{if(n===.18)used.push(id)})
      console.info('Finished '+id+' ('+out.pages+' pages)')
      results.push({id,notice:out.notice,pages:out.pages,b:out.bytes.toBase64()})
    }
    try{
      const [bad,wrong]=await Promise.allSettled([session.convert(new File(['broken'],'a.pptx'),{}),session.convert(new File(['broken'],'b.docx'),{})])
      if([bad,wrong].some(r=>r.status!=='rejected'))throw Error('invalid input accepted')
      await Promise.all([
        prepare(file(original,'一份中文文件.pptx'),{},'full'),
        prepare(file(hidden,'第二份.pptx'),{},'hidden'),
        prepare(file(hidden,'第三份.pptx'),{includeHidden:true,range:'1'},'included'),
        prepare(file(old,'旧版演示.ppt'),{},'legacy')
      ])
    }finally{session.close();observer.disconnect()}
    const ctrl=new AbortController(),second=createExtraSession(ctrl.signal)
    const cancels=await Promise.allSettled([second.convert(file(original,'cancel.pptx'),{}),second.convert(file(original,'queued.pptx'),{}),new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{listener.disconnect();ctrl.abort();reject(Error('No cancellable frame'))},20000)
      const listener=new MutationObserver(()=>{if(document.querySelector('iframe')){listener.disconnect();clearTimeout(timer);ctrl.abort();resolve()}})
      listener.observe(document.body,{childList:true})
    })])
    second.close()
    if(cancels[2].status!=='fulfilled')throw cancels[2].reason
    return {used,results,peakFrames,frames:document.querySelectorAll('iframe').length,cancels:cancels.slice(0,2).map(r=>r.reason?.name)}
  },[read(input),Buffer.from(zipSync(pptx)),read(legacy)].map(b=>b.toString('base64')))
  assert.deepEqual(data.used,['full','hidden','included','legacy'])
  assert.equal(data.peakFrames,1)
  assert.equal(data.frames,0)
  assert.deepEqual(data.cancels,['AbortError','AbortError'])
  for(const {id,b,pages,notice} of data.results) {
    const expected={full:['中文转换测试','第二页的表格'],hidden:['第二页的表格'],included:['中文转换测试']}[id]
    if(expected)assert.equal(pages,expected.length)
    if(id==='hidden')assert.match(notice,/已跳过 1/)
    await verify(id,Buffer.from(b,'base64'),expected)
  }
  assert.equal(requests.filter(path=>path==='/engine/bin/soffice.wasm').length,4)
  await page.close()
}
try {
  console.log('Chrome',browser.version(),packed?'APK assets':app?'integrated UI':'component')
  const started=Date.now()
  await (app?testUI():mixed?testMixed():testComponent())
  assert.deepEqual(violations,[])
  console.log('Passed in',Date.now()-started,'ms. Local GETs',requests.length,'external requests 0.')
}finally{
  await browser.close()
  server.close()
}
