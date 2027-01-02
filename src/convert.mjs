import { createArchive } from './archive.mjs'
export { allZip } from './archive.mjs'
import { createOfficeSession } from './office-session.mjs'
import { createExtraSession } from './office-extra.mjs'
import { check, MB, fmt, ext, outName, namedAbort, safeName, uniqueName, MIME, friendly, pause } from './core.mjs'
import { convertPhoto, imagePDF, photoCanvas, dropCanvas, Recognizer } from './images.mjs'
import { fromPDF, mergePDF, extractPDF, organizePDF } from './pdf.mjs'
import { pdfText } from './pdf-text.mjs'
import { splitChapters } from './pdf-chapters.mjs'
import { exportTables } from './pdf-tables.mjs'
import { compressPDF } from './pdf-compress.mjs'
import { wordFile } from './outputs.mjs'

export const officeIDs=['office','word','ppt','excel']
const officeSession=(id,opt,signal)=>officeIDs.includes(id)&&opt.engine==='extra'?createExtraSession(signal):createOfficeSession(signal)
export async function oneFile(file,id,opt,signal,progress,session=null,sink=null) {
  check(signal)
  if(!file.size) throw Error('文件是空的。请先下载完整文件。')
  if(officeIDs.includes(id)){
    progress('加载离线转换组件',.04)
    const engine=session||officeSession(id,opt,signal)
    try{
      const data=await engine.convert(file,opt,progress)
      return [{name:outName(file.name,'','pdf'),blob:new Blob([data.bytes],{type:MIME.pdf}),pages:data.pages,notice:data.notice}]
    }finally{if(!session)engine.close()}
  }
  if(id==='imgpdf') return [{name:outName(file.name,'','pdf'), ...await imagePDF([file],opt,signal,progress)}]
  if (id==='pdfcompress')return [await compressPDF(file,opt,signal,progress)]
  if (id==='pdftext')return [await pdfText(file,opt,signal,progress)]
  if (id==='organize')return [await organizePDF(file,opt,signal,progress)]
  if (id==='chapters')return splitChapters(file,opt,signal,progress,sink)
  if (id==='pdfexcel')return [await exportTables(file,opt,signal,progress)]
  if (id==='extract') return extractPDF(file,opt,signal,progress,sink)
  if (['docx','pptx','pdfimg'].includes(id)) return fromPDF(file,id,opt,signal,progress,sink)
  if(id==='imgfmt'||id==='compress') {
    progress('读取照片和方向信息',.2)
    const result=await convertPhoto(file,opt,signal,progress)
    const saved=Math.round((1-result.blob.size/file.size)*100)
    result.name=outName(file.name,id==='compress'?'-压缩':'-转换',opt.imgType)
    if(id==='compress') {
      result.details+=' · '+fmt(file.size)+' → '+fmt(result.blob.size)
      if(saved>0)result.saving=saved
      else result.notice=(result.notice||'')+'这次未减小体积。可以保留原图，或降低质量和长边尺寸。'
    }
    if(ext(file.name)==='gif')result.notice=(result.notice||'')+'动图只导出第一帧。'
    return [result]
  }
  if(id==='ocr'){
    progress('加载本机识别模型',.08)
    const c=await photoCanvas(file,2860,true,signal,opt.pixelLimit)
    const ocr=new Recognizer(opt.scanLang,signal)
    try{
      const text=await ocr.read(c,v=>progress('识别印刷文字',.15+.8*v),()=>dropCanvas(c))
      if(!text) throw Error('未识别到文字，请使用更清晰、方向正确的照片。')
      const blob=opt.ocrType==='docx'?wordFile([{text}]):new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'})
      return [{name:outName(file.name,'-文字',opt.ocrType),blob,details:[...text].length+' 字',text,notice:'识别结果可能有误，请核对后使用。'}]
    }finally{dropCanvas(c);ocr.close()}
  }
  throw Error('请选择转换工具。')
}

export async function batch(files,id,opt,signal,update){
  if(['organize','chapters','pdfexcel'].includes(id)&&files.length!==1)throw Error('请一次处理一份 PDF。')
  const results=[],errors=[],used=new Set()
  let total=0
  const record=(r,source)=>{
    total+=r.blob.size
    if(!r.blob.size) throw Error('没有生成内容，请检查源文件。')
    if(total>240*MB) throw Error('当前批次结果过大，请分批转换。')
    if (r.pages && !r.details) r.details=r.pages+' 页'
    const entry={...r,name:uniqueName(r.name,used),source}
    results.push(entry)
  }
  const report=(label,percent,index=0)=>{check(signal);update({label,percent,index})}
  if(opt.zipPages && (id==='chapters'||id==='pdfimg'||(id==='extract'&&opt.single))){
    const zip=createArchive(signal,id==='chapters'?outName(files[0].name,'-分章','zip'):undefined)
    const notices=new Set()
    try{
      for(let i=0;i<files.length;i++){
        const progress=(label,v)=>report(label,(i+v)/files.length*.97,i)
        await oneFile(files[i],id,opt,signal,progress,null,async r=>{
          check(signal)
          if(r.notice)notices.add(r.notice)
          await zip.append(r)
        })
      }
      const result=zip.finish()
      results.push({...result,notice:[...notices].join(' ')})
    }finally{zip.cancel()}
  }else if(id==='merge'||(id==='imgpdf'&&opt.merge)){
    if(id==='merge'&&files.length<2)throw Error('请至少选择两份 PDF。')
    const result=await (id==='merge'?mergePDF(files,signal,report):imagePDF(files,opt,signal,report))
    record({...result,name:opt.pdfName.trim()?safeName(opt.pdfName.trim().replace(/\.pdf$/i,''))+'.pdf':outName(files[0].name,files.length>1?'-合并':'','pdf')},files[0])
  }else{
    let stopped=false
    const portion=officeIDs.includes(id) && opt.merge && files.length>1 ? 0.9 : 1
    const session=officeIDs.includes(id)?officeSession(id,opt,signal):null
    try{for(let i=0;i<files.length;i++){
      const file=files[i]
      const progress=(label,v)=>report(label,(i+Math.min(1,Math.max(0,v)))/files.length*portion,i)
      check(signal)
      progress('读取文件',.01)
      await pause(16)
      try{
        const arr=await oneFile(file,id,opt,signal,progress,session)
        check(signal)
        for(const r of arr)record(r,file)
      }catch(e) {
        if(signal.aborted||e?.name==='AbortError')throw namedAbort()
        errors.push({file,message:friendly(e)})
        if (total>240*MB) { stopped=true;break }
      }
      update({label:'完成 '+(i+1)+' / '+files.length+' 份',index:i,percent:(i+1)/files.length*portion})
      await pause(0)
    }}finally{session?.close()}
    if(stopped) errors[errors.length-1].message+=' 后续任务已暂停。'
    // Never silently omit a failed input from a requested combined PDF.
    if(officeIDs.includes(id)&&opt.merge&&results.length>1&&!errors.length){
      const preview=results.map(r=>r.blob)
      const product=await mergePDF(preview,signal,(label,v)=>report(label,.90+v*.095))
      const combinedNotices=[...new Set(results.map(r=>r.notice).filter(Boolean))]
      results.splice(0);used.clear();total=0
      record({...product,name:safeName(opt.pdfName.trim().replace(/\.pdf$/i,'')||'文档合并')+'.pdf',notice:combinedNotices.join('。')},files[0])
    }
  }
  check(signal)
  report('已完成',1)
  return {results,errors}
}

