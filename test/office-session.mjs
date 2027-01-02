/**
 * Exercise the actual office worker in an isolated, offline browser. Run after
 * test/inputs.py and test/legacy.py. Uses the release samples when available.
 */
import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import {readFileSync as read, writeFileSync as write, mkdirSync, readdirSync as ls, existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync} from 'node:zlib'
import {strFromU8,strToU8,zipSync,unzipSync} from 'fflate'
import assert from 'node:assert/strict'

const wk=process.argv.includes('--webkit')
const suffix=wk?'wk':'chrome'
const dir=resolve('build/office-qa',suffix)
mkdirSync(dir,{recursive:true})
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const pack=async source=>Buffer.from((await build({
  ...source,platform:'browser',format:'iife',target:['chrome102','safari16.4'],charset:'utf8',
  bundle:true,minify:true,write:false,logOverride:{'empty-import-meta':'silent'}
})).outputFiles[0].contents)
const worker=gzipSync(await pack({entryPoints:['src/office.worker.mjs']}))
const client=await pack({stdin:{
  contents:[
    "import {createOfficeSession} from './src/office-session.mjs'",
    "import {asset,workerJob,asBase64} from './src/resources.mjs'",
    "import {defaults} from './src/core.mjs'",
    "globalThis.officeKit={createOfficeSession,asset,workerJob,asBase64,defaults}"
  ].join('\n'), resolveDir:process.cwd()
}})
const resource=(name,buffer)=>'<script type="application/octet-stream" id="data-'+name+'">'+buffer.toString('base64')+'</script>'
const doc=resolve(dir,'test.html')
write(doc,'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' blob:; worker-src blob:; connect-src blob: data:;">'+
  resource('office',worker)+resource('fonts',read('vendor/paper-fonts.zip'))+
  '<script>'+client.toString('utf8').replace(/<\/script/ig,'<\\/script')+'</script>')
