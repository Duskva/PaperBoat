import { PermissionFlag } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { check, outName, pageList, pause } from './core.mjs'
import { Recognizer, dropCanvas } from './images.mjs'
import { openPDF, renderPage } from './pdf.mjs'

const maxText=2000000, maxScans=60
const tooLong=()=>Error('提取的文字过多，请缩小页码范围，分批导出。')

// PDF.js already adds spaces within runs. Keep document order, including
// direction changes, and avoid inserting spaces at Chinese font boundaries.
function separator(prev,item){
  if(!prev||prev.dir!=='ltr'||item.dir!=='ltr')return ''
  const [a,b,,,x,y]=prev.transform
  const [c,d,,,u,v]=item.transform
  const scale=Math.hypot(a,b),em=Math.max(prev.height,item.height)
  if(!scale||!em||a*c+b*d<=0)return ''
  const rise=((v-y)*a-(u-x)*b)/scale
  if(Math.abs(rise)>.7*em)return '\n'
  const gap=((u-x)*a+(v-y)*b)/scale-prev.width
  return gap>.18*em?' ':''
}

async function embeddedText(page,remaining,signal){
  check(signal)
  // Read incrementally so a pathological text layer cannot accumulate a
  // whole page of transforms and style objects in memory before the cap.
  const reader=page.streamTextContent().getReader()
  const cancel=()=>{reader.cancel(Error('停止读取文字')).catch(()=>{})}
  signal?.addEventListener('abort',cancel,{once:true})
  let prev=null,text=''
  try{
    while(true){
      const {value,done}=await reader.read()
      check(signal)
      if(done)break
      for(const item of value.items){
        if(item.str){
          text+=separator(prev,item)+item.str
          prev=item
        }
        if(item.hasEOL){text+='\n';prev=null}
        if(text.length>remaining)throw tooLong()
      }
    }
  }catch(e){cancel();throw e}
  finally{signal?.removeEventListener('abort',cancel);reader.releaseLock()}
  const clean=text.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\ufeff]/g,'')
    .replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').trim()
  return /[^\s\p{Cf}\ufffd\ue000-\uf8ff]/u.test(clean)?clean:''
}

export async function pdfText(file,opt,signal,progress){
  progress('打开 PDF',.02)
  const opened=await openPDF(file,signal)
  let ocr
  try{
    const {pdf}=opened, mode=opt.textMode||'auto'
    const perms=await pdf.getPermissions()
    check(signal)
    if(perms&&!perms.includes(PermissionFlag.COPY))throw Error('此 PDF 限制复制，请使用已授权导出的普通副本。')
    const pages=pageList(opt.range,pdf.numPages,mode==='scan'?maxScans:350)
    const parts=[],empty=[]
    let scans=0,remaining=maxText,limited=false
    for(const [i,n] of pages.entries()){
      check(signal)
      const report=(action,fraction=0)=>progress(action+' · 第 '+n+' 页（'+(i+1)+' / '+pages.length+'）',.05+.9*(i+fraction)/pages.length)
      report('读取页面')
      check(signal)
      const page=await pdf.getPage(n)
      let text='',canvas
      try{
        check(signal)
        if(mode!=='scan')text=await embeddedText(page,remaining,signal)
        if(!text&&mode!=='native'){
          if(++scans>maxScans)throw Error('每份文件最多识别 60 页扫描件，请分批选页或仅提取文字层。')
          report('识别印刷文字')
          canvas=await renderPage(page,215,signal,null,2650,opt.pixelLimit)
          limited||=canvas.wasLimited
          ocr??=new Recognizer(opt.scanLang,signal)
          text=await ocr.read(canvas,v=>report('识别印刷文字',v),()=>{dropCanvas(canvas);canvas=null})
        }
      }finally{dropCanvas(canvas);page.cleanup()}
      check(signal)
      if(!text)empty.push(n)
      if(opt.pageLabels)text='第 '+n+' 页'+(text?'\n'+text:'')
      if(text){
        remaining-=text.length+(parts.length?2:0)
        if(remaining<0)throw tooLong()
        parts.push(text)
      }
      await pause(0)
    }
    check(signal)
    if(empty.length===pages.length)throw Error(mode==='native'?'未提取到文字，请将提取方式改为「自动」或「全部识别」。':'未识别到文字，请确认页面清晰、方向正确。')
    progress('生成文本文件',.98)
    const text=parts.join('\n\n')
    const notes=[]
    if(scans)notes.push('已对 '+scans+' 页使用 OCR，请核对识别结果。')
    if(limited)notes.push('超大页面已缩小后识别。')
    if(empty.length)notes.push('第 '+empty.slice(0,8).join('、')+(empty.length>8?' 等 '+empty.length:'')+' 页未提取到文字。')
    if(mode!=='scan'&&/[\ufffd\ue000-\uf8ff]/u.test(text))notes.push('部分字符可能乱码，可改用「全部识别」。')
    return {name:outName(file.name,'-文字','txt'),blob:new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'}),
      text,pages:pages.length,details:'已选 '+pages.length+' 页',notice:notes.join('')}
  }finally{ocr?.close();await opened.close()}
}
