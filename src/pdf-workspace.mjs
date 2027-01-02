import {escapeXML as esc,friendly,check,pageList} from './core.mjs'
import {openPDF,renderPage} from './pdf.mjs'
import {dropCanvas} from './images.mjs'
import {icon} from './art.mjs'
import {chapterIndex,chapterPlan} from './pdf-chapters.mjs'
import {allowTables,readTable} from './pdf-tables.mjs'
import {tableOverlay} from './table-overlay.mjs'

const runButton=label=>`<button class="primary wide" data-action="run" disabled>${icon('Download',19)}${label}</button>`
const toggle=(key,title,checked)=>`<div class="rowtop"><span class="label">${title}</span><button class="switch" data-setting="${key}" aria-label="${title}" role="switch" aria-checked="${checked}"><span></span></button></div>`
const busy=label=>`<p class="plan-loading" role="status">${icon('LoaderCircle',19)}${label}</p>`
function switcher(host,opt,key,onChange){
  const button=host.querySelector('[data-setting='+key+']')
  button.onclick=()=>{
    opt[key]=!opt[key]
    button.setAttribute('aria-checked',opt[key])
    onChange?.()
  }
}

function chapters(host,index,opt){
  const {pages,levels}=index
  if(!levels.includes(opt.chapterLevel))opt.chapterLevel=levels[0]
  host.innerHTML=`<div class="workspace">
    <section class="settings chapter-list"><h2>${icon('BookOpen',18)}<span id="chapter-count"></span></h2>
      <ol class="chapters" aria-label="章节预览"></ol><p id="chapter-note" role="status"></p>
    </section>
    <div class="side"><section class="settings"><h2>${icon('SlidersHorizontal',18)}分章设置</h2>
      <div class="setting"><div class="rowtop"><label class="label" for="chapter-level">书签层级</label>
      <select id="chapter-level">${levels.map(v=>`<option value="${v}" ${opt.chapterLevel===v?'selected':''}>第 ${v} 级</option>`).join('')}</select></div>
      <small>按这一层的书签分章。点章节标题可查看原稿。</small></div>
      <div class="setting">${toggle('zipPages','直接打包为 ZIP',opt.zipPages)}
      <small>关闭后可逐章预览和保存，最多 200 份。直接打包最多 1500 份。</small></div>
      <p class="compression-help">请保留原件。导出不保留书签、批注、附件、外部链接和跨章跳转。</p>
    </section><div class="execute">${runButton('按书签拆分')}</div></div></div>`
  const field=host.querySelector('#chapter-level')
  function update(){
    const {parts,notice}=chapterPlan(index,opt.chapterLevel)
    const count=parts.length
    host.querySelector('#chapter-count').textContent=`原稿 ${pages} 页 · 拆为 ${count} 份`
    host.querySelector('.chapters').innerHTML=parts.map(({title,start,end},i)=>
      `<li><button data-action="inspect" data-pos="${start}"><span>${String(i+1).padStart(2,'0')}</span><bdi>${esc(title)}</bdi><small>第 ${start}${end>start?'–'+end:''} 页</small>${icon('ChevronRight',15)}</button></li>`).join('')
    host.querySelector('.chapters').scrollTop=0
    const error=count>1500?'结果超过 1500 份，请更换层级。':count>200&&!opt.zipPages?'超过 200 份，请开启直接打包。':''
    host.querySelector('#chapter-note').textContent=error||notice||(count===1?'这一层只有一个起点，导出后仍为一份 PDF。':'')
    const run=host.querySelector('[data-action=run]')
    run.disabled=!!error
    run.innerHTML=icon(opt.zipPages?'Archive':'Files',18)+(opt.zipPages?'生成分章 ZIP':'拆分为 '+count+' 份 PDF')
  }
  field.onchange=()=>{opt.chapterLevel=Number(field.value);update()}
  switcher(host,opt,'zipPages',update)
  update()
}

function previewGrid(result){
  const {rows,notice}=result,cols=rows[0].length
  let budget=18000
  const lines=[]
  for(const row of rows.slice(0,10)){
    const tag=lines.length?'td':'th'
    const cells=row.map(raw=>{
      const text=raw.length>160?raw.slice(0,160)+'…':raw
      budget-=text.length
      return '<'+tag+'>'+esc(text)+'</'+tag+'>'
    })
    if(budget<0&&lines.length)break
    lines.push('<tr>'+cells.join('')+'</tr>')
  }
  return `<h2>${icon('Columns3',17)}表格预览 <small>${rows.length} 行 × ${cols} 列</small></h2>
    <div class="sheet-scroll" tabindex="0"><table>${lines.join('')}</table></div>
    <small>${esc(notice)}${lines.length<rows.length?'仅预览前 '+lines.length+' 行。':''}首行会冻结并启用筛选。</small>`
}

