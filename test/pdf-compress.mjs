// Isolated offline browser tests. Does not rebuild the app or the release packages.
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync as read,writeFileSync as write,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {gzipSync} from 'node:zlib'
import {build} from 'esbuild'
import {PDFDocument,PDFName,PDFRawStream,PDFNumber} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {photoSample} from './pdf-compress-sample.mjs'

process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const dir='build/compression-qa',out=dir+(wk?'/webkit':'/chrome')
mkdirSync(out,{recursive:true})
if(!existsSync(dir+'/photo-text.pdf'))write(dir+'/photo-text.pdf',await photoSample())
const sample=read(dir+'/photo-text.pdf'),scan=read('test/fixtures/扫描件.pdf'),text=read('test/fixtures/中文.pdf')
const N=PDFName.of
const images=doc=>doc.context.enumerateIndirectObjects().map(pair=>pair[1]).filter(o=>o instanceof PDFRawStream&&o.dict.lookup(N('Subtype'))===N('Image'))
const firstImage=async bytes=>images(await PDFDocument.load(bytes,{updateMetadata:false}))[0]
const original=await firstImage(sample)
async function change(source,transform){
  const doc=await PDFDocument.load(new Uint8Array(source),{updateMetadata:false})
  transform(doc,images(doc)[0])
  return Buffer.from(await doc.save({updateFieldAppearances:false}))
}
async function makeFlate(){
  const doc=await PDFDocument.create(),page=doc.addPage([540,360])
  const c=createCanvas(900,600)
  c.getContext('2d').drawImage(await loadImage(original.contents),0,0,900,600)
  page.drawImage(await doc.embedPng(c.toBuffer('image/png')),{x:0,y:0,width:540,height:360})
  return Buffer.from(await doc.save())
}
// Independently parse text, vector operator types, page boxes and hyperlinks.
async function structure(bytes){
  const task=getDocument({data:new Uint8Array(bytes),stopAtErrors:true,isEvalSupported:false,verbosity:0,useSystemFonts:true})
  try{
    const pdf=await task.promise,summary=[]
    for(let i=1;i<=pdf.numPages;i++){
      const p=await pdf.getPage(i)
      const strings=(await p.getTextContent()).items.map(x=>x.str).filter(Boolean)
      const annotations=(await p.getAnnotations()).map(a=>[a.subtype,a.url,a.dest])
      const ops=(await p.getOperatorList()).fnArray
      summary.push({box:p.view,rotate:p.rotate,strings,annotations,ops})
    }
    return summary
  }finally{await task.destroy()}
}

const expected=await structure(sample)
assert.equal(expected.length,2)
assert.ok(expected[0].strings.includes('Alpine Lake'))
assert.equal(expected[0].annotations[0][0],'Link')
const bundle=async contents=>(await build({stdin:{contents,resolveDir:process.cwd()},write:false,
  format:'iife',platform:'browser',bundle:true,minify:true,target:['chrome102','safari16.4']})).outputFiles[0].text
