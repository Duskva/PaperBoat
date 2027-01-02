import { asset, scriptURL, workerJob } from './resources.mjs'
import { ext, imageSize, MIME, namedAbort, check, MB } from './core.mjs'
import { PDFDocument } from 'pdf-lib'
import { photoSize, MAX_SOURCE_PIXELS } from './photo-metadata.mjs'
import { processScan } from './scan.mjs'
import { SearchLayer } from './search-layer.mjs'

// FileReader can stop a large disk/content-provider read in progress. Keep
// arrayBuffer() for tiny blobs and inputs without a browser Blob prototype.
export async function readBinary(blob,signal) {
  check(signal)
  if(!signal||blob.size<MB||typeof FileReader!=='function'||!(blob instanceof Blob)){
    const bytes=await blob.arrayBuffer()
    check(signal)
    return bytes
  }
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    const finish=error=>{
      signal.removeEventListener('abort',abort)
      reader.onload=reader.onerror=reader.onabort=null
      if(error)reject(error)
      else resolve(reader.result)
    }
    const abort=()=>reader.abort()
    reader.onload=()=>finish(signal.aborted?namedAbort():null)
    reader.onerror=()=>finish(reader.error||Error('文件读取失败，请重新选择。'))
    reader.onabort=()=>finish(namedAbort())
    signal.addEventListener('abort',abort,{once:true})
    try{reader.readAsArrayBuffer(blob)}catch(e){finish(e)}
  })
}

// Native bitmap decoders and toBlob cannot be stopped. Release their owner
// immediately and dispose of any bitmap delivered after cancellation.
function waitForImage(work,signal,discard){
  if(!signal)return work
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(namedAbort())
    if(signal.aborted)abort()
    else signal.addEventListener('abort',abort,{once:true})
    work.then(value=>{
      signal.removeEventListener('abort',abort)
      if(signal.aborted)discard?.(value)
      else resolve(value)
    },error=>{signal.removeEventListener('abort',abort);reject(error)})
  })
}

export function canvas(w,h,white=false) {
  const c=document.createElement('canvas')
  try{
    c.width=w; c.height=h
    const ctx=c.getContext('2d',{alpha:!white,willReadFrequently:true})
    if(!ctx) throw Error('设备无法创建这么大的图片，请降低清晰度。')
    ctx.fillStyle='#22a4b7';ctx.fillRect(0,0,1,1)
    const pixel=ctx.getImageData(0,0,1,1).data
    if(Math.abs(pixel[0]-34)>4||Math.abs(pixel[1]-164)>4)
      throw Error('当前图形组件未能正常绘制。请重启应用或更新浏览器后重试。')
    ctx.clearRect(0,0,1,1)
    if(white){ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h)}
    return c
  }catch(e){dropCanvas(c);throw e}
}
export function dropCanvas(c) { if(c){ c.width=1;c.height=1 } }

// A WebView may refuse a surface below its nominal device limit. Reduce only
// the drawing resolution, never the PDF's physical dimensions or crop box.
export function fitCanvas(w,h,white,signal) {
  for(const scale of [1,.75,.5]){
    check(signal)
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale))
    try{return {surface:canvas(width,height,white),scale}}
    catch(e){
      check(signal)
      if(scale===.5 || (width*height<1000000&&Math.max(width,height)<=4096))throw e
    }
  }
}
function photoDimensions(w,h,edge,limit){
  const dims=imageSize(w,h,edge,limit)
  // Rounding both axes upward can otherwise cross a device's hard ceiling.
  if(dims[0]*dims[1]>limit){
    const axis=dims[0]>=dims[1]?0:1
    dims[axis]=Math.max(1,Math.floor(limit/dims[1-axis]))
  }
  return dims
}

function validatePixels(w,h) {
  if(!(w>0 && h>0))throw Error('图片尺寸无效。')
  if(w*h>MAX_SOURCE_PIXELS)throw Error('图片过大，请换用 8000 万像素以内的照片。')
}

