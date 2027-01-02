/** Isolated image regression suite. No build/ or release/ outputs are modified. */
import {build} from 'esbuild'
import {readFileSync as read} from 'node:fs'
import {resolve} from 'node:path'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const bundle=async src=>(await build({stdin:{contents:src,resolveDir:process.cwd()},write:false,
  format:'iife',platform:'browser',bundle:true,minify:true,target:['chrome102','safari16.4'],
  logOverride:{'empty-import-meta':'silent'}})).outputFiles[0].text
const js=await bundle("import * as photos from './src/images.mjs'; import {photoSize} from './src/photo-metadata.mjs'; import {PDFDocument} from 'pdf-lib'; window.qa={...photos,photoSize,PDFDocument}")
const resources={
  heif:gzipSync(read('node_modules/libheif-js/libheif-wasm/libheif-bundle.js','utf8')+'\n;\n'+read('src/photo.worker.mjs','utf8')),
  webp:gzipSync(await bundle("import './src/webp.worker.mjs'")),
  webpwasm:read('node_modules/@jsquash/webp/codec/enc/webp_enc.wasm'),
}
const engine=wk?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
const bugs=[]
try {
  const page=await engine.newPage({offline:true})
  page.on('pageerror',e=>bugs.push(e.message))
  page.on('request',req=>{if(/^https?:/i.test(req.url()))bugs.push('External request')})
  await page.setContent('<meta charset="UTF-8">'+Object.entries(resources).map(([k,v])=>'<script id="data-'+k+'" type="application/octet-stream">'+v.toString('base64')+'</script>').join(''))
  await page.addScriptTag({content:js})
  if(process.argv.includes('--large')){
    const {createCanvas}=await import('@napi-rs/canvas')
    const synthetic=createCanvas(6000,4000)
    const box=synthetic.getContext('2d')
    box.fillStyle='#e11';box.fillRect(0,0,3000,4000)
    box.fillStyle='#11e';box.fillRect(3000,0,3000,4000)
    const raw=synthetic.toBuffer('image/jpeg',90).toString('base64')
    synthetic.width=1;synthetic.height=1
    const large=await page.evaluate(async data=>{
      const input=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'24mp.jpg',{type:'image/jpeg'})
      const requested=[],canvases=[]
      const originalBitmap=window.createImageBitmap
      const create=document.createElement
      try{
        window.createImageBitmap=(file,opts)=>{
          requested.push([opts.resizeWidth,opts.resizeHeight])
          return originalBitmap.call(window,file,opts)
        }
        document.createElement=function(tag,...args){
          const node=create.call(this,tag,...args)
          if(tag==='canvas')canvases.push(node)
          return node
        }
        const out=await qa.photoCanvas(input,1200,true,new AbortController().signal)
        const ctx=out.getContext('2d')
        const left=ctx.getImageData(30,30,1,1).data[0]
        const right=ctx.getImageData(1000,30,1,1).data[2]
        const summary={requested,canvases:canvases.map(c=>[c.width,c.height]),colors:left>210&&right>210}
        qa.dropCanvas(out)
        return summary
      }finally{window.createImageBitmap=originalBitmap;document.createElement=create}
    },raw)
    assert.deepEqual(large,{requested:[[1200,800]],canvases:[[1200,800]],colors:true})
    console.log('24 MP requested at target size, one 1200 × 800 drawing surface')
  }
  const results=await page.evaluate(async raw=>{
    const {canvas,dropCanvas,photoSize,photoCanvas,convertPhoto,encode,imagePDF,PDFDocument}=window.qa
    const signal=new AbortController().signal, summary={}
    const assert=(expr,label)=>{if(!expr)throw Error(label)}
    function same(actual,expected,label){
      assert(JSON.stringify(actual)===JSON.stringify(expected),label+': '+JSON.stringify(actual)+' / '+JSON.stringify(expected))
    }
    const file=(blob,name)=>new File([blob],name,{type:blob.type})
    const pixel=(c,x,y)=>c.getContext('2d').getImageData(x,y,1,1).data
    const size=c=>[c.width,c.height]
    const img=canvas(1024,512)
    const ctx=img.getContext('2d')
    ctx.fillStyle='red';ctx.fillRect(0,0,512,512)
    const transparent=file(await encode(img,'png',100,signal),'透明.png')
    const alpha=await convertPhoto(transparent,{imgType:'png',edge:160},signal)
    same([alpha.width,alpha.height],[160,80],'PNG dimensions')
    let out=await photoCanvas(file(alpha.blob,'result.png'),0,false,signal)
    assert(pixel(out,130,25)[3]===0 && pixel(out,15,30)[0]>235,'PNG transparency')
    dropCanvas(out)
    const white=await convertPhoto(transparent,{imgType:'jpg',edge:160,quality:90},signal)
    out=await photoCanvas(file(white.blob,'white.jpg'),0,false,signal)
    assert(pixel(out,130,25)[1]>248,'JPEG matte')
    dropCanvas(out)
    const web=await convertPhoto(transparent,{imgType:'webp',edge:256,quality:82,targetKB:10},signal)
    same(web.blob.type,'image/webp','WebP MIME')
    same(await photoSize(file(web.blob,'white.webp')),[256,128],'WebP header')
    out=await photoCanvas(file(web.blob,'transparent.webp'),128,false,signal)
    assert(pixel(out,100,25)[3]===0 && pixel(out,10,12)[0]>220,'WebP transparency')
    dropCanvas(out)
    summary.alpha='PNG, WebP and JPEG matte'
    ctx.fillStyle='blue';ctx.fillRect(512,0,512,512)
    const jpg=await encode(img,'jpg',96,signal)
    dropCanvas(img)
    const tag=Uint8Array.from([255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0])
    const exif=new File([jpg.slice(0,2),tag,jpg.slice(2)],'旋转.jpg',{type:'image/jpeg'})
    same(await photoSize(exif),[512,1024],'JPEG EXIF header')
    const original=window.createImageBitmap
    const requested=[]
    try{
      for(const supported of [true,false]){
        window.createImageBitmap=(b,o)=>{
          if(!supported)throw Error('Simulate an older image decoder')
          requested.push([o.resizeWidth,o.resizeHeight])
          return original.call(window,b,o)
        }
        out=await photoCanvas(exif,300,false,signal)
        same(size(out),[150,300],'EXIF displayed size')
        assert(pixel(out,120,20)[0]>225 && pixel(out,30,280)[2]>225,'EXIF rotation')
        dropCanvas(out)
      }
    }finally{window.createImageBitmap=original}
    same(requested,[[150,300]],'requested decode size')
    summary.orientation='JPEG orientation 6, bitmap and fallback'
    out=await photoCanvas(exif,0,false,signal,32768)
    same(size(out),[128,256],'adaptive pixel limit')
    dropCanvas(out)
    const heif=new File([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],'样例.heic',{type:'image/heic'})
    for(const edge of [0,540]){
      out=await photoCanvas(heif,edge,true,signal)
      same(size(out),edge?[540,195]:[1350,488],'HEIC dimensions')
      const data=out.getContext('2d').getImageData(0,0,out.width,out.height).data
      let ink=0
      for(let i=0;i<data.length;i+=4)if(data[i]<150)ink++
      assert(ink>400 && ink<out.width*out.height*.4,'HEIC text')
      dropCanvas(out)
    }
    summary.heic='full + reduced'
    const noise=canvas(1600,1200)
    const g=noise.getContext('2d'), pixels=g.createImageData(noise.width,noise.height)
    let state=1982
    for(let n=0;n<pixels.data.length;n+=4){
      state=(Math.imul(1664525,state)+1013904223)>>>0
      pixels.data[n]=state>>>24;pixels.data[n+1]=state>>>16&255;pixels.data[n+2]=state>>>8&255; pixels.data[n+3]=255
    }
    g.putImageData(pixels,0,0)
    const photo=file(await encode(noise,'jpg',96,signal),'照片.jpg')
    dropCanvas(noise)
    const options={imgType:'jpg',quality:84,edge:1280}
    for(const kb of [0,600,80,8]){
      const measured=await convertPhoto(photo,{...options,targetKB:kb},signal)
      assert(!kb||measured.blob.size<=kb*1024,'exceeded KB target')
      assert(measured.quality<=84 && measured.blob.size>0,'quality bound')
      assert(measured.width<=1280 && measured.width/measured.height>1.32,'aspect ratio')
      if(!kb)same([measured.width,measured.height],[1280,960],'uncapped')
      summary['jpg-'+kb]=[measured.blob.size,measured.width,measured.height,measured.quality]
    }
    const webBound=await convertPhoto(photo,{imgType:'webp',quality:84,edge:320,targetKB:8},signal)
    assert(webBound.blob.size<=8*1024 && webBound.blob.type==='image/webp','WebP KB limit')
    summary.webp8=[webBound.blob.size,webBound.width,webBound.height,webBound.quality]
    const failure=async (job,pattern)=>{
      let message=''
      try{await job()}catch(e){message=e.name+': '+e.message}
      assert(pattern.test(message),'wrong diagnostic '+message)
    }
    await failure(()=>convertPhoto(photo,{...options,targetKB:-5},signal),/目标大小/)
    await failure(()=>convertPhoto(photo,{...options,targetKB:'abc'},signal),/目标大小/)
    await failure(()=>convertPhoto(new File(['x'],'bad.jpg'),options,signal),/无法打开/)
    const cancel=new AbortController()
    await failure(()=>convertPhoto(photo,{...options,targetKB:30},cancel.signal,()=>cancel.abort()),/AbortError/)
    const toBlob=HTMLCanvasElement.prototype.toBlob
    try {
      HTMLCanvasElement.prototype.toBlob=function(cb,type){cb(new Blob([new Uint8Array(2048)],{type}))}
      await failure(()=>convertPhoto(exif,{...options,targetKB:1},signal),/无法压到/)
    }finally{HTMLCanvasElement.prototype.toBlob=toBlob}
    summary.safety='invalid, corrupt, cancel, impossible cap'
    const pdf=await imagePDF([transparent,exif],{paper:'a4',quality:85,margin:5,scanCrop:true,scanClean:true},signal,()=>{})
    const parsed=await PDFDocument.load(await pdf.blob.arrayBuffer())
    same(parsed.getPageCount(),2,'scan pdf')
    assert(pdf.notice.includes('保留'),'scan fallback')
    summary.scanner=pdf.notice
    return summary
  },read('test/fixtures/photo.heic').toString('base64'))
  console.log(wk?'WebKit':'Chrome',JSON.stringify(results))
  assert.deepEqual(bugs,[])
}finally{await engine.close()}