async function tables(host,pdf,opt,signal){
  await allowTables(pdf,signal)
  const count=pdf.numPages
  let current=opt.tablePage||1,revision=0,reading=false,valid=false,working=false
  host.innerHTML=`<div class="workspace table-layout">
    <section class="settings table-source">
      <div class="table-tools">
        <div class="choices" role="group" aria-label="编辑表格">
          <button data-mode="view" class="choice">查看</button>
          <button data-mode="area" class="choice">框选</button>
          <button data-mode="cuts" class="choice">调列</button>
        </div>
        <button data-mode="reset" class="text muted">${icon('RotateCcw',15)}重置</button>
      </div>
      <div class="table-stage"><div class="table-page"></div></div>
      <div class="table-nav">
        <button class="icon-btn" aria-label="上一页" data-step="-1">${icon('ChevronLeft',17)}</button>
        <label><input id="table-page" type="text" inputmode="numeric" aria-label="预览页码" value="${current}"> / ${count}</label>
        <button class="icon-btn" aria-label="下一页" data-step="1">${icon('ChevronRight',17)}</button>
      </div>
      <p class="table-hint"></p>
    </section>
    <div class="side"><section class="settings sheet-demo" aria-live="polite"></section>
      <section class="settings table-prefs">
        <div class="setting"><div class="rowtop"><label class="label" for="table-range">导出页码</label>
          <label class="inline-input"><input id="table-range" maxlength="500" value="${esc(opt.range)}" placeholder="留空表示全部" autocomplete="off"></label></div>
          <div class="table-shortcuts"><button class="text" data-pages="one">仅本页</button><button class="text" data-pages="all">全部页面</button><small id="page-hint"></small></div>
          <small>可填 1-3,5，最多 200 页。每页一张表，无表格的页会跳过。手动选区和分隔线用于所有选中页。</small></div>
        <div class="setting">${toggle('numbers','识别数字与百分比',opt.numbers)}
          <small>保留编号的前导零。关闭后全部按文本导出。</small></div>
      </section>
      <div class="execute">${runButton('导出 Excel')}</div>
    </div></div>`
  const get=s=>host.querySelector(s)
  const demo=get('.sheet-demo'),stage=get('.table-page'),input=get('#table-page'),range=get('#table-range')
  const previous=get('[data-step="-1"]'),next=get('[data-step="1"]')
  const run=get('[data-action=run]')
  function validate(){
    let disabled=true,msg=''
    try{
      const pages=pageList(opt.range,count,200)
      disabled=pages.length===1&&pages[0]===current&&!valid
      msg='已选 '+pages.length+' 页'
      get('#page-hint').className=''
    }catch(error){msg=friendly(error);get('#page-hint').className='invalid'}
    get('#page-hint').textContent=msg
    run.disabled=reading||working||disabled
  }
  function nav(){
    previous.disabled=reading||current<=1
    next.disabled=reading||current>=count
    input.value=current
    input.disabled=reading
    validate()
  }
  switcher(host,opt,'numbers')
  range.oninput=()=>{opt.range=range.value;validate()}
  for(const b of host.querySelectorAll('[data-pages]'))b.onclick=()=>{
    opt.range=range.value=b.dataset.pages==='all'?'':String(current)
    validate()
  }
  const overlay=tableOverlay(host,opt,()=>refresh(false))
  async function refresh(draw){
    if(signal.aborted||reading)return
    const request=++revision
    valid=false;working=true;reading=draw
    if(draw){
      dropCanvas(stage.querySelector('canvas'))
      stage.replaceChildren()
      overlay.resetView()
      opt.tablePage=current
    }
    nav()
    demo.innerHTML=busy('正在分析第 '+current+' 页')
    let page
    try{
      page=await pdf.getPage(current)
      check(signal)
      if(request!==revision)return
      if(draw){
        const c=await renderPage(page,130,signal,null,1360,1600000)
        if(signal.aborted){dropCanvas(c);return}
        stage.prepend(c)
        overlay.draw([])
      }
      const result=await readTable(page,opt,signal)
      check(signal)
      if(request!==revision)return
      demo.innerHTML=previewGrid(result)
      overlay.draw(result.columns)
      valid=true
    }catch(error){
      if(request!==revision||signal.aborted)return
      demo.innerHTML='<p class="warn" role="alert"></p>'
      demo.firstChild.textContent=friendly(error)
      overlay.draw([])
    }finally{
      page?.cleanup()
      if(request===revision&&!signal.aborted){reading=working=false;nav()}
    }
  }
  const jump=n=>{
    if(reading||!Number.isInteger(n)||n<1||n>count||n===current){input.value=current;return}
    current=n;refresh(true)
  }
  input.onchange=()=>jump(Number(input.value))
  input.onkeydown=e=>{if(e.key==='Enter')input.blur()}
  previous.onclick=()=>jump(current-1)
  next.onclick=()=>jump(current+1)
  signal.addEventListener('abort',()=>dropCanvas(stage.querySelector('canvas')),{once:true})
  await refresh(true)
}

export function pdfWorkspace(id,file,opt){
  let ctrl,opened
  function close(){
    ctrl?.abort()
    const closing=opened?.close()
    ctrl=opened=null
    return closing
  }
  async function mount(host){
    const {signal}=ctrl=new AbortController()
    host.innerHTML=busy(id==='chapters'?'正在读取书签':'正在打开表格')
    try{
      const doc=await openPDF(file,signal)
      if(signal.aborted){await doc.close();return}
      opened=doc
      if(id==='chapters'){
        const index=await chapterIndex(doc.pdf,signal)
        check(signal)
        chapters(host,index,opt)
      }else await tables(host,doc.pdf,opt,signal)
    }catch(error){
      if(signal.aborted)return
      close()
      host.innerHTML='<div class="warn" role="alert"></div>'
      host.firstChild.textContent=friendly(error)
    }
  }
  return {mount,close,inspect:idx=>({opened:{pdf:opened.pdf},idx})}
}
