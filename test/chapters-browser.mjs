// Run after python test/samples14.py and node build.mjs. No files are written.
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {resolve} from 'node:path'
import {gzipSync} from 'node:zlib'
import {build} from 'esbuild'
import {unzipSync} from 'fflate'
import {PDFDocument,PDFName,PDFHexString,PDFString} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'

const doc=await PDFDocument.create()
const pages=[0,1,2].map(i=>doc.addPage([250+i*10,350]))
const n=PDFName.of,reg=item=>doc.context.register(doc.context.obj(item))
const outline=reg({Type:'Outlines',Count:3})
const root=doc.context.lookup(outline)
doc.catalog.set(n('Outlines'),outline)
doc.catalog.set(n('Names'),doc.context.obj({Dests:{Names:[PDFString.of('part'),[pages[1].ref,'Fit']]}}))
const title=PDFHexString.fromText('..\\坏:/<>|?*\u202e目录')
const a=reg({Parent:outline,Title:title,Dest:[pages[0].ref,'Fit']})
const b=reg({Parent:outline,Title:title,A:{S:'GoTo',D:PDFString.of('part')}})
const c=reg({Parent:outline,Title:PDFHexString.fromText('重复起点'),Dest:[pages[1].ref,'Fit']})
root.set(n('First'),a)
root.set(n('Last'),c)
for(const [p,q] of [[a,b],[b,c]]){doc.context.lookup(p).set(n('Next'),q);doc.context.lookup(q).set(n('Prev'),p)}
const named=await doc.save()
reg({Type:'Sig'})
const signed=await doc.save()

const bundle=async entry=>(await build({
  ...entry,platform:'browser',format:'iife',bundle:true,write:false,minify:true,
  target:['chrome102','safari16.4'],logOverride:{'empty-import-meta':'silent'}
})).outputFiles[0]
const script=await bundle({stdin:{resolveDir:process.cwd(),contents:[
  "import {splitChapters} from './src/pdf-chapters.mjs'",
  "import {asBase64} from './src/resources.mjs'",
  "import {createArchive} from './src/archive.mjs'",
  'window.qa={splitChapters,asBase64,createArchive}'
].join('\n')}})
const worker=await bundle({entryPoints:['src/pdf-compress.worker.mjs']})
const assets={pdfworker:read('build/assets/pkg/pdfworker.bin'),pdfcompress:gzipSync(worker.contents)}
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({
  headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
})
try{
  const tab=await browser.newPage({offline:true}),errors=[]
  tab.on('pageerror',e=>errors.push(e.message))
  tab.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  await tab.setContent(Object.entries(assets).map(([name,bytes])=>
    '<script type="application/octet-stream" id="data-'+name+'">'+bytes.toString('base64')+'</script>').join(''))
  await tab.addScriptTag({content:script.text})
  const files=[read('build/v14-samples/bookmarks.pdf'),read('build/v14-samples/table.pdf'),named,signed]
  const output=await tab.evaluate(async payload=>{
    const [source,noOutline,named,signed]=payload.map(s=>new File([Uint8Array.from(atob(s),c=>c.charCodeAt(0))],'原稿.pdf'))
    const {splitChapters,createArchive,asBase64}=qa
    const active=new Set()
    let peak=0
    window.Worker=class extends Worker{
      constructor(...args){super(...args);active.add(this);peak=Math.max(peak,active.size)}
      terminate(){active.delete(this);super.terminate()}
    }
    async function reject(job,expected){
      try{await job}catch(e){if(expected.test(e.name+e.message))return;throw e}
      throw Error('Expected rejection '+expected)
    }
    const abort=new AbortController()
    let emitted=0
    await reject(splitChapters(source,{chapterLevel:1},abort.signal,undefined,async()=>{
      emitted++;abort.abort()
    }),/AbortError/)
    await reject(splitChapters(source,{chapterLevel:2},null,undefined,async()=>{throw Error('写入失败')}),/写入失败/)
    await reject(splitChapters(noOutline,{}),/没有可用的书签/)
    await reject(splitChapters(signed,{}),/签名/)
    const updates=[]
    const parts=await splitChapters(source,{chapterLevel:1},undefined,(_,v)=>updates.push(v))
    const chapters=await splitChapters(named,{chapterLevel:1})
    const zip=createArchive()
    try{
      const streamed=await splitChapters(source,{chapterLevel:2},null,undefined,r=>zip.append(r))
      const encoded=async b=>asBase64(new Uint8Array(await b.arrayBuffer()))
      return {
        emitted,active:active.size,peak,updates,retained:streamed.length,
        names:chapters.map(r=>r.name),pages:chapters.map(r=>r.pages),notice:chapters[0].notice,
        toc:parts.map(r=>r.name),sections:await Promise.all(parts.map(r=>encoded(r.blob))),
        archive:await encoded(zip.finish().blob)
      }
    }finally{zip.cancel()}
  },files.map(f=>Buffer.from(f).toString('base64')))
  assert.deepEqual(errors,[])
  assert.equal(output.active,0)
  assert.equal(output.peak,1)
  assert.equal(output.emitted,1)
  assert.equal(output.retained,0)
  assert(output.updates.every((v,i,a)=>v>=0&&v<=1&&(!i||v>=a[i-1])))
  assert.deepEqual(output.pages,[1,2])
  assert.match(output.notice,/同页书签/)
  assert.ok(output.names.every(name=>/^\d{2}-[^\\/:*?"<>|\u202e]+\.pdf$/.test(name)))
  assert.deepEqual(output.toc,['01-前言.pdf','02-第一章 选纸.pdf','03-第二章 装订.pdf'])
  const contents=async bytes=>{
    const pdf=await getDocument({data:Uint8Array.from(bytes),verbosity:0}).promise
    const lines=[]
    try{
      for(let i=1;i<=pdf.numPages;i++)lines.push((await (await pdf.getPage(i)).getTextContent()).items.map(t=>t.str).join(''))
      return lines
    }finally{await pdf.loadingTask.destroy()}
  }
  const original=await contents(files[0])
  const chapters=await Promise.all(output.sections.map(s=>contents(Buffer.from(s,'base64'))))
  assert.deepEqual(chapters,[original.slice(0,1),original.slice(1,3),original.slice(3)])
  const archive=unzipSync(Buffer.from(output.archive,'base64'))
  assert.equal(Object.keys(archive).length,5)
  for(const [i,item] of Object.values(archive).entries())assert.deepEqual(await contents(item),[original[i]])
  console.log(wk?'WebKit':'Chrome','offline chapters OK',output.toc,output.names,'5 ZIP pages, 1 active worker, cancel + retry')
}finally{await browser.close()}