// Read the header first so large phone photos can be requested at output size.
// The browser may still need a full-size decoder buffer. No full-size drawing
// surface is created here, even when the resize options are unavailable.
async function decode(file,edge,pixelLimit,signal) {
  check(signal)
  const size=await photoSize(file)
  check(signal)
  if(size) {
    const [w,h]=size
    validatePixels(w,h)
    const [width,height]=photoDimensions(w,h,edge,pixelLimit)
    if ((width!==w || height!==h) && typeof createImageBitmap==='function') {
      let bmp
      try {
        bmp=await waitForImage(createImageBitmap(file,{imageOrientation:'from-image',resizeWidth:width,
          resizeHeight:height,resizeQuality:'high'}),signal,b=>b.close())
      }catch{ /* Try the system image element on unsupported engines. */ }
      if(bmp && !signal?.aborted && bmp.width===width && bmp.height===height) {
        return {image:bmp,w,h,dispose:()=>bmp.close()}
      }
      bmp?.close()
      check(signal)
    }
  }
  const url=URL.createObjectURL(file)
  const img=new Image()
  const dispose=()=>{img.onload=img.onerror=null;img.removeAttribute('src');URL.revokeObjectURL(url)}
  let cancel
  try{
    await new Promise((resolve,reject)=>{
      img.onload=()=>resolve(img)
      img.onerror=()=>reject(Error())
      cancel=()=>reject(namedAbort())
      signal?.addEventListener('abort',cancel,{once:true})
      img.src=url
    })
    check(signal)
    validatePixels(img.naturalWidth,img.naturalHeight)
    return {image:img,w:img.naturalWidth,h:img.naturalHeight,dispose}
  }catch(e){
    dispose()
    check(signal)
    if(e.message) throw e
    if(!['heic','heif','avif'].includes(ext(file.name))) throw Error('无法打开这张图片。请确认文件未损坏，或换一种格式。')
    return await workerJob('heif',{bytes:new Uint8Array(await readBinary(file,signal)),edge,pixelLimit},signal)
  }finally{signal?.removeEventListener('abort',cancel)}
}

export async function photoCanvas(file,edge,white,signal,pixelLimit=16000000) {
  pixelLimit=Math.max(1, Math.min(16000000,Number(pixelLimit)||16000000))
  const decoded=await decode(file,edge,pixelLimit,signal)
  let c
  try {
    check(signal)
    const [w,h]=decoded.rgba?[decoded.width,decoded.height]:photoDimensions(decoded.w,decoded.h,edge,pixelLimit)
    c=decoded.rgba?canvas(w,h):fitCanvas(w,h,white,signal).surface
    const ctx=c.getContext('2d')
    if(decoded.rgba) {
      ctx.putImageData(new ImageData(decoded.rgba,w,h),0,0)
      if(white) {
        ctx.globalCompositeOperation='destination-over'
        ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h)
        ctx.globalCompositeOperation='source-over'
      }
    } else {
      ctx.imageSmoothingEnabled=true
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(decoded.image,0,0,c.width,c.height)
    }
    check(signal)
    c.wasLimited=c.width!==decoded.w || c.height!==decoded.h
    return c
  }catch(e){dropCanvas(c);throw e}
  finally{decoded.dispose?.()}
}

let nativeWebP
export async function encode(c,type='jpg',q=92,signal) {
  check(signal)
  if(type==='webp' && nativeWebP===undefined){
    // Engines without WebP export silently encode PNG. Avoid that full-size
    // intermediate on every quality trial by probing on a single pixel.
    const p=document.createElement('canvas')
    p.width=1;p.height=1
    nativeWebP=p.toDataURL('image/webp').startsWith('data:image/webp')
  }
  const b=type==='webp'&&!nativeWebP?null:await waitForImage(new Promise(resolve=>c.toBlob(resolve,MIME[type],q/100)),signal)
  check(signal)
  if(b?.size && b.type===MIME[type]) return b
  if(type==='webp'){
    const wasm=await asset('webpwasm')
    check(signal)
    const r=await workerJob('webp',{img:c.getContext('2d').getImageData(0,0,c.width,c.height),wasm,quality:q},signal)
    return new Blob([r.bytes],{type:MIME.webp})
  }
  throw Error('生成图片失败，请调低像素尺寸后再试。')
}