const samples='build/packed-test'
const selected=existsSync(samples)?ls(samples).filter(s=>/^0[123]-/.test(s)).sort().map(s=>samples+'/'+s):[]
const inputs=selected.length===3?selected:['test/fixtures/sample.pptx','test/fixtures/simple.doc','test/fixtures/中文表格.xlsx']
// A chart frame on the second slide with its linked chart part missing.
// The loss should map to the *exported* page after filtering or reordering.
const ppt=unzipSync(read(inputs[0]))
const key='ppt/slides/slide2.xml'
const xml=strFromU8(ppt[key])
const fragment='<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="955" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="100" y="100"/><a:ext cx="220000" cy="220000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdMissing"/></a:graphicData></a:graphic></p:graphicFrame>'
ppt[key]=strToU8(xml.replace('</p:spTree>',fragment+'</p:spTree>'))
const cases=inputs.map(file=>[file.split('/').pop(),read(file)])
cases.push(['图表.pptx',Buffer.from(zipSync(ppt))],['无效.pptx',Buffer.from('broken')],['中文.pdf',read('test/fixtures/中文.pdf')])
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try {
  const page=await browser.newPage({offline:true})
  const issues=[]
  page.on('pageerror',error=>issues.push(error.message.slice(0,160)))
  page.on('request',req=>{if(/^https?:/.test(req.url()))issues.push(req.url().slice(0,90))})
  await page.goto(pathToFileURL(doc).href,{timeout:60000})
  const report=await page.evaluate(async raw=>{
    const {workerJob,asset,createOfficeSession,asBase64,defaults}=globalThis.officeKit
    const files=raw.map(([name,b])=>new File([Uint8Array.from(atob(b),ch=>ch.charCodeAt(0))],name))
    const ctrl=new AbortController(),signal=ctrl.signal
    const opts=defaults('office')
    const out={}
    let serial=0,closed=0,postCount=0,assets=0
    const real=globalThis.Worker
    globalThis.Worker=class extends real{
      constructor(...args){super(...args);serial++}
      postMessage(...args){postCount++;if(args[0]?.fontsZip)assets++;return super.postMessage(...args)}
      terminate(){closed++;return super.terminate()}
    }
    const monitor=async shared=>{
      const status={workers:-serial,closed:-closed,assets:-assets,posts:-postCount,inflations:0}
      const start=performance.now()
      const progress=s=>{if(s==='加载本机中英文字体')status.inflations++}
      const session=shared?createOfficeSession(signal):null
      const records=[]
      for(const f of files.slice(0,3)) {
        const data=shared?await session.convert(f,opts,progress):await workerJob('office',{
          action:'office',bytes:new Uint8Array(await f.arrayBuffer()),name:f.name,opt:opts,fontsZip:await asset('fonts')
        },signal,progress)
        records.push({bytes:data.bytes,pages:data.pages,notice:data.notice})
      }
      session?.close()
      status.ms=Math.round(performance.now()-start)
      status.workers+=serial;status.closed+=closed;status.assets+=assets;status.posts+=postCount
      status.pages=records.map(r=>r.pages)
      status.notices=records.map(r=>r.notice)
      status.bytes=records.map(r=>asBase64(r.bytes))
      return status
    }
    // Warm up script URL construction before measuring the two modes.
    const word=await workerJob('office',{action:'word',bytes:new Uint8Array(await files[5].arrayBuffer())},signal)
    out.word=asBase64(word.bytes)
    out.sequence=[]
    for(const shared of [false,true,true,false]){
      const run=await monitor(shared)
      if(shared)out.reused=run.bytes
      else out.fresh=run.bytes
      delete run.bytes
      out.sequence.push({...run,shared})
    }
    const start=serial,before=assets,count=postCount
    const session=createOfficeSession(signal)
    out.lazy=serial===start
    const jobs=await Promise.allSettled([session.convert(files[4],opts),session.convert(files[3],opts),session.convert(files[3],{...opts,range:'1'}),session.convert(files[3],{...opts,range:'2,1'}),session.convert(files[1],opts)])
    out.jobs=jobs.map(result=>result.status==='fulfilled'?{notice:result.value.notice,pages:result.value.pages}:{error:result.reason.message})
    session.close()
    out.group={workers:serial-start,assets:assets-before,posts:postCount-count,active:serial-closed}
    const cancelCtrl=new AbortController(),other=createOfficeSession(cancelCtrl.signal)
    const pending=await Promise.allSettled([other.convert(files[0],opts,()=>cancelCtrl.abort()),other.convert(files[1],opts)])
    other.close()
    out.abort=pending.map(p=>p.reason?.name)
    out.active=serial-closed
    return out
  },cases.map(([name,b])=>[name,b.toString('base64')]))
  // Same inputs, same output bytes. Inspect the full buffers; the abbreviated
  // hashes in the JSON report are just convenient visual cross-checks.
  assert.ok(report.fresh.every((data,i)=>data===report.reused[i]),'Batch reuse changed a PDF')
  const files={}
  for(const mode of ['fresh','reused']){
    files[mode]=report[mode].map((s,i)=>{
      const bytes=Buffer.from(s,'base64')
      write(resolve(dir,mode+'-'+i+'.pdf'),bytes)
      return {size:bytes.length,hash:createHash('sha256').update(bytes).digest('hex').slice(0,16)}
    })
    delete report[mode]
  }
  write(resolve(dir,'word.docx'),Buffer.from(report.word,'base64'))
  delete report.word
  write(resolve(dir,'report.json'),JSON.stringify({report,files,issues},null,2))
  console.log(suffix,JSON.stringify(report),files)
  assert.deepEqual(issues,[])
  for(const s of report.sequence){
    assert.deepEqual(s.pages,[2,1,1])
    assert.equal(s.workers,s.shared?1:3)
    assert.equal(s.assets,s.workers)
    assert.equal(s.inflations,s.workers)
    assert.equal(s.posts,3)
    assert.equal(s.closed,s.workers)
  }
  assert.ok(report.lazy)
  assert.deepEqual(report.group,{workers:1,assets:1,posts:5,active:0})
  assert.ok(report.jobs[0].error)
  assert.match(report.jobs[1].notice,/第 2 页.*图表/)
  assert.doesNotMatch(report.jobs[2].notice,/图表/)
  assert.match(report.jobs[3].notice,/第 1 页.*图表/)
  assert.equal(report.jobs[4].pages,1)
  assert.deepEqual(report.abort,['AbortError','AbortError'])
  assert.equal(report.active,0)
  console.log('Office session browser tests passed')
}finally{await browser.close()}
