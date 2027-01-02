import {repack} from './pdf-compress-core.mjs'
import {organizePages,chapterWriter} from './pdf-organize.mjs'

async function canvasReady(){
  if(typeof OffscreenCanvas==='undefined'||!OffscreenCanvas.prototype.convertToBlob||typeof createImageBitmap==='undefined')return false
  try{
    const c=new OffscreenCanvas(8,8)
    const context=c.getContext('2d',{alpha:false,willReadFrequently:true})
    context.fillStyle='#05ae3a'
    context.fillRect(0,0,8,8)
    if(Math.abs(context.getImageData(1,1,1,1).data[1]-174)>5)return false
    const encoded=await c.convertToBlob({type:'image/jpeg'})
    return encoded.size>0&&encoded.type==='image/jpeg'
  }catch{return false}
}
let writeChapter
self.onmessage=async ({data})=>{
  try{
    const {bytes,mode,pixelLimit}=data
    if(data.action==='chapter'){
      if(bytes)writeChapter=await chapterWriter(bytes,data.pages)
      const out=await writeChapter(data.start,data.end)
      postMessage({out},[out.bytes.buffer])
      return
    }
    const progress=(message,value)=>postMessage({message,value})
    if(data.action==='organize'){
      const out=await organizePages(bytes,data.plan,null,progress)
      postMessage({out},[out.bytes.buffer])
      return
    }
    if(mode!=='lossless'&&!(await canvasReady())){
      postMessage({out:{fallback:true,bytes}},[bytes.buffer])
      return
    }
    const out=await repack(bytes,mode,pixelLimit,null,progress)
    postMessage({out},out.bytes?[out.bytes.buffer]:[])
  }catch(e){postMessage({error:e.message||(data.action==='chapter'?'无法按书签分章。':data.action==='organize'?'无法整理这份 PDF。':'无法压缩这份 PDF。')})}
}