function smallerCanvas(src,longEdge) {
  const [w,h]=imageSize(src.width,src.height,longEdge)
  const out=canvas(w,h)
  try {
    const ctx=out.getContext('2d')
    ctx.imageSmoothingEnabled=true
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(src,0,0,w,h)
    return out
  }catch(e){dropCanvas(out);throw e}
}

export async function convertPhoto(file,opt,signal,progress) {
  const target=opt.imgType, targetKB=Number(opt.targetKB??0)
  if(!Number.isInteger(targetKB)||targetKB<0||targetKB>81920)throw Error('目标大小请填写 1 至 81920 之间的整数，单位为 KB。')
  if(targetKB && !['jpg','webp'].includes(target))throw Error('按大小压缩请选择 JPG 或 WebP。')
  const maxBytes=targetKB*1024
  const maxQuality=Math.min(100,Math.max(1,Math.round(opt.quality??92)))
  let c=await photoCanvas(file,opt.edge,target==='jpg',signal,opt.pixelLimit)
  const wasLimited=c.wasLimited
  let trial=0,reduced=false
  const encodeAt=async q=>{
    check(signal)
    if(maxBytes)progress?.('调整图片至 '+targetKB+' KB 以内',.34+.58*(1-.78**trial++))
    return encode(c,target,q,signal)
  }
  try{
    let quality=maxQuality,blob=await encodeAt(quality)
    if(maxBytes && blob.size>maxBytes) {
      // Keep the original dimensions whenever possible. Only the best
      // *measured* candidate that fits can be returned, even on encoders
      // that produce slightly non-monotonic file sizes.
      let floor=Math.min(35,maxQuality)
      if(floor!==quality)blob=await encodeAt(floor)
      while(blob.size>maxBytes) {
        check(signal)
        const edge=Math.max(c.width,c.height)
        if(edge<=64) {
          floor=1
          blob=await encodeAt(floor)
          break
        }
        const scale=Math.min(.84,Math.sqrt(maxBytes/blob.size)*.97)
        const next=smallerCanvas(c,Math.max(64,Math.floor(edge*scale)))
        dropCanvas(c)
        c=next;reduced=true
        blob=await encodeAt(floor)
      }
      if(blob.size>maxBytes)throw Error('无法压到 '+targetKB+' KB 以内，请提高目标大小'+(target==='webp'?'或改用 JPG。':'。'))
      quality=floor
      let high=reduced?maxQuality:maxQuality-1
      while(quality<high && blob.size<maxBytes*.985) {
        const q=Math.ceil((quality+high)/2)
        const candidate=await encodeAt(q)
        if(candidate.size<=maxBytes){quality=q;blob=candidate}
        else high=q-1
      }
    }
    check(signal)
    const {width,height}=c
    const notice=reduced?'为达到目标大小，已等比例缩小图片。':wasLimited?'已按尺寸设置或设备上限等比例缩小。':''
    return {blob,width,height,quality,details:width+' × '+height+' px'+(maxBytes?' · 质量 '+quality+'%':''),notice}
  }finally{dropCanvas(c)}
}

export async function imagePDF(files,opt,signal,progress) {
  const ocr=opt.searchable?new Recognizer(opt.scanLang,signal):null
  try{return await composeImages(files,opt,signal,progress,ocr)}
  finally{ocr?.close()}
}

