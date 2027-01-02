import { Ream } from 'reamkit'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { ext, friendly } from './core.mjs'
import { selectRenderedPages } from './pdf-organize.mjs'
import { inspectPackage } from './office-session.mjs'
import { localizedDates, normalizeWord, slideNumbering } from './office-layout.mjs'

const note = (message, value) => self.postMessage({message,value})
const noNetwork = () => {throw new Error('本机转换所需的资源不完整，请重新打开应用。')}
self.fetch = noNetwork

// These live only for the lifetime of one Office batch worker. Defer inflating
// the archive until after parsing the first valid file, even if earlier inputs
// were unreadable. A PDF-to-Word worker never receives the font archive.
let fontPack, batchFonts
function localFonts() {
  if(batchFonts)return batchFonts
  note('加载本机中英文字体',.38)
  if(!fontPack)noNetwork()
  const zip=unzipSync(fontPack)
  const fonts={regular:zip['400.ttf'],bold:zip['700.ttf']}
  if(!fonts.regular || !fonts.bold) noNetwork()
  fontPack=null
  return batchFonts=fonts
}

function normalizeSlides(bytes,includeHidden) {
  // Keep the original file byte-for-byte. Only rewrite an in-memory copy when needed.
  const xml = unzipSync(bytes,{filter:f=>/^ppt\/slides\/slide\d+\.xml$/i.test(f.name)})
  const edits=Object.create(null)
  let visible=0, hidden=0
  for(const [k,v] of Object.entries(xml)){
    const input=strFromU8(v)
    const out=slideNumbering(input).replace(/<p:sld\b[^>]*>/i,m=>m.replace(/\bshow\s*=\s*(['"])(?:false|0|off)\1/i,()=>{
      hidden++
      return includeHidden?'show="1"':'show="0"'
    }))
    if(out!==input) edits[k]=strToU8(out)
    visible++
  }
  if(visible>0&&visible===hidden&&!includeHidden) throw new Error('文稿中只有隐藏页。勾选「包含隐藏页」后重试。')
  const data=Object.keys(edits).length ? zipSync({...unzipSync(bytes), ...edits},{level:0}) : bytes
  return {data,hidden}
}

function messages(report,format,hidden,opt,pages) {
  const alerts=[]
  if (hidden&&!opt.includeHidden) alerts.push('已跳过 '+hidden+' 张隐藏幻灯片')
  if (['ppt','doc','xls'].includes(format)) alerts.push('旧版格式可能简化图形或样式，请核对版面')
  // ReamKit numbers visible slides after removing hidden ones. A user can
  // then extract and reorder those pages. Refer to the resulting PDF, and
  // never include engine diagnostics containing snippets of private text.
  const outputPages=new Map(pages.map((n,i)=>[n,i+1]))
  const issues=new Map()
  let dropped=false, degraded=false
  for(const {severity,feature,detail,where} of report.losses) {
    if(/^legacy \.|hidden slide|hidden sheet/i.test(detail))continue
    const source=Number(/^(?:slide|page) (\d+)$/i.exec(where)?.[1])
    const page=outputPages.get(source)
    if(source&&!page)continue
    let issue
    if(feature==='charts'){
      if(/logarithmic axis/i.test(detail))issue='图表的对数坐标轴已转为线性坐标轴'
      else if(/trend lines/i.test(detail))issue='图表未保留趋势线'
      else if(/error bars/i.test(detail))issue='图表未保留误差线'
      else if(/data table/i.test(detail))issue='图表下方的数据表未保留'
      else issue=severity==='dropped'?'图表内容有缺失':'图表样式已简化'
    }else if(feature==='shapes.smartArt')issue='SmartArt 图形未完整导出'
    else if(/embedded object with no preview/i.test(detail))issue='嵌入对象缺少预览图，未能显示'
    else if(feature==='text box'&&/cut off/i.test(detail))issue='文字框过小，内容有截断'
    else if(/glyph|character is missing/i.test(detail)){
      const missing=detail.match(/U\+[0-9A-F]{4,6}/gi)
      if(missing?.length===1&&missing[0]==='U+200B')continue
      issue='部分字符缺少字形，可能显示为方框'
    }else if(feature==='font'&&severity==='substituted')issue='原稿中的嵌入字体已被替换，换行可能变化'
    else if(severity==='dropped')dropped=true
    else if(severity==='degraded')degraded=true
    if(issue) {
      if(!issues.has(issue))issues.set(issue,new Set())
      if(page)issues.get(issue).add(page)
    }
  }
  for(const [issue,nums] of issues){
    const list=[...nums].sort((a,b)=>a-b)
    const prefix=list.length?'第 '+list.slice(0,4).join('、')+(list.length>4?' 等页':' 页')+'的':''
    alerts.push(prefix+issue)
  }
  if(dropped)alerts.push('有部分内容无法保留，请检查导出结果')
  else if(degraded)alerts.push('部分样式已简化')
  return [...new Set(alerts)].join('。')
}

async function office(data,name,opt) {
  note('读取文档结构',.09)
  const kind=ext(name)
  let hidden=0
  if(data[0]===0x50&&data[1]===0x4b) {
    inspectPackage(data)
    if(kind==='pptx') ({data,hidden}=normalizeSlides(data,opt.includeHidden))
    if(kind==='docx') data=normalizeWord(data)
  } else if(!(data[0]===0xd0&&data[1]===0xcf&&data[2]===0x11&&data[3]===0xe0)) {
    throw new Error('文件不是可识别的 Office 文档，请确认扩展名和文件内容。')
  }
  note('解析文字、图片和表格',.22)
  const doc = Ream.parse(data)
  // Some legacy readers report unreadable encrypted content as a "loss"
  // rather than throwing. Never return an apparently successful blank PDF.
  if(doc.losses.some(l=>l.severity==='dropped'&&/^legacy \.\w+ is encrypted/i.test(l.detail)))throw new Error('encrypted document')
  if(doc.format.replace(/x$/,'')!==kind.replace(/x$/,'')) throw new Error('文件内容与扩展名不符，请在原应用里重新另存。')
  if(doc.sheet) {
    localizedDates(doc.sheet)
    let seen=0
    for(const sheet of doc.sheet.sheets) {
      if(sheet.hidden) continue
      seen++
      const g=sheet.grid
      if (opt.fit) {
        g.fitToPage=true
        g.pageSetup={...g.pageSetup,fitToWidth:1,fitToHeight:0}
      }
      if (['landscape','portrait'].includes(opt.aspect)) {
        g.pageSetup={...g.pageSetup,orientation:opt.aspect}
      }
    }
    if(!seen) throw new Error('找不到可见的工作表，请先在原文件中显示需要的工作表。')
  }
  const fonts=localFonts()
  note('排版并生成 PDF',.52)
  let report=await doc.convertWithReport('pdf',{fontFetch:noNetwork,fonts,now:new Date(),fileName:name,info:{creator:'纸舟'}})
  note('检查输出页数',.86)
  const {bytes,pages}=await selectRenderedPages(report.bytes,opt.range)
  return {bytes,pages:pages.length,notice:messages(report,doc.format,hidden,opt,pages)}
}

async function word(input){
  note('分析 PDF 文字与版面',.28)
  const doc=Ream.parse(input)
  if(doc.format!=='pdf') throw Error('无法读取 PDF。')
  note('重建 Word 中的段落和表格',.73)
  const report=await doc.convertWithReport('docx',{fontFetch:noNetwork})
  const content=unzipSync(report.bytes,{filter:f=>f.name==='word/document.xml'})['word/document.xml']
  const text=content&&strFromU8(content).match(/<w:t(?:\s[^>]*)?>[^<>]*\S[^<>]*<\/w:t>/g)
  if(!text?.length) throw Error('未找到可编辑的文字。请使用「扫描识别」或「保留原貌」。')
  return {bytes:report.bytes,notice:'文字可编辑。表格、分栏和字体可能变化，请核对。'}
}
self.onmessage=async ({data:{action,bytes,name,opt,fontsZip}})=>{
  try {
    if(action==='office'&&fontsZip&&!batchFonts)fontPack=fontsZip
    const out=action==='word'?await word(bytes):await office(bytes,name,opt)
    self.postMessage({out},[out.bytes.buffer])
  } catch(e) { self.postMessage({error:friendly(e)}) }
}
