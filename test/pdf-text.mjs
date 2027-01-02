// Run after node build.mjs --probe --quick. The OCR model, PDF worker and
// fonts all come from the packaged offline resources.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {PDFDocument} from 'pdf-lib'

const read=name=>readFileSync('test/fixtures/'+name+'.pdf')
const mixed=await PDFDocument.create()
for(const name of ['中文','扫描件']){
  const src=await PDFDocument.load(read(name))
  for(const page of await mixed.copyPages(src,src.getPageIndices()))mixed.addPage(page)
}
mixed.addPage([300,300])
const files={mixed:Buffer.from(await mixed.save()),native:read('中文'),scan:read('扫描件'),protected:read('password')}
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({
  headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
})
try{
  const page=await browser.newPage({offline:true})
  const issues=[]
  page.on('request',r=>{if(/^https?:/.test(r.url()))issues.push(r.url())})
  page.on('pageerror',e=>issues.push(e.message))
  await page.goto(pathToFileURL(resolve('build/browser/tests.html')).href,{timeout:90000})
  await page.waitForFunction(()=>!!globalThis.testKit)
  await page.evaluate(input=>{
    const files={}
    for(const [name,b64] of Object.entries(input)){
      files[name]=new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],name+'.pdf',{type:'application/pdf'})
    }
    const kit=globalThis.testKit,read=kit.Recognizer.prototype.read
    const langs=[],workers=new Set()
    window.Worker=class extends Worker{
      constructor(...args){super(...args);workers.add(this)}
      terminate(){workers.delete(this);super.terminate()}
    }
    kit.Recognizer.prototype.read=function(...args){langs.push(this.lang);return read.apply(this,args)}
    window.convertText=async(names,opts={},ctrl=new AbortController())=>{
      langs.length=0
      const config={...kit.defaults('pdftext'),...opts}
      const result=await kit.batch(names.map(n=>files[n]),'pdftext',config,ctrl.signal,()=>{})
      const rows=[]
      for(const {name,text,pages,details,notice,blob} of result.results){
        if(blob.type!=='text/plain;charset=utf-8'||(await blob.text())!==text)throw Error('saved TXT differs from preview')
        rows.push({name,text,pages,details,notice,bom:Array.from(new Uint8Array(await blob.slice(0,3).arrayBuffer()))})
      }
      return {rows,errors:result.errors.map(x=>x.message),langs:[...langs],live:workers.size}
    }
    window.sourcePDF=files.native
    window.liveWorkers=()=>workers.size
  },Object.fromEntries(Object.entries(files).map(([name,b])=>[name,b.toString('base64')])))

  const run=async(names,opts)=>{
    const result=await page.evaluate(({names,opts})=>convertText(names,opts),{names,opts})
    assert.equal(result.live,0,'unreleased worker')
    return result
  }
  const native=await run(['native','native','protected'],{range:'2,1,2'})
  assert.deepEqual(native.langs,[])
  assert.equal(native.errors.length,1)
  assert.match(native.errors[0],/密码|受保护/)
  assert.deepEqual(native.rows.map(r=>r.name),['native-文字.txt','native-文字 (2).txt'])
  assert.deepEqual(native.rows[0].bom,[239,187,191])
  assert.match(native.rows[0].text,/第二页的表格\n文件保存在设备中\nOffice \/ PDF \/ 2026\n\nPAPER BOAT[^\n]*\n中文转换测试\n纸舟文件转换/)
  assert.doesNotMatch(native.rows[0].text,/第 2 页/)
  assert.equal(native.rows[0].pages,2)
  const auto=await run(['mixed'],{range:'3,2',pageLabels:true})
  assert.deepEqual(auto.errors,[])
  assert.deepEqual(auto.langs,['both'])
  assert.equal(auto.rows[0].details,'已选 2 页')
  assert.match(auto.rows[0].text,/^第 3 页\n[\s\S]*中文[\s\S]*\n\n第 2 页\n[\s\S]*第二页的表格/)
  assert.match(auto.rows[0].notice,/1 页使用 OCR/)
  const forced=await run(['native'],{range:'1',textMode:'scan',scanLang:'eng'})
  assert.deepEqual(forced.langs,['eng'])
  assert.match(forced.rows[0].text,/2026/)
  const plain=await run(['mixed','scan'],{textMode:'native',pageLabels:true})
  assert.deepEqual(plain.langs,[])
  assert.match(plain.rows[0].notice,/第 3、4 页未提取到文字/)
  assert.match(plain.rows[0].text,/第 3 页\n\n第 4 页$/)
  assert.equal(plain.rows.length,1)
  assert.match(plain.errors[0],/未提取到文字/)
  assert.match((await run(['native'],{range:'3'})).errors[0],/超出范围/)

  // Inject permissions, an oversized layer and a stalled content stream
  // into PDF.js's public API. Restore it before testing recovery.
  const failures=await page.evaluate(async()=>{
    const opened=await testKit.openPDF(sourcePDF)
    const doc=Object.getPrototypeOf(opened.pdf),page=Object.getPrototypeOf(await opened.pdf.getPage(1))
    await opened.close()
    const permissions=doc.getPermissions,stream=page.streamTextContent
    const ctrl=new AbortController()
    try{
      doc.getPermissions=async()=>[]
      const denied=await convertText(['native'],{textMode:'scan'})
      doc.getPermissions=permissions
      page.streamTextContent=()=>new ReadableStream({start(c){c.enqueue({items:[{str:'x'.repeat(2000001)}]});c.close()}})
      const large=await convertText(['native'])
      page.streamTextContent=()=>new ReadableStream({start(){setTimeout(()=>ctrl.abort(),20)}})
      const aborted=await Promise.race([
        convertText(['native'],{},ctrl).then(()=>false,e=>e.name==='AbortError'),
        new Promise(resolve=>setTimeout(()=>resolve(false),5000))
      ])
      return {denied,large,aborted,live:liveWorkers()}
    }finally{doc.getPermissions=permissions;page.streamTextContent=stream}
  })
  assert.match(failures.denied.errors[0],/限制复制/)
  assert.deepEqual(failures.denied.langs,[])
  assert.match(failures.large.errors[0],/文字过多/)
  assert.ok(failures.aborted)
  assert.equal(failures.live,0)
  assert.equal((await run(['native'])).rows.length,1)
  assert.deepEqual(issues,[])
  console.log(wk?'WebKit':'Chrome','PDF text: native, auto OCR, forced OCR, empty pages, order, UTF-8, permissions, size, cancellation and recovery passed')
}finally{await browser.close()}
