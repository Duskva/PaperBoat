import { gunzipSync, unzipSync } from 'fflate'
import { namedAbort, check } from './core.mjs'

export const nativeAndroid=!!globalThis.PaperBoat
export const nativeMac=!!globalThis.webkit?.messageHandlers?.paperBoat
const decoder = new TextDecoder()
const workerURLs = new Map()

export function asBase64(bytes) {
  if (bytes.toBase64) return bytes.toBase64()
  const parts=[]
  for (let p=0;p<bytes.length;p+=16384) parts.push(String.fromCharCode.apply(null,bytes.subarray(p,p+16384)))
  return btoa(parts.join(''))
}
function fromBase64(raw) {
  if(Uint8Array.fromBase64) return Uint8Array.fromBase64(raw)
  const n=raw.length*3/4-(raw.endsWith('==')?2:raw.endsWith('=')?1:0)
  const output=new Uint8Array(n)
  for(let i=0,pos=0;i<raw.length;i+=65536){
    const v=atob(raw.slice(i,i+65536))
    for(let k=0;k<v.length;k++) output[pos++]=v.charCodeAt(k)
  }
  return output
}

export async function asset(name) {
  if(!/^[\w-]+$/.test(name)) throw Error('内部资源名称错误。')
  const node=document.getElementById('data-'+name)
  if(node) return fromBase64(node.textContent)
  if(location.origin==='https://appassets.androidplatform.net'){
    const r=await fetch('/pkg/'+name+'.bin',{credentials:'omit',cache:'no-store'})
    if(r.ok) return new Uint8Array(await r.arrayBuffer())
  }
  throw new Error('缺少本机组件，请重新解压完整应用。')
}

export async function scriptURL(id) {
  if(!workerURLs.has(id)) {
    const body=gunzipSync(await asset(id))
    workerURLs.set(id,URL.createObjectURL(new Blob([body],{type:'text/javascript'})))
  }
  return workerURLs.get(id)
}
let pdfResources
export function freeModules(){
  pdfResources=undefined
  for(const url of workerURLs.values())URL.revokeObjectURL(url)
  workerURLs.clear()
}
export class LocalPDFData {
  async fetch({filename}){
    if(!pdfResources) pdfResources=asset('pdfaux').then(x=>unzipSync(x))
    const bytes=(await pdfResources)[filename]
    if (!bytes) throw new Error('本地 PDF 资源不可用')
    return bytes.slice()
  }
}
export async function licenses(){return decoder.decode(gunzipSync(await asset('notices')))}

export async function workerJob(id,args,signal,progress,timeout=150000) {
  const url=await scriptURL(id)
  check(signal)
  return new Promise((resolve,reject)=>{
    const w=new Worker(url)
    let closed=false
    const done=(err,out)=>{
      if(closed) return
      closed=true
      signal?.removeEventListener('abort',cancel)
      w.terminate()
      clearTimeout(timer)
      if(err) reject(err); else resolve(out)
    }
    const cancel=()=>done(namedAbort())
    const timer=setTimeout(()=>done(new Error('转换用时过长，请缩小文件或分批重试。')),timeout)
    signal?.addEventListener('abort',cancel,{once:true})
    w.onmessage=({data})=>{
      if (data.error) done(new Error(data.error))
      else if(data.out) done(null,data.out)
      else progress?.(data.message,data.value)
    }
    w.onerror=e=>{console.error('worker',e.message,e.lineno,e.colno); done(new Error('本机转换模块启动失败，请更新系统浏览器后重试。'))}
    const transfer=[]
    for(const item of Object.values(args)){
      if(item instanceof Uint8Array && item.byteLength) transfer.push(item.buffer)
      else if(typeof ImageData!=='undefined'&&item instanceof ImageData)transfer.push(item.data.buffer)
    }
    try { w.postMessage(args,transfer) } catch(e) { done(e) }
  })
}
