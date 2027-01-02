import {ext, MIME, pause} from './core.mjs'
import {nativeAndroid,nativeMac,asBase64} from './resources.mjs'

let waiting=null
globalThis.boatTransferFinished=(ok,message)=>{
  const finish=waiting
  if(finish)finish(ok,String(message||''))
}

async function nativeSend(r,share,progress) {
  if(waiting) throw Error('还在等待上一次保存，请先完成。')
  const mime=MIME[ext(r.name)]||'application/octet-stream'
  const size=r.blob.size
  if (!size || size>250*1024*1024) throw Error('导出体积超出范围，请分批转换。')
  const mac=globalThis.webkit?.messageHandlers?.paperBoat
  const and=globalThis.PaperBoat
  const invoke=(type,arg)=>{
    if(nativeMac){mac.postMessage({type,...arg});return true}
    if(type==='begin') return and.begin(arg.name,arg.mime,arg.size,arg.share)
    if(type==='data') return and.append(arg.chunk)
    if(type==='end') return and.finish()
    if(type==='abort')return and.cancel()
  }
  let complete
  const result=new Promise((resolve,reject)=>{ complete=(ok,m)=>{waiting=null;ok?resolve(m):reject(Error(m||'文件未能保存，请再试一次。'))} })
  waiting=complete
  try{
    if(nativeAndroid&&r.archive){
      if(!and.archiveExport(r.archive,share))throw Error('临时压缩包已失效，请重新转换。')
      return await result
    }
    if(!invoke('begin',{name:r.name,mime,size,share}))throw Error('无法创建临时文件，请检查可用空间。')
    const step=192*1024
    for(let pos=0;pos<size;pos+=step){
      if(!waiting) return await result
      const raw=await r.blob.slice(pos,pos+step).arrayBuffer()
      if(!invoke('data',{chunk:asBase64(new Uint8Array(raw))}))throw Error('写入失败，请检查设备可用空间。')
      progress?.(Math.min(size,pos+step)/size)
      if((pos/step)%6===0)await pause(0)
    }
    if(!invoke('end',{})) throw Error('保存中断，请检查可用空间后重试。')
    return await result
  }catch(e){waiting=null;try{invoke('abort',{})}catch{};throw e}
}

export const canShare=r=>{
  if(nativeAndroid)return true
  if(nativeMac||!navigator.canShare||!navigator.share)return false
  try{return navigator.canShare({files:[new File([r.blob],r.name,{type:r.blob.type})]})}
  catch{return false}
}
export async function transfer(r,share=false,progress) {
  if(nativeAndroid||nativeMac)return nativeSend(r,share,progress)
  if(share&&canShare(r)){
    const file=new File([r.blob],r.name,{type:r.blob.type})
    await navigator.share({files:[file]})
    return '已打开分享面板'
  }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(r.blob)
  a.download=r.name
  a.rel='noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  return '已交给浏览器下载，请查看下载列表'
}
