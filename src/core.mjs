export const version = '1.4.1'
export const MB = 1024 * 1024
export const MIME = {
  pdf:'application/pdf', jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png',
  webp:'image/webp', zip:'application/zip', txt:'text/plain', heic:'image/heic', heif:'image/heif', avif:'image/avif',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt:'application/vnd.ms-powerpoint', doc:'application/msword',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls:'application/vnd.ms-excel', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  gif:'image/gif', bmp:'image/bmp'
}
const pics = ['jpg','jpeg','png','webp','heic','heif','avif','bmp','gif']
const offices = ['ppt','pptx','doc','docx','xls','xlsx']
export const categories = ['全部','转为 PDF','PDF 导出','图片工具','PDF 整理']
export const tools = [
  {id:'pdfcompress', title:'PDF 压缩', group:4, from:'pdf',type:'Minimize2',formats:'压缩扫描件和照片，保留文字',info:'缩小 PDF 中的图片，保留原有文字和页面布局。原文件不会被覆盖。',accept:['pdf']},
  {id:'chapters',title:'按书签分章',group:4,from:'pdf',type:'BookOpen',formats:'按目录层级拆分 PDF',info:'选择书签层级，核对每章起止页后分别保存或打包。',accept:['pdf'],one:true},
  {id:'pdfexcel',title:'PDF 表格转 Excel',group:2,from:'pdf',to:'excel',type:'X',formats:'框选表格 · 导出 XLSX',info:'提取可选中文字组成的表格，每页导出一个工作表。',accept:['pdf'],one:true},
  {id:'organize', title:'整理 PDF 页面', group:4,from:'pdf',type:'LayoutGrid',formats:'调序、旋转、复制、删除',info:'点选页面编辑，拖动右上角手柄调序。',accept:['pdf'],one:true},
  {id:'pdftext', title:'PDF 提取文字', group:2,from:'pdf',type:'TextSearch',formats:'复制文字或保存 TXT',info:'优先读取原有文字，扫描页可在本机识别。每份 PDF 导出一份 TXT。',accept:['pdf']},
  {id:'ppt', title:'PPT 转 PDF', group:1, from:'ppt', to:'pdf', type:'P', formats:'PPT / PPTX',
   info:'每张幻灯片转为一页 PDF。动画和视频只保留静态画面。', accept:['ppt','pptx']},
  {id:'word', title:'Word 转 PDF', group:1, from:'word', to:'pdf', type:'W', formats:'DOC / DOCX',
   info:'转换文字、图片和表格。分页可能因字体替换而改变。',accept:['doc','docx']},
  {id:'excel', title:'Excel 转 PDF', group:1, from:'excel', to:'pdf', type:'X', formats:'XLS / XLSX',
   info:'按工作表顺序排版。请先在原表中保存最新的公式结果。', accept:['xls','xlsx']},
  {id:'imgpdf', title:'图片转 PDF', group:1, from:'image', to:'pdf', type:'Image', formats:'多图合并 · 可搜索文字',
   info:'按列表顺序排版，每张图片占一页。透明区域会铺上白色。',accept:pics},
  {id:'docx', title:'PDF 转 Word', group:2, from:'pdf', to:'word', type:'W', formats:'导出 DOCX',info:'提取文字或逐页保存原貌。扫描件可使用本机文字识别。',accept:['pdf']},
  {id:'pptx', title:'PDF 转 PPT', group:2, from:'pdf', to:'ppt', type:'P', formats:'导出 PPTX',info:'每页生成一张幻灯片。可保留原貌或提取可编辑的文字框。',accept:['pdf']},
  {id:'pdfimg', title:'PDF 转图片', group:2, from:'pdf', to:'image', type:'Image', formats:'JPG / PNG',info:'每页保存为一张图片，多页可一次打包下载。',accept:['pdf']},
  {id:'imgfmt', title:'图片格式转换', group:3, from:'image', to:'image', type:'Images', formats:'JPG / PNG / WebP',info:'转换照片和截图。PNG、WebP 可以保留透明背景。',accept:pics},
  {id:'compress', title:'图片压缩', group:3, from:'compress', type:'Minimize2',formats:'调整质量与尺寸',info:'缩小图片体积，可限制长边像素。导出前可对比文件大小。',accept:pics},
  {id:'ocr', title:'图片提取文字', group:3,from:'ocr',type:'ScanText', formats:'识别中英文', info:'在设备上识别简体中文和英文印刷体，结果可以复制或保存。',accept:pics},
  {id:'merge', title:'合并 PDF', group:4,from:'merge',type:'Combine',formats:'多份合为一份',info:'按列表顺序合并全部页面。新文件不保留原文档的数字签名和交互表单。',accept:['pdf']},
  {id:'extract', title:'提取 PDF 页面', group:4,from:'extract',type:'Files',formats:'选择页码或拆分',info:'按指定顺序抽取页面，或将每一页保存为单独的 PDF。',accept:['pdf']},
  {id:'office', title:'文档转 PDF', group:1,from:'word',to:'pdf',type:'W',formats:'Word / Excel / PPT',info:'批量将文档转换为 PDF，可以单独保存或合并。',accept:offices, hidden:true}
]
export const toolOf = id => tools.find(t=>t.id===id)
export const ext = name => (name || '').split('.').pop().toLowerCase().trim()
export const stem = name => (name || '').replace(/\.[^.]*$/,'')
function shorten(value,space=200,chars=65) {
  let n=0,copy=''
  for(const c of value){
    const u=c.codePointAt(0)
    space-=u<128?1:u<2048?2:u<65536?3:4
    if(space<0||++n>chars) break
    copy+=c
  }
  return copy.trim().replace(/[. ]+$/,'')
}
export function safeName(name) {
  const clean=(name||'').normalize('NFC').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g,'_').trim().replace(/^[. ]+/,'')
  const base=shorten(clean)||'纸舟转换'
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)?'_'+base:base
}
export function outName(name, suffix, format) {
  const clean=safeName(stem(name))
  // Preserve page numbers even when the original filename was very long.
  const base=shorten(clean,200-new TextEncoder().encode(suffix).byteLength,65-[...suffix].length)
  return safeName(base+suffix)+'.'+format
}
export function uniqueName(name, used) {
  let out=name, n=2
  while (used.has(out.toLowerCase())) out=stem(name)+' ('+(n++)+').'+ext(name)
  used.add(out.toLowerCase())
  return out
}
export const fmt = size => {
  if (!Number.isFinite(size)) return '未知大小'
  if (size<1024) return size+' B'
  if (size<MB) return (size/1024).toFixed(size<102400?1:0)+' KB'
  return (size/MB).toFixed(1)+' MB'
}
export function candidates(list) {
  const kinds=new Set(list.map(f=>ext(f.name)))
  const matching=tools.filter(t=>!t.hidden && (!t.one||list.length===1) && [...kinds].every(k=>t.accept.includes(k)))
  if (!matching.length && [...kinds].every(k=>offices.includes(k))) return [toolOf('office')]
  return matching
}
export function pageList(value, count,limit=10000) {
  if (!Number.isInteger(count)||count<=0) throw new Error('没有可导出的页面。')
  const tooMany=()=>{throw Error('一次最多处理 '+limit+' 页，请缩小页码范围，分批导出。')}
  if(!Number.isSafeInteger(limit)||limit<1)throw Error('无效的页数上限。')
  const clean = String(value||'').normalize('NFKC').replace(/[，、；;]/g,',').replace(/[—–－~～至]/g,'-').replace(/\s*([,-])\s*/g,'$1').trim()
  if (!clean) {
    if(count>limit)tooMany()
    return Array.from({length:count},(_,i)=>i+1)
  }
  if (!/^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(clean) || clean.length>500) throw new Error('页码格式有误，请按 1-3,5 的格式填写。')
  const result = new Set()
  for (const item of clean.split(',')) {
    const [a,b=a]=item.split('-').map(Number)
    if (a>count||b>count||a<1||b<1) throw new Error('文件共 '+count+' 页，所选页码超出范围。')
    if (a>b) throw new Error('页码范围需要从小到大，如 2-5。')
    if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||b-a+1>limit)tooMany()
    for(let p=a;p<=b;p++){result.add(p);if(result.size>limit)tooMany()}
  }
  return [...result]
}
export function friendly(e) {
  const m = String(e?.message || e || '')
  if (/password|encrypted|encrypt|protected|wrongpassword|口令/i.test(m)) return '文件有密码或受保护。请先用原应用打开并另存一份未加密的副本。'
  if (/invalid pdf|pdf header|xref|trailer|no pdf|missing pdf|pdf structure|startxref|pdf file is empty/i.test(m)) return '无法读取 PDF，请确认文件完整且可以正常打开。'
  if (/memory|allocation|length out of range|large array|out of bounds|array buffer|too big|stack size/i.test(m)) return '设备可用内存不足。请减小文件、降低清晰度或分批处理。'
  if (/[\u3400-\u9fff]/.test(m) && m.length<160) return m
  if (/bad|corrupt|zip|invalid|unknown|unrecognized|not recognized|reader recognizes/i.test(m)) return '文件内容与格式不符或已损坏，请在原应用中重新另存后重试。'
  return '无法转换这个文件，请检查是否完整，或在原应用中另存新版格式再试。'
}
export function imageSize(width,height,edge=0,limit=24000000) {
  if (!(width>0&&height>0&&Number.isFinite(width*height))) throw new Error('图片尺寸无效。')
  const scale=Math.min(1,(edge || 8192)/Math.max(width,height),Math.sqrt(limit/(width*height)))
  return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))]
}
export const defaults = id => ({
  range:'', includeHidden:false, merge:id==='imgpdf', single:false,
  aspect:'auto', paper:'auto', margin:0, fit:true, docMode:'edit', pptMode:'visual',
  imgType:id==='pdfimg'?'png':'jpg', quality:id==='compress'?76:92,
  edge:id==='compress'?2560:0, dpi:144, scanLang:'both', ocrType:'txt',
  pdfName:'', tab:'all',targetKB:0,scanCrop:false,scanClean:false,zipPages:id==='chapters',
  chapterLevel:null,tableArea:null,tableColumns:[],numbers:true,
  engine:'light',pixelLimit:16000000,pdfCompression:'balanced',
  textMode:'auto',pageLabels:false,searchable:false
})
export const pause = ms=>new Promise(resolve=>setTimeout(resolve,ms))
export const namedAbort = ()=>new DOMException('已取消','AbortError')
export function check(signal) { if (signal?.aborted) throw namedAbort() }
export function escapeXML(text) {
  return String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
    .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]))
}
