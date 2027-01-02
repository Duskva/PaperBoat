import {tools,toolOf,categories,candidates,ext,fmt,MB,MIME,defaults,escapeXML as esc,friendly,pause,version} from './core.mjs'
import {icon,fileArt,toolArt,mark,art} from './art.mjs'
import {nativeAndroid,nativeMac,licenses,freeModules} from './resources.mjs'
import {observeThumbnails,stopThumbnails} from './thumbnails.mjs'
import {transfer,canShare} from './transfer.mjs'
import {batch,allZip} from './convert.mjs'
import {options} from './options.mjs'
import {openPDF,renderPage} from './pdf.mjs'
import {photoCanvas,dropCanvas} from './images.mjs'
import {historyState,storeHistory,recordJob} from './history.mjs'
import {reorder} from './reorder.mjs'
import {pageEditor} from './page-editor.mjs'
import {pdfWorkspace} from './pdf-workspace.mjs'

const $=s=>document.querySelector(s)
const main=$('#app'),modal=$('#modal'),picker=$('#picker')
const mobile=()=>matchMedia('(max-width:700px)').matches
const supported=[...new Set(tools.flatMap(t=>t.accept))]
const themeSystem=matchMedia('(prefers-color-scheme:dark)')
let isDark=themeSystem.matches,manualTheme=false
let mode='home',group=0,id=null,files=[],opt={},results=[],errors=[],warnings=[],job=null
let selected=[],dialogKind='',toastTime,preview=null,transferring=false,dragDepth=0,homeY=0
let saved=new Set()
let editor=null
function pixelBudget(){
  if(!nativeAndroid)return 16000000
  return [6000000,10000000,16000000][PaperBoat.memoryTier?.()]||16000000
}
globalThis.boatLowMemory=()=>{
  stopThumbnails(true)
  if(!preview&&!job&&!editor)freeModules()
}
let capturing=false
function clearResults(){
  for(const r of results)r.dispose?.()
  results=[]
}
function clearPhotos(){
  capturing=false
  if(nativeAndroid)PaperBoat.clearCaptures?.()
}
const tool=()=>toolOf(id)
const iconButton=(action,item,title,extra='',size=18)=>`<button class="icon-btn" data-action="${action}" title="${title}" aria-label="${title}" ${extra}>${icon(item,size)}</button>`
const textButton=(action,txt,ico='',cls='sub',extra='')=>`<button data-action="${action}" class="${cls}" ${extra}>${ico?icon(ico,cls.includes('primary')?19:17):''}${txt}</button>`
function toast(s,time=3400){
  const box=$('#toast')
  box.textContent=s;box.hidden=false;clearTimeout(toastTime)
  toastTime=setTimeout(()=>box.hidden=true,time)
}
function drawHeader(){
  document.documentElement.classList.toggle('dark',isDark)
  if(nativeAndroid) globalThis.PaperBoat.theme(isDark)
  $('meta[name=theme-color]').content=isDark?'#121c1b':'#f6f8f9'
  $('#mast').innerHTML=`<div class="shell topbar">
    <button class="brand" aria-label="纸舟首页" data-action="home">${mark}<b>纸舟</b><span>文件转换</span></button>
    <div class="utilities"><button class="status" data-action="privacy" aria-label="本机处理说明">${icon('ShieldCheck',17,2)}本机处理</button>
    <i class="divider"></i>
    ${mode==='home'?iconButton('history','History','转换记录','',19):''}
    ${iconButton('theme',isDark?'Sun':'Moon',isDark?'切换浅色':'切换深色','',19)}
    <button class="help-btn" data-action="help" aria-label="使用帮助">${icon('CircleHelp',19)}<span>帮助</span></button></div></div>`
}
themeSystem.addEventListener?.('change',e=>{if(!manualTheme){isDark=e.matches;drawHeader()}})
function draw(content,top=true) {
  $('#toast').hidden=true
  editor?.close()
  stopThumbnails()
  main.innerHTML=content
  if(top){window.scrollTo(0,0);main.focus({preventScroll:true})}
}
function showHome(reset=true){
  closeModal()
  editor?.close();editor=null
  clearResults();clearPhotos()
  if(nativeAndroid)freeModules()
  mode='home';files=[];selected=[];opt={};results=[];errors=[];warnings=[];id=null;saved.clear()
  drawHeader()
  draw(`<div class="shell home">
    <section class="hero" data-action="choose" aria-label="添加文件">
      ${art}
      <div class="hero-copy">
        <h1><span class="desk">把文件拖到这里</span><span class="phone">开始转换</span></h1>
        <p><span class="desk">支持 PPT、Word、Excel、PDF 和图片</span><span class="phone">自动匹配可用工具</span></p>
        <div class="hero-actions">${textButton('choose','选择文件','Plus','primary pick')}<span>可批量添加</span></div>
      </div>
    </section>
    <section class="tools">
      <div class="section-heading"><h2>转换工具</h2>
      <div class="tabs" role="group" aria-label="筛选工具">${categories.map((c,i)=>`<button data-action="tab" data-pos="${i}" aria-pressed="${i===group}">${c}</button>`).join('')}</div></div>
      <div id="grid" class="grid"></div>
    </section>
    <footer>${icon('LockKeyhole',14)} 文件在本机转换，不上传原件</footer>
  </div>`,reset)
  showTiles()
  if(!reset) window.scrollTo(0,homeY)
}
function tile(t){
  return `<button data-action="tool" data-id="${t.id}" class="tool" aria-label="${t.title}">
    ${toolArt(t)}<span class="tile-info"><b>${t.title}</b><small>${nativeAndroid&&t.id==='imgpdf'?'拍照扫描 · 多图合并':t.formats}</small></span>${icon('ChevronRight',17)}</button>`
}
function showTiles(){
  document.querySelectorAll('.tabs button').forEach((b,i)=>b.setAttribute('aria-pressed',i===group))
  $('#grid').innerHTML=tools.filter(t=>!t.hidden&&(!group||t.group===group)).map(tile).join('')
}
function startTool(key,added=[]){
  if(mode==='home')homeY=window.scrollY
  editor?.close();editor=null
  closeModal();mode='tool';id=key;opt=defaults(id);files=added;results=[];errors=[];saved.clear()
  drawHeader()
  opt.pixelLimit=pixelBudget()
  drawTool()
}
const pickerHint=()=>tool().accept.length>6?'JPG、PNG、WebP、HEIC 等常用图片':tool().accept.join('、').toUpperCase()
function pick(){
  if(mode!=='home'&&mode!=='tool')return
  if(editor){toast('请先移除当前 PDF 再选择文件。');return}
  const list=id?tool().accept:supported
  picker.multiple=!tool()?.one
  picker.accept=nativeAndroid?'':list.flatMap(k=>['.'+k,MIME[k]]).filter(Boolean).join(',')
  picker.value=''
  picker.click()
}
picker.addEventListener('change',()=>{
  const input=[...picker.files];picker.value=''
  if(capturing&&input.length&&id==='imgpdf'&&!files.length){opt.scanCrop=true;opt.scanClean=true}
  capturing=false
  if(input.length)addFiles(input)
})
picker.addEventListener('cancel',()=>{capturing=false})
function addFiles(incoming){
  if(!['home','tool'].includes(mode))return
  if(tool()?.one&&(files.length||incoming.length!==1)){
    toast(files.length?'请先移除当前 PDF 再添加文件。':'一次只能处理一份 PDF，请选择一个文件。');return
  }
  const prev=mode==='tool'?files:[]
  const all=[...prev]
  const note=[]
  let sum=prev.reduce((s,f)=>s+f.size,0)
  for(const f of incoming) {
    let reason=''
    if (!supported.includes(ext(f.name))) reason='暂不支持此格式'
    else if(id&&!tool().accept.includes(ext(f.name)))reason='不适用于当前工具'
    else if(!f.size)reason='空文件'
    else if(f.size>80*MB)reason='单份文件不能超过 80 MB'
    else if(sum+f.size>180*MB)reason='本批次超过 180 MB'
    else if(all.length>=50)reason='每次最多 50 份'
    else if(all.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified))reason='已添加'
    if(reason){note.push({name:f.name,msg:reason});continue}
    all.push(f);sum+=f.size
  }
  if(!all.length||all.length===prev.length){
    if(note.length)dialog('未添加文件',`<div class="help-text"><p>${id?'此工具支持 '+pickerHint()+'。':'支持 PPT、PPTX、DOC、DOCX、XLS、XLSX、PDF 和常见图片。'}</p>${noteList(note)}</div>`)
    return
  }
  warnings=note
  if (mode==='tool'){files=all;drawTool(false);return}
  const choices=candidates(all)
  if (choices.length===1)return startTool(choices[0].id,all)
  if (!choices.length){
    dialog('请按类型分批添加','<div class="help-text"><p>文档、PDF 和图片需要不同的处理方式。可同时添加多份 Office 文件，或多选同类文件。</p></div>')
    return
  }
  selected=all
  dialog('选择转换方式',`<p class="select-summary">已选择 ${all.length} 份文件 · ${fmt(sum)}</p><div class="shortlist">${choices.filter(t=>!(t.id==='merge'&&all.length<2)).map(tile).join('')}</div>`,'choose')
}
function noteList(notes){
  return `<ul class="notelist">${notes.slice(0,6).map(w=>'<li><bdi>'+esc(w.name)+'</bdi> · '+esc(w.msg)+'</li>').join('')}${notes.length>6?'<li>共 '+notes.length+' 份文件未添加</li>':''}</ul>`
}
function noticeBox(){
  const gif=files.some(f=>ext(f.name)==='gif')
  if(!warnings.length&&!gif)return ''
  return `<div class="warn">${gif?'动图只处理第 1 帧。':''}${warnings.length?'以下文件未添加'+noteList(warnings):''}</div>`
}
function fileRow(f,i){
  const name=esc(f.name)
  const mobileThumb=['jpg','jpeg','png','webp','bmp','gif','avif'].includes(ext(f.name))
  const img=mobileThumb?`<img alt="" data-thumb="${i}" loading="lazy">`:''
  const extra='data-pos="'+i+'"'
  const showMoves=files.length>1
  return `<li class="item">
    ${showMoves?'<span class="order grip" title="长按拖动排序">'+icon('GripVertical',16)+(i+1)+'</span>':''}
    <div class="item-art">${fileArt(ext(f.name))}${img}</div>
    <span class="filename"><bdi title="${name}">${name}</bdi><small>${fmt(f.size)}</small></span>
    <span class="actions">
    ${showMoves?iconButton('up','ArrowUp','上移',extra+(i?'':' disabled'),16)+iconButton('down','ArrowDown','下移',extra+(i===files.length-1?' disabled':''),16):''}
    ${iconButton('remove','X','移除',extra,18)}
    </span>
  </li>`
}
function drawTool(top=true) {
  mode='tool'
  const t=tool()
  if((id==='chapters'||id==='pdfexcel')&&files.length){
    editor??=pdfWorkspace(id,files[0],opt)
    draw(`<div class="shell work pdf-work">
      <button class="back" data-action="home">${icon('ArrowLeft',17)}全部工具</button>
      <div class="tool-title">${toolArt(t)}<div><h1>${t.title}</h1><p>${t.info}</p></div></div>
      <div class="plan-file">${fileArt('pdf')}<span class="filename"><bdi>${esc(files[0].name)}</bdi><small>${fmt(files[0].size)}</small></span>${textButton('clear','移除','X','text muted')}</div>
      <div id="pdf-workbench"></div>
    </div>`,top)
    editor.mount($('#pdf-workbench'))
    return
  }
  if(id==='organize'&&files.length){
    editor??=pageEditor(files[0])
    draw(`<div class="shell work arranging">
      <button class="back" data-action="home">${icon('ArrowLeft',17)}全部工具</button>
      <div class="tool-title">${toolArt(t)}<div><h1>${t.title}</h1><p>${t.info}</p></div></div>
      <section class="settings plan">
        <div class="plan-file">${fileArt('pdf')}<span class="filename"><bdi>${esc(files[0].name)}</bdi><small>${fmt(files[0].size)}</small></span>${textButton('clear','移除','X','text muted')}</div>
        <div id="editor"></div>
      </section>
      <div class="plan-export">
        <small>请保留原件。导出不保留批注、外链、书签或附件。最多 500 页。</small>
        ${textButton('run','导出 PDF','FileStack','primary','disabled')}
      </div>
    </div>`,top)
    editor.mount($('#editor'),$('[data-action=run]'))
    return
  }
  const camera=nativeAndroid&&PaperBoat.useCamera&&(id==='imgpdf'||id==='ocr')
  const hint=files.length>1?'共 '+files.length+' 份 · '+fmt(files.reduce((a,f)=>a+f.size,0)):'已选文件'
  draw(`<div class="shell work">
    <button class="back" data-action="home">${icon('ArrowLeft',17)}全部工具</button>
    <div class="tool-title">${toolArt(t)}<div><h1>${t.title}</h1><p>${t.info}</p></div></div>
    <div class="workspace">
      <section class="file-area">${files.length?
        `<div class="file-head"><h2>${hint}</h2>${textButton('choose','添加文件','Plus','text')}</div>
        <ol class="items">${files.map(fileRow).join('')}</ol>
        <div class="file-foot">${files.length>1?'长按左侧或用箭头排序':'<span class="desk">也可拖入文件继续添加</span>'}${textButton('clear','清空列表','Trash2','text muted')}</div>`:
        `<div class="empty-drop" data-action="choose">
          <div class="circle-upload">${icon('Upload',27)}</div><h2>添加需要转换的文件</h2>
          <p>${pickerHint()}</p>${textButton('choose','选择文件','Plus','primary')}
          <small>${t.one?'一次一份 PDF · ':'<span class="desk">拖放或多选文件 · </span>'}每份不超过 80 MB</small>
        </div>`}
        ${camera?textButton('camera',files.length?'继续拍照':id==='imgpdf'?'拍照扫描':'拍照识别','Camera','sub wide take-photo'):''}
        ${noticeBox()}
      </section>
      <div class="side">
        <section class="settings" id="settings">${options(id,opt,files)}</section>
        <div class="execute">
        ${textButton('run',files.length?(id==='merge'?'开始合并':id==='pdfcompress'?'开始压缩':id==='pdftext'?'提取文字':'开始转换'):'选择文件',files.length?(id==='pdfcompress'?'Minimize2':'ArrowRightLeft'):'Plus','primary wide',files.length===1&&id==='merge'?'disabled':'')}
        <div class="below">${files.length===1&&id==='merge'?'再添加一份 PDF 即可合并':icon('ShieldCheck',15)+'不会修改原文件'}</div>
        </div>
      </div>
    </div>
  </div>`,top)
  if(files.length){
    observeThumbnails($('.file-area .items'),files)
    reorder($('.file-area .items'),(from,to,scroll)=>{
      const [f]=files.splice(from,1)
      files.splice(to,0,f);drawTool(false)
      $('.file-area .items').scrollTop=scroll
    })
  }
}
function updateSetting(key,val){
  if(key==='quality'||key==='edge'||key==='dpi'||key==='margin')val=Number(val)
  opt[key]=val
  const config=$('#settings')
  if(config)config.innerHTML=options(id,opt,files)
}
function startView() {
  mode='busy'
  draw(`<div class="shell work narrow"><section class="progress-panel">
    <div class="big-loader">${icon('LoaderCircle',38)}</div><h1>正在${id==='merge'?'合并':id==='pdfcompress'?'压缩':'转换'}</h1>
    <p id="currentFile"></p><div class="track"><progress max="100" value="0" aria-label="转换进度"></progress></div>
    <div class="bar-caption"><span id="jobLabel">准备中</span><b id="percent">0%</b></div>
    <small>请保持应用在前台，转换过程中无需联网。</small>
    ${textButton('cancel','取消转换','','sub')}
  </section></div>`)
}
function updateJob({label,percent,index}){
  if(mode!=='busy')return
  const p=Math.min(100,Math.max(0,Math.round(100*percent)))
  $('#currentFile').textContent=(files.length>1&&id!=='merge'&&!(id==='imgpdf'&&opt.merge)?'('+(index+1)+' / '+files.length+')  ':'')+(files[index]?.name||'')
  $('#jobLabel').textContent=label;$('#percent').textContent=p+'%';$('progress').value=p
}
async function run() {
  if(!files.length){pick();return}
  if(job||mode!=='tool')return
  const limit=pixelBudget()
  if(opt.engine==='extra'&&limit<16000000){
    opt.engine='light';opt.pixelLimit=limit;drawTool()
    toast('当前可用内存不足。已切回轻量模式，确认设置后再开始。',5000);return
  }
  opt.pixelLimit=limit
  if(id==='compress'&&opt.targetKB!==0&&opt.targetKB!==''&&(!/^\d+$/.test(opt.targetKB)||Number(opt.targetKB)<1||Number(opt.targetKB)>81920)){
    $('[data-field=targetKB]').focus();toast('目标大小请填写 1 至 81920 的整数，或留空。');return
  }
  const controller=new AbortController()
  if(id==='organize'&&!editor?.pages)return
  if(editor&&$('[data-action=run]')?.disabled)return
  const closing=editor?.close()
  job=controller;results=[];errors=[];saved.clear()
  startView()
  try{
    await closing
    await pause(35)
    const outcome=await batch(files,id,{...opt,pagePlan:editor?.pages},job.signal,updateJob)
    results=outcome.results;errors=outcome.errors
    await pause(90)
    if(job.signal.aborted) throw new DOMException('取消','AbortError')
  }catch(e){
    if(e?.name==='AbortError'||controller.signal.aborted){
      clearResults()
      drawTool();toast('已取消，原文件没有改动');return
    }
    errors=[{file:files.length===1?files[0]:null,message:friendly(e)}]
  }finally{job=null}
  recordJob(id,results)
  finishView()
}
function resultRow(r,i){
  const format=ext(r.name), label=esc(r.name)
  const previewable=['png','webp','jpg','pdf'].includes(format)||r.text
  const extra='data-pos="'+i+'"'
  return `<li class="item result"><div class="out-info"><div class="item-art">${fileArt(format)}</div>
    <div class="filename"><bdi title="${label}">${label}</bdi>
    <small>${r.details?esc(r.details):''}${r.details?.includes('→')?'':(r.details?' · ':'')+fmt(r.blob.size)} ${r.saving?'<em>节省 '+r.saving+'%</em>':''}</small></div></div>
    <span class="actions">
    ${previewable?(['compress','imgfmt','pdfcompress'].includes(id)?textButton('preview','对比','Columns2','text',extra):textButton('preview',r.text?'查看文字':'预览','Eye','text',extra)):''}
    ${canShare(r)?textButton('share','分享','Share2','text',extra):''}
    ${textButton('save',saved.has(i)?'再次保存':'保存',saved.has(i)?'Check':'Download',results.length===1?'primary':'sub',extra)}
    </span>
    ${r.notice?'<div class="file-note">'+esc(r.notice)+'</div>':''}
  </li>`
}
function finishView(){
  mode='done'
  const ok=results.length>0
  const title=ok?(errors.length?'部分转换完成':id==='merge'?'合并完成':id==='pdfcompress'?(results.some(r=>r.blob.size<r.source.size)?'压缩完成':'已保留原件'):'转换完成'):'未能完成转换'
  const bytes=results.reduce((s,r)=>s+r.blob.size,0)
  const original=id==='pdfcompress'?results.reduce((s,r)=>s+r.source.size,0):0
  const summary=original?results.length+' 份 · '+fmt(original)+' → '+fmt(bytes)+(original>bytes?' · 节省 '+fmt(original-bytes):' · 体积没有减小'):'已生成 '+results.length+' 份文件 · '+fmt(bytes)
  draw(`<div class="shell work completed">
    <button class="back" data-action="resume">${icon('ArrowLeft',17)}返回设置</button>
    <div class="final-head"><div class="success ${ok?'':'bad'}">${icon(ok?'Check':'AlertCircle',30,2.5)}</div>
      <div><h1>${title}</h1><p>${ok?summary:'原文件没有改动，可返回设置后重试。'}</p></div>
      ${results.length>1?textButton('zip','全部保存为 ZIP','Archive','primary'):''}
    </div>
    ${ok?' <ol class="items done-list">'+results.map(resultRow).join('')+'</ol>':''}
    ${errors.length?`<section class="error-panel"><h2>${icon('AlertCircle',19)}需要检查的文件</h2>${errors.map(({file,message})=>`<div class="err-row">${file?'<bdi>'+esc(file.name)+'</bdi>':''}<span>${esc(message)}</span></div>`).join('')}
    ${files.length>1&&opt.merge&&ok?'<p>有文件未能转换，成功的文件已分别列出，未合并。</p>':''}</section>`:''}
    <div class="next">${textButton('new',id==='organize'?'再整理一份':'再转一批','Plus','sub')}${textButton('home','全部工具','ArrowRight','text')}</div>
    ${ok?'<div class="below">'+icon('Info',15)+'关闭前请保存文件，离开后无法找回结果。</div>':''}
  </div>`)
}
async function exportResult(r,index,share=false) {
  if(transferring)return
  transferring=true
  const btn=$('[data-action="'+(index<0?'zip':share?'share':'save')+'"]'+(index<0?'':'[data-pos="'+index+'"]'))
  const old=btn?.innerHTML
  if(btn){btn.disabled=true;btn.innerHTML=icon('LoaderCircle',17)+'准备中'}
  let completed=false
  try{
    if(index<0) r=await allZip(results,v=>{if(btn)btn.textContent='打包 '+Math.round(v*100)+'%'})
    const message=await transfer(r,share,v=>{if(btn)btn.textContent=Math.round(v*100)+'%'})
    if(message)toast(message)
    if(!share && !message?.includes('取消')){
      if(index<0) results.forEach((_,i)=>saved.add(i));else saved.add(index)
      completed=true
    }
  }catch(e){if(e?.name!=='AbortError')toast(friendly(e),4500)}
  finally{
    if(index<0)r?.dispose?.()
    transferring=false
    if(btn){btn.disabled=false;btn.innerHTML=completed&&index>=0?icon('Check',17)+'再次保存':old}
  }
}
function dialog(title,content,kind='plain',cls=''){
  closeModal()
  dialogKind=kind
  modal.className=cls
  modal.innerHTML=`<div class="modal-top"><h2 id="modal-title">${esc(title)}</h2>${iconButton('close','X','关闭')}</div>
  <div class="modal-body">${content}</div>`
  modal.showModal()
}
function closeModal(){
  modal.querySelectorAll('canvas').forEach(dropCanvas)
  if(preview){preview.ctrl.abort();preview.opened?.close?.();if(preview.url)URL.revokeObjectURL(preview.url);preview=null}
  if(modal.open)modal.close()
  if(dialogKind==='choose')selected=[]
  dialogKind='';modal.innerHTML=''
}
function showHistory(){
  const {enabled,records,temporary}=historyState
  const rows=records.map(r=>{
    const t=toolOf(r.id)
    const date=new Date(r.time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
    return `<button class="recent" data-action="tool" data-id="${r.id}">${toolArt(t)}<span><b>${t.title}</b><small>${esc(date)} · ${r.count} 份 · ${fmt(r.size)}</small></span>${icon('ChevronRight',17)}</button>`
  }).join('')
  dialog('转换记录',`<div class="rowtop"><b>记录最近的转换</b><button id="remember" class="switch" data-action="remember" role="switch" aria-label="记录最近的转换" aria-checked="${enabled}"><span></span></button></div>
    <div class="help-text"><p>仅在本机记录最近 20 次转换的工具、时间、结果数量和大小。不会保留文件名或内容，关闭即清空。${temporary?'当前环境仅在本次打开期间有效。':''}</p></div>
    ${!enabled?'':rows?`<div class="file-head"><small>点击可再次使用该工具</small>${textButton('forget','清空记录','Trash2','text muted')}</div>${rows}`:'<div class="no-records">还没有转换记录</div>'}`,'history')
}
function help(kind){
  if(kind==='privacy'){
    dialog('文件只在本机处理',`<div class="help-text">
    <h3>本机转换</h3><p>不需要账号或网络。应用不上传原件。首页的转换记录默认关闭，可随时清空。记录不含文件名和内容。</p>
    <h3>拍照与打包</h3><p>安卓调用系统相机，照片和逐页生成的 ZIP 暂存在应用缓存中，离开任务时清理。相机应用自身可能另存照片。</p>
    <h3>临时文件</h3><p>返回首页会清空当前任务。安卓保存或分享时会在应用缓存中临时写入结果。保存结束后清除保存缓存，分享副本将在过期后再次打开应用或再次分享时清理。</p>
    <h3>保存和分享</h3><p>请留意系统选择的目录。选择云盘、同步目录或其他应用时，数据由所选服务处理。发给他人前请核对结果和文档属性。</p></div>`);return
  }
  dialog('使用帮助',`<div class="help-text">
    <h3>如何转换</h3><p>先选文件，纸舟会列出可用工具。也可以先点工具，再添加文件。调整设置后开始转换，完成后点「保存」。多份结果可以打包成 ZIP。</p>
    <h3>按书签分章</h3><p>选择文档实际包含的书签层级，点章节查看起始页。第一个书签之前的内容保存为前言。可直接保存 ZIP，或关闭打包来逐章预览和保存。</p>
    <h3>PDF 表格转 Excel</h3><p>文字型 PDF 可自动分列。页面有多张表时请框选一张。在「调列」模式点空白处加线、拖动移动、点线删除。手工选区和列线按相对位置应用于所有选中页。不同版式请分次导出。纯扫描件请用「PDF 提取文字」识别。</p>
    <h3>整理 PDF 页面</h3><p>点按缩略图选择页面，拖动手柄或用前移、后移调整顺序。多选后可批量旋转、复制或删除。可撤销最近 50 步。导出后请核对批注和链接，保留原件。</p>
    <h3>查找与复制文字</h3><p>在「图片转 PDF」里开启「生成可搜索 PDF」，保存后用 PDF 阅读器搜索。文字按行定位，单字高亮可能略偏。「PDF 提取文字」可直接复制或保存 TXT。扫描件若只提取出页码，请选「全部识别」。</p>
    <h3>PDF 压缩</h3><p>照片较多的 PDF 通常能省下更多空间。「无损」保留图像质量，「均衡」和「小体积」会降低部分图片的清晰度。请点「对比」，在同一页切换原稿和压缩结果，核对小字、印章和图片。</p>
    <h3>在哪里找到结果</h3><p>${nativeAndroid||nativeMac?'在系统保存窗口选择一个文件夹，记住保存位置。':'浏览器会把结果保存到下载目录或询问保存位置。请查看浏览器的下载列表。'}退出前请先保存。</p>
    <h3>文档排版</h3><p>支持 PPT、PPTX、DOC、DOCX、XLS、XLSX。复杂图表、公式、字体、分页和母版可能变化。请在预览中核对隐藏页、工作表、签名和批注等内容。加密文档请先在原软件中另存为未加密的副本。</p>
    <h3>扫描件与文字识别</h3><p>要编辑扫描文字，选择「PDF 转 Word」中的「扫描识别」。只求版面一致，请选「保留原貌」。OCR 适合简体中文和英文印刷体，须手动校对。</p>
    <h3>设备与文件大小</h3><p>每批最多 50 份、合计 180 MB，单份不超过 80 MB。内存不足可拆成几批，调低清晰度或按页转换。超大图片导出时可能缩小，动图只处理第一帧。建议使用新版系统浏览器。</p>
    <div class="help-links">${textButton('privacy','本机处理说明','ShieldCheck','text')}${textButton('licenses','开源许可','FileText','text')}</div><small>纸舟 · 版本 ${version}</small></div>`)
}
async function comparison(r,state){
  const pane=$('#preview')
  const original=await photoCanvas(r.source,1600,r.blob.type==='image/jpeg',state.ctrl.signal)
  if(preview!==state){dropCanvas(original);return}
  const stack=document.createElement('div')
  stack.className='comparison'
  stack.append(original)
  pane.replaceChildren(stack)
  const output=await photoCanvas(r.blob,1600,false,state.ctrl.signal)
  if(preview!==state){dropCanvas(output);return}
  stack.append(output)
  const line=document.createElement('i');stack.append(line)
  const footer=$('#pager')
  footer.classList.add('compare-controls')
  footer.innerHTML=`<div><span>原图 · ${fmt(r.source.size)}</span><span>结果 · ${fmt(r.blob.size)}</span></div>
    <input type="range" aria-label="滑动对比原图和结果" min="0" max="100" value="50"><small>左右滑动对比 · 预览最长边 1600 像素</small>`
  const slider=footer.querySelector('input')
  const sync=()=>stack.style.setProperty('--split',slider.value+'%')
  slider.oninput=sync
  const slide=e=>{
    const rect=stack.getBoundingClientRect()
    slider.value=(e.clientX-rect.left)*100/rect.width;sync()
  }
  stack.onpointerdown=e=>{stack.setPointerCapture(e.pointerId);slide(e)}
  stack.onpointermove=e=>{if(stack.hasPointerCapture(e.pointerId))slide(e)}
}
function previewDialog(title){
  dialog(title,`<div class="preview-pane" id="preview"><p>正在读取…</p></div><div class="preview-foot" id="pager"></div>`,'preview','preview-modal')
}
async function showPreview(r,i){
  previewDialog(r.name)
  const state={ctrl:new AbortController(),idx:1,zoom:false,r,i}
  preview=state
  try {
    if(id==='compress'||id==='imgfmt'){
      await comparison(r,state)
    }else if(r.text){
      $('#preview').innerHTML='<textarea class="readout" aria-label="识别结果" readonly></textarea>'
      $('.readout').value=r.text
      $('#pager').innerHTML=textButton('copy','复制文字','Copy')
    }else if(ext(r.name)==='pdf'){
      if(id==='pdfcompress'){
        $('#preview').insertAdjacentHTML('beforebegin',`<div class="pdf-sides" role="group" aria-label="对比 PDF">
          <button data-action="side" data-id="original">原稿 · ${fmt(r.source.size)}</button>
          <button data-action="side" data-id="output">压缩后 · ${fmt(r.blob.size)}</button>
        </div>`)
      }
      await openPreviewSide(state,'output')
    }else{
      state.url=URL.createObjectURL(r.blob)
      const img=new Image()
      img.src=state.url;img.alt=r.name
      $('#preview').replaceChildren(img)
      $('#pager').innerHTML=`<span>${esc(r.details||'')} · ${fmt(r.blob.size)}</span>${iconButton('zoom','ZoomIn','切换缩放')}`
    }
  }catch(e){if(preview===state)$('#preview').textContent=friendly(e)}
}
async function openPreviewSide(state,side){
  if(state!==preview||state.loading||side===state.side)return
  const switches=[...modal.querySelectorAll('.pdf-sides button')]
  for(const b of switches){b.setAttribute('aria-pressed',b.dataset.id===side);b.disabled=true}
  state.loading=true
  const pane=$('#preview')
  pane.querySelectorAll('canvas').forEach(dropCanvas)
  pane.innerHTML='<p>正在读取…</p>'
  $('#pager').replaceChildren()
  try{
    // Holding two complete PDFs can exhaust the renderer on a phone.
    await state.opened?.close();state.opened=null
    if(preview!==state)return
    const doc=await openPDF(side==='original'?state.r.source:state.r.blob,state.ctrl.signal)
    if(preview!==state){await doc.close();return}
    state.opened=doc
    state.side=side
    state.idx=Math.min(state.idx,doc.pdf.numPages)
    state.loading=false
    await drawPreview()
  }catch(e){
    state.side=null
    if(preview===state)pane.textContent=friendly(e)
  }finally{
    state.loading=false
    for(const b of switches)b.disabled=false
  }
}
async function drawPreview(){
  const state=preview
  if(!state||!state.opened||state.loading)return
  state.loading=true
  let page
  try{
    const pdf=state.opened.pdf
    const item=state.plan?.[state.idx-1],count=state.plan?.length||pdf.numPages
    page=await pdf.getPage(item?.page||state.idx)
    if(state!==preview)return
    $('#preview').querySelectorAll('canvas').forEach(dropCanvas)
    const c=await renderPage(page,172,state.ctrl.signal,undefined,opt.pixelLimit<=6000000?1600:2160,opt.pixelLimit,item?.turn)
    if(state!==preview){dropCanvas(c);return}
    $('#preview').replaceChildren(c)
    if(item)$('#modal-title').textContent='整理预览 · 原第 '+item.page+' 页'
    $('#pager').innerHTML=iconButton('prev','ChevronLeft','上一页',state.idx<=1?'disabled':'')+
    '<span>'+state.idx+' / '+count+'</span>'+iconButton('next','ChevronRight','下一页',state.idx>=count?'disabled':'')+iconButton('zoom',state.zoom?'ZoomOut':'ZoomIn','切换缩放')
  }catch(e){if(state===preview)$('#preview').textContent=friendly(e)}
  finally{try{page?.cleanup()}catch{}state.loading=false}
}
function leave(key){
  if(transferring){toast('请先完成保存');return}
  if(mode==='busy') {job?.abort();return}
  if(mode==='tool'&&editor?.changed){
    dialog('放弃页面改动？',`<p>离开后将清除本次调整，原 PDF 保持不变。</p><div class="confirm">${textButton('close','继续编辑','','sub')}${textButton('leave','放弃改动','','primary','data-id="'+key+'"')}</div>`,'confirm')
    return
  }
  if(mode==='done'&&results.length>saved.size){
    dialog('还有结果没有保存',`<p>离开后，未保存的结果将从本次任务中清除。</p><div class="confirm">${textButton('close','返回保存','','sub')}${textButton('leave','确认离开','','primary','data-id="'+key+'"')}</div>`,'confirm')
    return
  }
  go(key)
}
function go(key){
  closeModal();clearResults();errors=[];saved.clear()
  if(key==='home')showHome(false)
  else if(key==='resume')drawTool()
  else if(key==='new'){clearPhotos();warnings=[];startTool(id)}
}
globalThis.boatBack=()=>{
  if(modal.open){closeModal();return true}
  if(mode==='home')return false
  leave(mode==='done'?'resume':'home')
  return true
}
document.addEventListener('click',async e=>{
  const btn=e.target.closest('[data-action],[data-choice],[data-toggle]')
  if(!btn||btn.disabled)return
  const a=btn.dataset.action,p=Number(btn.dataset.pos),k=btn.dataset.id
  if(btn.dataset.choice)return updateSetting(btn.dataset.choice,btn.dataset.value)
  if(btn.dataset.toggle)return updateSetting(btn.dataset.toggle,!opt[btn.dataset.toggle])
  try {
    switch(a){
      case 'tab':group=p;showTiles();break
      case 'theme':manualTheme=true;isDark=!isDark;drawHeader();break
      case 'help':case 'privacy':help(a);break
      case 'licenses':dialog('开源许可','<pre class="licenses"></pre>');$('.licenses').textContent=await licenses();break
      case 'close':closeModal();break
      case 'choose':capturing=false;pick();break
      case 'camera':capturing=true;PaperBoat.useCamera();pick();break
      case 'history':if(mode==='home')showHistory();break
      case 'remember':storeHistory(!historyState.enabled);showHistory();break
      case 'forget':storeHistory(true);showHistory();break
      case 'received':closeModal();globalThis.PaperBoat.useShared();pick();break
      case 'tool':{
        const picked=[...selected]
        if(mode==='home'&&dialogKind!=='choose') warnings=[]
        startTool(k,picked);break
      }
      case 'home':case 'resume':case 'new':leave(a);break
      case 'leave':go(k);break
      case 'remove':files.splice(p,1);warnings=[];drawTool(false);break
      case 'clear':if(editor){leave('new');break}clearPhotos();files=[];warnings=[];drawTool(false);break
      case 'up':case 'down':{
        const j=p+(a==='up'?-1:1)
        if(files[j]){
          ;[files[p],files[j]]=[files[j],files[p]];drawTool(false)
          document.querySelectorAll('.item')[j]?.scrollIntoView({block:'nearest'})
        }
        break
      }
      case 'run':await run();break
      case 'cancel':job?.abort();break
      case 'save':case 'share':await exportResult(results[p],p,a==='share');break
      case 'zip':await exportResult(null,-1);break
      case 'preview':await showPreview(results[p],p);break
      case 'inspect':{
        previewDialog(id==='chapters'?'章节预览':'整理预览')
        preview={ctrl:new AbortController(),zoom:false,...editor.inspect(p)}
        await drawPreview()
        break
      }
      case 'side':if(preview)await openPreviewSide(preview,k);break
      case 'prev':case 'next':{
        if(preview?.opened&&!preview.loading){
          const n=preview.idx+(a==='next'?1:-1)
          if(n>=1&&n<=(preview.plan?.length||preview.opened.pdf.numPages)){preview.idx=n;await drawPreview()}
        }
        break
      }
      case 'zoom':if(preview){preview.zoom=!preview.zoom;$('#preview').classList.toggle('zoom',preview.zoom);btn.innerHTML=icon(preview.zoom?'ZoomOut':'ZoomIn',18)}break
      case 'copy':{
        const t=$('.readout')
        t.focus();t.select()
        try{
          if(!document.execCommand('copy'))await navigator.clipboard.writeText(t.value)
          btn.textContent='已复制'
        }catch{btn.textContent='已选中，请手动复制'}
        break
      }
    }
  }catch(err){toast(friendly(err))}
})
document.addEventListener('input',e=>{
  const key=e.target.dataset.field
  if(key){opt[key]=key==='quality'?Number(e.target.value):e.target.value;if(key==='quality')$('output').textContent=opt.quality+'%'}
})
modal.addEventListener('click',e=>{if(e.target===modal){const b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closeModal()}})
modal.addEventListener('cancel',e=>{e.preventDefault();closeModal()})
document.addEventListener('keydown',e=>{
  if(modal.open&&preview?.opened&&['ArrowLeft','ArrowRight'].includes(e.key)) {e.preventDefault();$('button[data-action="'+(e.key==='ArrowLeft'?'prev':'next')+'"]')?.click();return}
  if(modal.open)return
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){e.preventDefault();pick()}
  if(e.key==='Escape'&&mode!=='home'&&document.activeElement.tagName!=='INPUT')globalThis.boatBack()
})
function dropReady(){return !modal.open&&(mode==='home'||mode==='tool')}
document.addEventListener('dragenter',e=>{e.preventDefault();if(dropReady()&&Array.from(e.dataTransfer.types).includes('Files')){dragDepth++;$('#drop').hidden=false}})
document.addEventListener('dragover',e=>{e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect=dropReady()?'copy':'none'})
document.addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;$('#drop').hidden=true}})
document.addEventListener('drop',e=>{e.preventDefault();dragDepth=0;$('#drop').hidden=true;if(dropReady())addFiles([...e.dataTransfer.files])})
window.addEventListener('pagehide',e=>{job?.abort();stopThumbnails(true);preview?.ctrl.abort();if(!e.persisted){editor?.close();clearResults();clearPhotos()}})
showHome()
if(nativeAndroid&&globalThis.PaperBoat.sharedCount()>0) {
  dialog('收到分享的文件','<p>已收到 '+globalThis.PaperBoat.sharedCount()+' 份文件。添加后可选择转换方式。</p><div class="confirm">'+textButton('close','暂不添加')+textButton('received','添加文件','Plus','primary')+'</div>')
}
