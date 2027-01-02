import {Zip,ZipPassThrough} from 'fflate'
import {asBase64,nativeAndroid} from './resources.mjs'
import {check,MB,MIME,pause,uniqueName} from './core.mjs'

const chunkSize=192*1024
const limit=245*MB
// fflate streams each entry without recompressing already encoded PDF/photos.
// On Android each piece goes straight to the application's private cache.
export function createArchive(signal,name='纸舟-转换结果.zip') {
  check(signal)
  const bridge=nativeAndroid&&globalThis.PaperBoat.archiveFinish?globalThis.PaperBoat:null
  const parts=[],used=new Set()
  let size=0,count=0,done=false,failure,closed=false
  if(bridge&&!bridge.begin(name,MIME.zip,0,false))throw Error('无法创建临时压缩包，请检查手机剩余空间。')
  const zip=new Zip((err,bytes,final)=>{
    if(closed||failure)return
    if(err){failure=err;return}
    try {
      size+=bytes.byteLength
      if(size>limit)throw Error('压缩包超过 245 MB，请缩小范围或分批处理。')
      if(bridge){
        for(let i=0;i<bytes.length;i+=chunkSize){
          if(!bridge.append(asBase64(bytes.subarray(i,i+chunkSize))))throw Error('压缩包写入失败，请确认手机剩余空间充足。')
        }
      }else parts.push(bytes)
      done=final
    }catch(e){failure=e}
  })
  const guard=()=>{check(signal);if(failure)throw failure;if(closed)throw Error('压缩包已经关闭。')}
  function cancel(){
    if(closed)return
    closed=true
    zip.terminate();parts.length=0
    bridge?.cancel()
  }
  async function append(record){
    guard()
    if(!record.blob?.size)throw Error('不能打包空文件。')
    if(++count>1500)throw Error('文件超过 1500 份，请分批打包。')
    const entry=new ZipPassThrough(uniqueName(record.name,used))
    zip.add(entry)
    const blob=record.blob
    for(let pos=0;pos<blob.size;pos+=chunkSize){
      guard()
      const b=await blob.slice(pos,pos+chunkSize).arrayBuffer()
      guard()
      entry.push(new Uint8Array(b),pos+b.byteLength===blob.size)
      guard()
      if(pos&&pos%(chunkSize*6)===0)await pause(0)
    }
  }
  function finish(){
    guard()
    if(!count)throw Error('没有可打包的文件。')
    zip.end()
    guard()
    if(!done)throw Error('写入压缩包时中断。')
    let archive,blob
    if(bridge){
      archive=bridge.archiveFinish()
      if(!archive)throw Error('写入压缩包时中断，请检查可用空间。')
      blob={size,type:MIME.zip}
    }else blob=new Blob(parts,{type:MIME.zip})
    parts.length=0
    closed=true
    return {name,blob,archive,details:count+' 份文件',dispose:()=>{if(archive)bridge.archiveDrop(archive)}}
  }
  return {append,finish,cancel}
}

export async function allZip(results,progress){
  const zip=createArchive()
  try{
    for(const [i,r] of results.entries()){
      await zip.append(r)
      progress?.((i+1)/results.length)
    }
    return zip.finish()
  }finally{zip.cancel()}
}