const js=await bundle("import {compressPDF} from './src/pdf-compress.mjs'; window.compressPDF=compressPDF")
const worker=gzipSync(await bundle("import './src/pdf-compress.worker.mjs'"))
const engine=wk?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
const stats=[],bugs=[]
try{
  const page=await engine.newPage({offline:true})
  page.on('pageerror',e=>bugs.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))bugs.push(r.url())})
  await page.setContent('<script id="data-pdfcompress" type="application/octet-stream">'+worker.toString('base64')+'</script>')
  await page.addScriptTag({content:js})
  async function attempt(bytes,mode,options={}){
    const response=await page.evaluate(async ({raw,mode,options})=>{
      const file=new File([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],'山景.pdf',{type:'application/pdf'})
      const ctrl=new AbortController()
      const events=[]
      const worker=window.Worker
      if(options.main)window.Worker=undefined
      if(options.cancel===0)ctrl.abort()
      try{
        const r=await window.compressPDF(file,{pdfCompression:mode,pixelLimit:options.limit||6000000},ctrl.signal,(label,v)=>{
          events.push([label,v])
          if(options.cancel&&v>=options.cancel)ctrl.abort()
        })
        const result=await new Promise((resolve,reject)=>{
          const reader=new FileReader()
          reader.onload=()=>resolve(reader.result.split(',')[1])
          reader.onerror=()=>reject(reader.error)
          reader.readAsDataURL(r.blob)
        })
        return {...r,blob:result,events,same:r.blob===file}
      }catch(e){return {error:e.name+': '+e.message,events}}
      finally{window.Worker=worker}
    },{raw:Buffer.from(bytes).toString('base64'),mode,options})
    if(response.error)return response
    response.blob=Buffer.from(response.blob,'base64')
    return response
  }
  async function run(label,input,mode,options={}){
    const r=await attempt(input,mode,options)
    assert.ok(!r.error,label+' '+r.error)
    assert.ok(r.blob.length>0&&r.blob.length<=input.length)
    assert.equal(r.saving,Math.floor((1-r.blob.length/input.length)*100))
    assert.equal(r.events.at(-1)[1],1)
    assert.ok(r.events.every(([title,v],i,arr)=>title&&v>=(arr[i-1]?.[1]||0)&&v<=1))
    const stat={case:label,bytes:input.length,output:r.blob.length,pages:r.pages,saving:r.saving,notice:r.notice}
    stats.push(stat)
    write(out+'/'+label+'.pdf',r.blob)
    return r
  }
  async function reject(label,input,expected,options={}){
    const r=await attempt(input,options.mode||'balanced',options)
    assert.match(r.error||'',expected,label+': '+r.error)
    assert.equal(r.blob,undefined)
  }
  const result={}
  for(const mode of ['lossless','balanced','small']){
    const r=await run('photo-'+mode,sample,mode)
    const img=await firstImage(r.blob)
    const jpeg=await loadImage(Buffer.from(img.contents))
    assert.equal(jpeg.width,{lossless:2400,balanced:2048,small:1280}[mode])
    assert.equal(jpeg.height,Math.round(jpeg.width*2/3))
    assert.deepEqual(await structure(r.blob),expected)
    if(mode==='lossless')assert.ok(Buffer.from(img.contents).equals(original.contents))
    result[mode]=r.blob.length
    if(mode==='lossless'){
      const again=await run('no-savings',r.blob,'lossless')
      assert.ok(again.same&&r.blob.equals(again.blob))
      assert.match(again.notice,/保留原件/)
    }
  }
  assert.ok(result.small<result.balanced&&result.balanced<result.lossless)
  const unwrapped=await run('ascii85-lossless',scan,'lossless')
  assert.ok(read('test/fixtures/photo.jpg').equals((await firstImage(unwrapped.blob)).contents))
  assert.deepEqual(await structure(unwrapped.blob),await structure(scan))
  const zh=await run('chinese',text,'balanced')
  assert.deepEqual(await structure(zh.blob),await structure(text))
  const fallback=await run('main-thread',sample,undefined,{main:true})
  assert.equal((await firstImage(fallback.blob)).dict.lookup(N('Width')).asNumber(),2048)
  const limited=await run('pixel-limit',sample,'small',{limit:500000})
  assert.ok(Buffer.from((await firstImage(limited.blob)).contents).equals(original.contents))
  assert.match(limited.notice,/内存/)
  const flate=await makeFlate()
  const raw=await firstImage(flate)
  assert.equal(raw.dict.lookup(N('Filter')).decodeText(),'FlateDecode')
  const lossless=await run('flate-lossless',flate,'lossless')
  assert.ok(Buffer.from((await firstImage(lossless.blob)).contents).equals(raw.contents))
  const converted=await run('flate-balanced',flate,'balanced')
  assert.equal((await firstImage(converted.blob)).dict.lookup(N('Filter')).decodeText(),'DCTDecode')
  assert.deepEqual(await structure(converted.blob),await structure(flate))
  for(const key of ['ColorSpace','Mask']){
    const source=await change(sample,(doc,image)=>{
      const value=key==='ColorSpace'?doc.context.obj(['CalRGB',doc.context.obj({WhitePoint:[1,1,1]})]):doc.context.obj([0,0,0,0,0,0])
      image.dict.set(N(key),value)
    })
    const kept=await run('protected-'+key,source,'small')
    assert.ok(Buffer.from((await firstImage(kept.blob)).contents).equals(original.contents))
  }
  await reject('broken',read('test/fixtures/坏文件.pdf'),/不完整|损坏/)
  await reject('password',read('test/fixtures/password.pdf'),/密码|加密/)
  await reject('truncated',sample.subarray(0,-15),/损坏/)
  await reject('form',await change(text,d=>d.getForm().createTextField('name')),/表单/)
  await reject('signature',await change(text,d=>d.context.register(d.context.obj({Type:'Sig',ByteRange:[0,32,64,320]}))),/签名/)
  await reject('damaged scan',await change(scan,(_,image)=>{image.contents[14]=127}),/损坏/)
  await reject('oversized flate',await change(flate,(_,img)=>img.dict.set(N('Width'),PDFNumber.of(500))),/过大|损坏/)
  await reject('damaged flate',await change(flate,(_,img)=>{img.contents[img.contents.length-1]^=1}),/损坏/)
  await reject('lossless JPEG check',await change(sample,(_,img)=>{img.contents[img.contents.length-1]=1}),/不完整|损坏/,{mode:'lossless'})
  await reject('lossless Flate check',await change(flate,(_,img)=>{img.contents[img.contents.length-1]^=1}),/损坏/,{mode:'lossless'})
  await reject('cancelled',sample,/AbortError/,{cancel:0})
  await reject('worker cancelled',sample,/AbortError/,{cancel:.20})
  await reject('main cancelled',sample,/AbortError/,{main:true,cancel:.20})
  assert.deepEqual(bugs,[])
  write(out+'/report.json',JSON.stringify(stats,null,2))
  console.table(stats.map(({notice,...rest})=>rest))
  console.log('Passed '+(wk?'WebKit':'Chrome')+' PDF compression, structure, content, invalid-file, cancellation and offline checks')
}finally{await engine.close()}