async function composeImages(files,opt,signal,progress,ocr) {
  const pdf=await PDFDocument.create()
  pdf.setCreator('纸舟')
  const search=ocr?new SearchLayer(pdf):null
  let total=0,limited=false
  const scan=opt.scanCrop||opt.scanClean
  const pixelLimit=scan?Math.min(4200000,opt.pixelLimit||16000000):opt.pixelLimit
  const edge=scan?Math.min(2800,opt.edge||2800):opt.edge
  const notes=new Map()
  let cropped=0,enhanced=0
  for(let i=0;i<files.length;i++){
    const file=files[i]
    check(signal)
    progress('排版第 '+(i+1)+' / '+files.length+' 张图片',i/files.length*.88)
    let c=await photoCanvas(file,edge,true,signal,pixelLimit)
    try {
      if(c.wasLimited) limited=true
      if(scan){
        progress('扫描第 '+(i+1)+' / '+files.length+' 张图片',(i+.35)/files.length*.88)
        const processed=await processScan(c,opt,signal)
        if(processed.canvas!==c){dropCanvas(c);c=processed.canvas}
        if(processed.cropped)cropped++
        if(processed.enhanced)enhanced++
        if(processed.notice){
          if(!notes.has(processed.notice))notes.set(processed.notice,[])
          notes.get(processed.notice).push(i+1)
        }
        check(signal)
      }
      const png=ext(file.name)==='png' && opt.quality>=90 && c.width*c.height<=5000000 && files.length<10
      const encoded=await encode(c,png?'png':'jpg',opt.quality,signal)
      total+=encoded.size
      if(total>128*MB) throw Error('图片合并后体积过大，请降低质量或减少数量。')
      let pw=c.width*.75, ph=c.height*.75
      let lines
      if(search){
        // Encode the visible image first. Only the separate recognition
        // raster is reduced, so enabling search never changes print quality.
        const [ow,oh]=photoDimensions(c.width,c.height,2650,Math.min(4200000,pixelLimit||16000000))
        if(ow!==c.width||oh!==c.height){
          const original=c
          c=fitCanvas(ow,oh,true,signal).surface
          try{
            const ctx=c.getContext('2d')
            ctx.imageSmoothingQuality='high'
            ctx.drawImage(original,0,0,c.width,c.height)
          }finally{dropCanvas(original)}
        }
        const report=value=>progress('识别第 '+(i+1)+' / '+files.length+' 张图片',(i+.4+.56*value)/files.length*.88)
        report(0)
        lines=await search.read(ocr,c,report,()=>{dropCanvas(c);c=null})
        check(signal)
      }
      dropCanvas(c);c=null
      const raw=await readBinary(encoded,signal)
      const img=png?await pdf.embedPng(raw):await pdf.embedJpg(raw)
      check(signal)
      const m=Number(opt.margin||0)*72/25.4
      if(opt.paper!=='auto'){
        const horizontal=opt.paper==='landscape'||(opt.paper==='a4'&&pw>ph)
        ;[pw,ph]=horizontal?[841.89,595.28]:[595.28,841.89]
      }else { pw+=m*2;ph+=m*2 }
      const scale=Math.min((pw-m*2)/img.width,(ph-m*2)/img.height)
      const w=img.width*scale,h=img.height*scale
      const page=pdf.addPage([pw,ph])
      const box={x:(pw-w)/2,y:(ph-h)/2,width:w,height:h}
      page.drawImage(img,box)
      search?.draw(page,box,lines)
      await pdf.flush()
    }finally{dropCanvas(c)}
  }
  check(signal)
  progress('写入 PDF',.92)
  const messages=[]
  if(search){
    if(search.pages)messages.push('已为 '+search.pages+' 页添加可搜索文字，识别结果请核对。')
    if(search.pages<files.length)messages.push('有 '+(files.length-search.pages)+' 页未识别到文字，已保留图片。')
  }
  if(cropped)messages.push('已自动裁切 '+cropped+' 页。')
  if(enhanced)messages.push('已增强 '+enhanced+' 页。')
  for(const [note,numbers] of notes) {
    const prefix=files.length===1?'':numbers.length===files.length?'全部页面':numbers.length>6?'其中 '+numbers.length+' 页':'第 '+numbers.join('、')+' 页'
    messages.push(prefix+note)
  }
  if(limited)messages.push(scan?'扫描前已等比例缩小大图。':'超大图片已等比例缩小。')
  check(signal)
  const data=await pdf.save()
  check(signal)
  return {blob:new Blob([data],{type:MIME.pdf}),pages:files.length,cropped,enhanced,notice:messages.join('')}
}

