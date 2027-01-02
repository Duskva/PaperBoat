import { escapeXML as esc } from './core.mjs'
import { icon } from './art.mjs'
import { officeIDs } from './convert.mjs'
import { extraSupported } from './office-extra.mjs'

export function options(id,opt,files){
  const row=(title,control,help='')=>`<div class="setting"><div class="rowtop"><span class="label">${title}</span>${control}</div>${help?'<small>'+help+'</small>':''}</div>`
  const choices=(title,key,items,help='')=>{
    const buttons=Object.entries(items).map(([value,label])=>`<button data-choice="${key}" data-value="${value}" class="choice" aria-pressed="${String(opt[key])===value}">${label}</button>`).join('')
    return row(title,`<div class="choices" role="group" aria-label="${title}">${buttons}</div>`,help)
  }
  const toggle=(title,key,help='')=>row(title,`<button class="switch" role="switch" data-toggle="${key}" aria-label="${title}" aria-checked="${!!opt[key]}"><span></span></button>`,help)
  const input=(title,key,placeholder,suffix='',explain='')=>row(title,`<label class="inline-input"><input type="text" aria-label="${title}" placeholder="${placeholder}" value="${esc(opt[key])}" maxlength="${key==='range'?500:64}" data-field="${key}" spellcheck="false" autocomplete="off">${suffix}</label>`,explain)
  const quality=()=>row('图片质量',`<div class="quality"><input type="range" min="20" max="100" step="1" aria-label="图片质量" value="${opt.quality}" data-field="quality"><output>${opt.quality}%</output></div>`,'质量越低，文件通常越小。')
  const range=(hint='')=>input('页码范围','range','留空表示全部','','例如 1-3,5。'+(files.length>1?'同一范围用于每份文件。':'从第 1 页开始，重复页码只保留一次。')+hint)
  const dpi=()=>choices('清晰度','dpi',{96:'标准',144:'高清',216:'超清'},'当前为 '+opt.dpi+' dpi。超大页面会按设备上限缩小。')
  const merge=()=>toggle('合并为一份 PDF','merge','按文件列表顺序排列，关闭后将逐份导出。')
  const lang=()=>choices('识别语言','scanLang',{both:'中英混合',chi:'简体中文',eng:'英文'},'建议使用清晰的正面印刷稿。手写、倾斜、繁体和复杂表格容易误识别。')
  const zip=()=>toggle('直接打包为 ZIP','zipPages','逐页写入压缩包，可减少内存占用。开启后不再逐页预览，任一文件出错需整批重试。')
  let s=''
  if(officeIDs.includes(id)){
    if(globalThis.PaperBoat?.officeKit?.()){
      if(!extraSupported())s+=row('转换引擎','<span>轻量</span>','系统 WebView 暂不支持增强模式。更新系统 WebView 后可再试。')
      else if(opt.pixelLimit<16000000)s+=row('转换引擎','<span>轻量</span>','目前可用内存较少，增强模式已停用。')
      else s+=choices('转换引擎','engine',{light:'轻量',extra:'增强 · 实验'},opt.engine==='extra'?'使用本机 LibreOffice，内存占用较高。建议先试一份小文件，遇到问题可切回轻量。':'轻量模式适合日常使用。复杂排版可尝试增强模式。')
    }
    if(id==='ppt'||(id==='office'&&files.some(f=>/\.pptx$/i.test(f.name))))s+=toggle('包含隐藏页','includeHidden','适用于 PPTX。关闭时按可见页序号选页。旧版 PPT 请核对隐藏页。')
    if(id==='excel'||(id==='office'&&files.some(f=>/\.xlsx?$/i.test(f.name)))){
      if(opt.engine==='extra')s+=row('表格排版','<span>原打印设置</span>','沿用工作簿的打印区域、方向和分页设置。可在预览里核对页数。')
      else{
        s+=choices('纸张方向','aspect',{auto:'原设置',portrait:'纵向',landscape:'横向'})
        s+=toggle('整表按一页宽度排版','fit','列多时字体会缩小，行数多时仍会纵向分页。')
      }
    }
    s+=range('选取部分页面或调整页序时，不保留批注、外链、书签和附件。')
    if(files.length>1)s+=merge()
  }
  if(id==='pdfcompress'){
    const modes=[
      ['lossless','无损','保留图像质量，适合图纸和精细文字。'],
      ['balanced','均衡','适度压缩图片，适合日常文档和扫描件。'],
      ['small','小体积','进一步缩小图片，细小文字可能变模糊。']
    ]
    s+=`<div class="setting"><div class="levels" role="group" aria-label="压缩方式">${modes.map(([value,title,detail])=>`<button data-choice="pdfCompression" data-value="${value}" aria-pressed="${opt.pdfCompression===value}"><i></i><span><b>${title}</b><small>${detail}</small></span></button>`).join('')}</div></div>`
    s+=`<p class="compression-help">可批量压缩，完成后可对比原稿。纯文字或已压缩过的 PDF 可能无法再缩小。请使用未加密、无表单和数字签名的副本。</p>`
  }
  if(id==='imgpdf'){
    if(files.length>1)s+=merge()
    s+=toggle('生成可搜索 PDF','searchable','识别印刷文字，保留图片原貌。未识别到文字的页面只保留图片。')
    if(opt.searchable)s+=lang()
    s+=toggle('自动裁边纠偏','scanCrop','适合四角完整、背景有对比的纸张。识别不准时会保留原图，请预览核对边缘。')
    s+=toggle('提亮纸张','scanClean','减轻阴影，增强文字对比。建议彩色照片关闭此项。')
    s+=choices('页面大小','paper',{auto:'跟随图片',a4:'A4 自适应',portrait:'A4 纵向',landscape:'A4 横向'})
    s+=choices('页面留白','margin',{0:'无',5:'5 mm',10:'10 mm',20:'20 mm'})
    s+=choices('画质','quality',{70:'小体积',85:'均衡',92:'高清'})
  }
  if(id==='merge'||(opt.merge&&files.length>1))s+=input('文件名称','pdfName',id==='merge'||id==='imgpdf'?'默认按首个文件命名':'文档合并','.pdf')
  if(id==='pptx'){
    s+=choices('导出方式','pptMode',{visual:'保留原貌',edit:'可编辑文字'},opt.pptMode==='visual'?'每页转成整张图片，适合展示，文字不可单独编辑。':'常规文字转为文本框，其余内容为背景图。复杂页面可能退回整页图片。')
    s+=range()+dpi()
  }
  if(id==='docx'){
    s+=choices('导出方式','docMode',{edit:'可编辑',scan:'扫描识别',visual:'保留原貌'},{edit:'重建可选中的文字和段落。扫描件请选择「扫描识别」。',scan:'使用 OCR 生成可编辑文字，无法复原图片和复杂排版。',visual:'把每页作为图片放入 Word，文字不可单独编辑。'}[opt.docMode])
    if(opt.docMode==='scan')s+=lang()
    s+=range()
    if(opt.docMode==='visual')s+=dpi()
  }
  if(id==='pdfimg'){
    s+=choices('图片格式','imgType',{png:'PNG',jpg:'JPG'})
    s+=zip()
    s+=range()+dpi()
    if(opt.imgType==='jpg')s+=quality()
  }
  if(id==='pdftext'){
    s+=choices('提取方式','textMode',{auto:'自动',native:'仅文字层',scan:'全部识别'},{
      auto:'只对没有可读文字的页面做识别。若只提取到页眉或页码，改用「全部识别」。',
      native:'直接读取可选中的文字，跳过纯图片页，速度较快。',
      scan:'每页都按图片识别，适合扫描件或文字层乱码的文件。'
    }[opt.textMode])
    if(opt.textMode!=='native')s+=lang()
    s+=range()+toggle('标注原页码','pageLabels','在每页文字前标注原 PDF 页码，便于对照。')
    s+='<p class="compression-help">每份最多提取 350 页，其中最多识别 60 页。分栏和表格的阅读顺序可能变化。</p>'
  }
  if(id==='chapters'||id==='pdfexcel'){
    const chap=id==='chapters'
    return '<h2>'+icon(chap?'BookOpen':'Columns3',18)+(chap?'分章说明':'提取说明')+'</h2><div class="setting"><p class="compression-help">'+
      (chap?'请选带有可点击书签的 PDF。书签之前的页面会保留为前言，同一页上的多个书签合为一章。':'适合文字可选中的规则表格。打开后可框选区域、调整分列、核对提取结果，再下载 Excel 文件。')+
      '</p><small>'+(chap?'印在页面上的目录不属于书签。没有书签时请使用「提取 PDF 页面」。':'纯扫描件暂不支持直接转表格。一次最多选择 200 页，每页提取一张表。')+'</small></div>'
  }
  if(id==='organize'){
    return '<h2>'+icon('LayoutGrid',18)+'整理说明</h2><div class="setting"><p class="compression-help">一次打开一份 PDF，原稿和结果各不超过 500 页。编辑过程中可以撤销或重做。</p><small>请使用无密码、无签名和表单的普通副本。导出不保留批注、外部链接、书签或附件。</small></div>'
  }
  if(id==='compress'||id==='imgfmt'){
    s+=choices('输出格式','imgType',id==='compress'?{jpg:'JPG',webp:'WebP'}:{jpg:'JPG',png:'PNG',webp:'WebP'},opt.imgType==='jpg'?'透明区域将使用白色背景。':'保留透明背景。')
    if(id==='compress')s+=row('目标大小',`<label class="inline-input"><input aria-label="目标大小" type="text" inputmode="numeric" maxlength="5" data-field="targetKB" value="${esc(String(opt.targetKB||''))}" placeholder="不限制">KB</label>`,'可填 1 至 81920。以设置的质量为上限，必要时会缩小尺寸。')
    if(opt.imgType!=='png')s+=quality()
    s+=choices('最长边','edge',{0:'原尺寸',1280:'1280',1920:'1920',2560:'2560'},'单位为像素。小图不放大，超过 '+opt.pixelLimit/10000+' 万像素会等比例缩小。')
  }
  if(id==='ocr')s+=lang()+choices('保存为','ocrType',{txt:'纯文本 TXT',docx:'Word 文档'})
  if(id==='extract'){
    s+=range()+toggle('逐页拆分','single','关闭时，所有选择的页面合成一份 PDF。')
    if(opt.single)s+=zip()
    s+='<p class="compression-help">仅保留同一份结果内的常见页面跳转。批注、外链、书签和附件会移除。请保留原稿，勿用提取功能清除敏感信息。</p>'
  }
  return `<h2>${icon('SlidersHorizontal',18)}转换设置</h2>${s}`
}
