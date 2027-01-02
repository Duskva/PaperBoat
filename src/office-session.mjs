import { asset, scriptURL } from './resources.mjs'
import { MB, namedAbort } from './core.mjs'

// Check package sizes before parsing any XML or inflating the whole archive.
export function inspectPackage(bytes) {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let end=bytes.length-22
  while (end>=Math.max(0,bytes.length-65557) && v.getUint32(end,true)!==0x06054b50) end--
  if(end<Math.max(0,bytes.length-65557)) throw new Error('文件包不完整，请下载原文件后重试。')
  const count=v.getUint16(end+10,true)
  let pos=v.getUint32(end+16,true), total=0, kind
  if(count>9000||pos>end) throw new Error('文档包含的资源太多，请拆分文档后重试。')
  const td=new TextDecoder()
  for(let i=0;i<count;i++){
    if(pos+46>end || v.getUint32(pos,true)!==0x02014b50) throw new Error('此文档的目录已损坏。')
    if(v.getUint16(pos+8,true)&1) throw new Error('encrypted document')
    const size=v.getUint32(pos+24,true),len=v.getUint16(pos+28,true)
    const key=td.decode(bytes.subarray(pos+46,pos+46+len))
    if(key.split(/[\\/]/).some(n=>['..','__proto__','constructor','prototype'].includes(n))) throw new Error('文件含异常路径，已停止读取。')
    if(key==='ppt/presentation.xml')kind='pptx'
    if(key==='word/document.xml')kind='docx'
    if(key==='xl/workbook.xml')kind='xlsx'
    total+=size
    if(size>80*MB || total>210*MB || (size>32*MB && /\.(?:xml|rels)$/i.test(key))) throw new Error('文档展开后过大，请压缩其中的图片或分成几份。')
    pos+=46+len+v.getUint16(pos+30,true)+v.getUint16(pos+32,true)
  }
  return {kind}
}

class EngineStopped extends Error {}

// The session belongs to one conversion batch. Only this worker holds the two
// decoded fonts. Input data, progress handlers and results live for one job.
export function createOfficeSession(signal) {
  let closed=false, worker=null, interrupt=null, queue=Promise.resolve()
  function checkOpen() {
    if(closed||signal?.aborted)throw namedAbort()
  }
  function discard() {
    if (!worker) return
    worker.onmessage=worker.onerror=worker.onmessageerror=null
    worker.terminate()
    worker=null
  }
  function close() {
    if(closed)return
    closed=true
    signal?.removeEventListener('abort',close)
    interrupt?.()
    discard()
  }
  signal?.addEventListener('abort',close,{once:true})

  function read(file) {
    // Native file providers on phones can be slow. Stop their read on cancel.
    if(typeof FileReader==='undefined'||!(file instanceof Blob))return file.arrayBuffer()
    return new Promise((resolve,reject)=>{
      const reader=new FileReader()
      const finish=(error,data)=>{
        reader.onload=reader.onerror=reader.onabort=null
        interrupt=null
        if(error)reject(error)
        else resolve(data)
      }
      reader.onload=()=>finish(null,reader.result)
      reader.onerror=()=>finish(Error('读取失败，请确认原文件仍在设备上。'))
      reader.onabort=()=>finish(namedAbort())
      interrupt=()=>reader.abort()
      try { reader.readAsArrayBuffer(file) } catch(error){ finish(error) }
    })
  }

  function convertOnce(bytes, name, opt, progress, url, fontsZip) {
    return new Promise((resolve,reject)=>{
      if(!worker) {
        try { worker=new Worker(url) }
        catch { reject(Error('本机转换模块启动失败，请更新系统浏览器后重试。'));return }
      }
      const current=worker
      let done=false
      function finish(error,output,reset=false){
        if(done)return
        done=true
        clearTimeout(timer)
        interrupt=null
        current.onmessage=null
        if(reset)discard()
        else {
          // Idle workers must not retain callbacks pointing to the last file.
          current.onerror=current.onmessageerror=discard
        }
        if(error)reject(error)
        else resolve(output)
      }
      const timer=setTimeout(()=>finish(new EngineStopped('转换用时过长，请缩小文件或分批重试。'),null,true),150000)
      interrupt=()=>finish(namedAbort(),null,true)
      current.onerror=current.onmessageerror=event=>{
        event.preventDefault?.()
        finish(new EngineStopped('文档转换组件意外停止，请分批处理，或更新系统浏览器。'),null,true)
      }
      current.onmessage=({data})=>{
        if(done)return
        if(data.error)finish(new Error(data.error))
        else if(data.out)finish(null,data.out)
        else {
          try { progress?.(data.message,data.value) }
          catch(error){ finish(error,null,true) }
        }
      }
      const transfers=[bytes.buffer]
      if(fontsZip)transfers.push(fontsZip.buffer)
      try{
        current.postMessage({action:'office',bytes,name,opt,fontsZip},transfers)
      }catch(error){ finish(error,null,true) }
    })
  }

  async function convert(file,opt,progress) {
    checkOpen()
    if(!file.size)throw Error('文件是空的。请先下载完整文件。')
    const url=await scriptURL('office')
    checkOpen()
    for(let attempt=0;attempt<2;attempt++){
      if(attempt)progress?.('重新启动离线转换组件',.05)
      checkOpen()
      // Transfer detaches buffers. A retry reads fresh copies, never a second
      // in-memory copy of the user's file during normal conversion.
      const bytes=new Uint8Array(await read(file))
      checkOpen()
      const pack=worker?null:await asset('fonts')
      checkOpen()
      try {
        return await convertOnce(bytes,file.name,opt,progress,url,pack)
      }catch(error){
        checkOpen()
        if(!(error instanceof EngineStopped)||attempt)throw error
      }
    }
  }
  return {
    convert(file,opt,progress) {
      const pending=queue.then(()=>convert(file,opt,progress))
      queue=pending.then(()=>{},()=>{})
      return pending
    },
    close
  }
}
