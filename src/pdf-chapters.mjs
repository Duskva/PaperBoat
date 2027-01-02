import {PermissionFlag} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {check,MB,MIME,namedAbort,safeName} from './core.mjs'
import {openPDF} from './pdf.mjs'
import {readBinary} from './images.mjs'
import {scriptURL} from './resources.mjs'

const noOutline='这份 PDF 没有可用的书签。印在页面上的目录不能用于分章，请改用「提取 PDF 页面」。'
const tooMany='书签过多或层级过深，请先简化书签目录。'
const maxEntries=10000

function titleOf(value,page){
  const clean=String(value||'').slice(0,512).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/\s+/g,' ').trim()
  return clean?[...clean].slice(0,100).join(''):'第 '+page+' 页'
}

// PDF.js exposes named destinations, zero-based page indices and object
// references. Only direct jumps within this document count as boundaries.
async function pageNumber(pdf,dest,names,refs,signal){
  try{
    if(typeof dest==='string'){
      if(!dest||dest.length>4096)return null
      if(!names.has(dest))names.set(dest,pdf.getDestination(dest))
      dest=await names.get(dest)
      check(signal)
    }
    if(!Array.isArray(dest))return null
    const ref=dest[0]
    let index=ref
    if(ref&&Number.isInteger(ref.num)&&Number.isInteger(ref.gen)){
      const key=ref.num+':'+ref.gen
      if(!refs.has(key))refs.set(key,pdf.getPageIndex(ref))
      index=await refs.get(key)
    }
    return Number.isInteger(index)&&index>=0&&index<pdf.numPages?index+1:null
  }catch(error){
    check(signal)
    if(error?.name==='AbortError')throw error
    return null
  }
}

export async function chapterIndex(pdf,signal){
  check(signal)
  const pages=pdf.numPages
  if(!Number.isSafeInteger(pages)||pages<1||pages>3000)throw Error('按书签分章支持 1 至 3000 页的 PDF。')
  const permissions=await pdf.getPermissions()
  check(signal)
  if(permissions&&(!permissions.includes(PermissionFlag.COPY)||!permissions.includes(PermissionFlag.ASSEMBLE)))
    throw Error('此 PDF 限制复制或页面重组，请使用已授权的普通副本。')
  const outline=await pdf.getOutline()
  check(signal)
  if(!Array.isArray(outline)||!outline.length)throw Error(noOutline)
  const items=[],names=new Map(),refs=new Map()
  function visit(entries,level){
    if(entries.length+items.length>maxEntries||level>64)throw Error(tooMany)
    for(const node of entries){
      if(items.length>=maxEntries)throw Error(tooMany)
      items.push({level,node})
      if(Array.isArray(node?.items)&&node.items.length)visit(node.items,level+1)
    }
  }
  visit(outline,1)
  const entries=[],levels=new Set()
  // Bound outstanding worker calls. Keep document order for same-page ties.
  for(let i=0;i<items.length;i+=16){
    check(signal)
    const batch=items.slice(i,i+16)
    const starts=await Promise.all(batch.map(({node})=>pageNumber(pdf,node?.dest,names,refs,signal)))
    check(signal)
    for(const [j,{node,level}] of batch.entries()){
      const start=starts[j]
      if(start)levels.add(level)
      entries.push({level,start,title:start?titleOf(node.title,start):''})
    }
  }
  if(!levels.size)throw Error(noOutline)
  return {pages,levels:[...levels].sort((a,b)=>a-b),entries}
}

export function chapterPlan(index,level){
  if(typeof level==='string'&&/^\d+$/.test(level))level=Number(level)
  if(!index.levels.includes(level))throw Error('该层级没有可用书签，请选择其他层级。')
  const first=new Map()
  let invalid=0,duplicate=0
  for(const entry of index.entries){
    if(entry.level!==level)continue
    if(!entry.start)invalid++
    else if(first.has(entry.start))duplicate++
    else first.set(entry.start,entry.title)
  }
  if(!first.has(1))first.set(1,'前言')
  const starts=[...first.keys()].sort((a,b)=>a-b)
  const parts=starts.map((start,i)=>({title:first.get(start),start,end:(starts[i+1]??index.pages+1)-1}))
  const notice=(invalid?'已跳过 '+invalid+' 个没有有效页码的书签。':'')+
    (duplicate?'同页书签按首个标题合并，已略过 '+duplicate+' 个重复起点。':'')
  return {parts,notice}
}

function requestChapter(worker,payload,signal){
  check(signal)
  return new Promise((resolve,reject)=>{
    const finish=(error,out)=>{
      clearTimeout(timer)
      signal?.removeEventListener('abort',abort)
      worker.onerror=worker.onmessage=worker.onmessageerror=null
      if(error)reject(error)
      else resolve(out)
    }
    const abort=()=>finish(namedAbort())
    const timer=setTimeout(()=>finish(Error('章节处理超时，请换用较小的文件。')),150000)
    signal?.addEventListener('abort',abort,{once:true})
    worker.onerror=worker.onmessageerror=()=>finish(Error('无法运行本机分章组件，请更新系统浏览器。'))
    worker.onmessage=({data})=>data.error?finish(Error(data.error)):finish(null,data.out)
    try{worker.postMessage(payload,payload.bytes?[payload.bytes.buffer]:[])}
    catch(error){finish(error)}
  })
}

export async function splitChapters(file,opt,signal,progress=()=>{},sink=null){
  check(signal)
  if(!file.size||file.size>80*MB)throw Error('请选择有效的 PDF 文件，单份不超过 80 MB。')
  progress('读取书签目录',.02)
  const opened=await openPDF(file,signal)
  let index
  try{index=await chapterIndex(opened.pdf,signal)}
  finally{await opened.close()}
  check(signal)
  const {parts,notice}=chapterPlan(index,opt.chapterLevel??index.levels[0])
  if(parts.length>1500)throw Error('分章结果超过 1500 份，请选择较浅的书签层级。')
  if(!sink&&parts.length>200)throw Error('单独导出最多 200 份，请开启直接打包为 ZIP 或选择较浅的书签层级。')
  progress('检查 PDF 结构',.12)
  const bytes=new Uint8Array(await readBinary(file,signal))
  const url=await scriptURL('pdfcompress')
  check(signal)
  const worker=new Worker(url)
  const width=Math.max(2,String(parts.length).length),results=[]
  let total=0
  try{
    for(const [i,{start,end,title}] of parts.entries()){
      check(signal)
      progress('拆分第 '+(i+1)+' / '+parts.length+' 份',.16+.82*(start-1)/index.pages)
      const out=await requestChapter(worker,{action:'chapter',bytes:i===0?bytes:undefined,pages:index.pages,start,end},signal)
      check(signal)
      total+=out.bytes.byteLength
      if(!sink&&total>180*MB)throw Error('结果超过 180 MB，请开启直接打包为 ZIP 或选择较浅的书签层级。')
      const prefix=String(i+1).padStart(width,'0')+'-'
      const name=safeName(prefix+safeName(title.replace(/\.pdf$/i,'')))+'.pdf'
      const result={name,blob:new Blob([out.bytes],{type:MIME.pdf}),pages:out.pages,
        details:'原稿第 '+start+(end>start?'–'+end:'')+' 页',
        notice:i===0?notice+'分章结果不保留书签、批注、外链、跨章跳转和附件，请核对后保存。':''}
      if(sink)await sink(result)
      else results.push(result)
    }
    check(signal)
    progress('分章完成',1)
    return results
  }finally{worker.terminate()}
}