// OCR runs in a dedicated, disposable worker. Both models arrive as local bytes.
export class Recognizer {
  constructor(lang,signal){
    this.lang=lang;this.signal=signal;this.seq=0
    this.stop=()=>this.close()
  }
  async send(action,payload,transfer=[]) {
    check(this.signal)
    return new Promise((resolve,reject)=>{
      const jobId='rec'+this.seq++
      const finish=(e,data)=>{
        clearTimeout(timer);this.rejectActive=null
        if(this.engine)this.engine.onerror=this.engine.onmessage=null
        if(e) reject(e);else resolve(data)
      }
      const timer=setTimeout(()=>finish(Error('timeout')),action==='recognize'?180000:50000)
      this.rejectActive=()=>finish(namedAbort())
      this.engine.onerror=e=>finish(Error(e.message))
      this.engine.onmessage=({data:m})=>{
        if (m.jobId!==jobId) return
        if(m.status==='progress') {
          if(m.data.status==='recognizing text') this.cb?.(m.data.progress)
        }else if(m.status==='reject') finish(Error(String(m.data).slice(0,180)))
        else if(m.status==='resolve') finish(null,m.data)
      }
      try{ this.engine.postMessage({action,jobId,workerId:'local-ocr',payload},transfer) }
      catch(e){finish(e)}
    })
  }
  async init(){
    check(this.signal)
    if(this.engine) return
    const names=this.lang==='eng'?['eng']:this.lang==='chi'?['chi_sim']:['chi_sim','eng']
    const langs=await Promise.all(names.map(async code=>({code,data:await asset(code==='eng'?'eng':'chi')})))
    const url=await scriptURL('recognizer')
    check(this.signal)
    this.engine=new Worker(url)
    this.signal?.addEventListener('abort',this.stop,{once:true})
    // Pass the binary data to loadLanguage, and only names to initialize.
    // The stock 6.0.1 wrapper passes the full byte array as a language name.
    await this.send('load',{options:{logging:false,lstmOnly:true}})
    await this.send('loadLanguage',{langs,options:{cacheMethod:'none',lstmOnly:true,gzip:true}},langs.map(l=>l.data.buffer))
    await this.send('initialize',{langs:names.join('+'),oem:1,config:{}})
    await this.send('setParameters',{params:{preserve_interword_spaces:'1',user_defined_dpi:'220'}})
  }
  async read(c,cb,onEncoded) {
    const result=await this.recognize(c,cb,onEncoded,{text:true})
    return result.text.replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff，。、“”！？：；])/gu,'$1').trim()
  }
  async recognize(c,cb,onEncoded,output,options={}) {
    this.cb=cb
    try{
      check(this.signal)
      const b=await encode(c,'png',100,this.signal)
      // Let the owner release the raster before loading the language models.
      onEncoded?.()
      await this.init()
      const image=new Uint8Array(await readBinary(b,this.signal))
      return await this.send('recognize',{image,options,output},[image.buffer])
    }catch(e){
      check(this.signal)
      console.error('ocr',String(e))
      throw Error('文字识别未能完成。请使用清晰的正面图片，或更新系统浏览器。')
    }
  }
  close(){ this.signal?.removeEventListener('abort',this.stop);this.rejectActive?.();this.engine?.terminate();this.engine=null;this.cb=null }
}
