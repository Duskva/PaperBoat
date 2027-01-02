import {check,fmt,MB,MIME,outName} from './core.mjs'
import {workerJob} from './resources.mjs'
import {readBinary} from './images.mjs'
import {repack} from './pdf-compress-core.mjs'

export async function compressPDF(file,opt={},signal,progress=()=>{}){
  check(signal)
  if(!file.size||file.size>80*MB)throw Error('请选择有效的 PDF 文件，单份不超过 80 MB。')
  const mode=opt.pdfCompression||'balanced'
  if(!['lossless','balanced','small'].includes(mode))throw Error('请选择 PDF 压缩方式。')
  const pixelLimit=Math.min(16000000,Math.max(1,Number(opt.pixelLimit)||16000000))
  progress('检查 PDF 文件',.02)
  const bytes=new Uint8Array(await readBinary(file,signal))
  check(signal)
  // Worker ownership of the buffer makes cancellation immediate, even while
  // pdf-lib is parsing a large stream or serializing the final document.
  let result
  if(typeof Worker!=='undefined'){
    result=await workerJob('pdfcompress',{bytes,mode,pixelLimit},signal,progress)
    check(signal)
  }
  if(!result||result.fallback){
    // Older Safari workers cannot export a JPEG. Keep support via HTML canvas.
    result=await repack(result?.bytes||bytes,mode,pixelLimit,signal,progress)
  }
  check(signal)
  const {pages,changed,unwrapped,limited}=result
  const smaller=result.bytes?.length>0 && result.bytes.length<file.size
  const blob=smaller?new Blob([result.bytes],{type:MIME.pdf}):file
  const saving=smaller?Math.floor((1-blob.size/file.size)*100):0
  const name=outName(file.name,smaller?'-压缩':'-原件','pdf')
  const details=pages+' 页 · '+fmt(file.size)+' → '+fmt(blob.size)
  const notes=[]
  if(!smaller)notes.push('未能进一步减小文件，已保留原件。')
  else if(changed)notes.push('已压缩 '+changed+' 张图片，请预览核对细节。')
  else notes.push(unwrapped?'已移除图片外层编码，未降低画质。':'已无损整理文档结构。')
  if(limited)notes.push('受内存或图像组件限制，已保留 '+limited+' 张图片的原画质。')
  progress('压缩检查完成',1)
  check(signal)
  return {name,blob,pages,details,notice:notes.join(''),saving}
}
