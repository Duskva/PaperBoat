import {icon} from './art.mjs'
import {friendly} from './core.mjs'
import {PagePlan} from './page-plan.mjs'
import {openPDF,renderPage} from './pdf.mjs'
import {dropCanvas} from './images.mjs'

const controls=[
  ['before','ChevronLeft','前移'],['after','ChevronRight','后移'],
  ['left','RotateCcw','左转'],['right','RotateCw','右转'],
  ['duplicate','Copy','复制'],['remove','Trash2','删除']
]
function button([id,glyph,text]){
  return `<button data-edit="${id}">${glyph?icon(glyph,17):''}${text}</button>`
}

// Render only a viewport's worth of small canvases. A single job runs at
// a time, and an offscreen or superseded tile never holds a decoded page.
function thumbnails(grid,pdf,signal){
  const waiting=new Set(),seen=new Set()
  let busy=false
  async function pump(){
    if(busy)return
    busy=true
    while(waiting.size&&!signal.aborted){
      const el=waiting.values().next().value
      waiting.delete(el)
      if(!seen.has(el)||!el.isConnected||el.firstChild)continue
      let page
      try{
        page=await pdf.getPage(Number(el.dataset.source))
        if(!seen.has(el)||signal.aborted)continue
        const canvas=await renderPage(page,96,signal,null,300,90000)
        if(seen.has(el)&&!signal.aborted&&el.isConnected)el.append(canvas)
        else dropCanvas(canvas)
      }catch{
        if(!signal.aborted&&seen.has(el))el.textContent='无法预览'
      }finally{page?.cleanup()}
    }
    busy=false
  }
  function clear(el){
    waiting.delete(el);seen.delete(el)
    dropCanvas(el.querySelector('canvas'))
    el.replaceChildren()
  }
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!target.isConnected||signal.aborted)continue
      if(isIntersecting){seen.add(target);waiting.add(target)}
      else clear(target)
    }
    pump()
  },{root:grid,rootMargin:'60px 0px'})
  signal.addEventListener('abort',()=>{
    observer.disconnect()
    for(const el of seen)clear(el)
  },{once:true})
  return {add:el=>observer.observe(el),remove:el=>{observer.unobserve(el);clear(el)}}
}

// The handle captures the pointer, leaving the rest of the tile scrollable.
function dragPages(grid,move,signal){
  let drag,frame
  function track(){
    if(!drag)return
    const {x,y}=drag,b=grid.getBoundingClientRect()
    const dy=y<b.top+22?-9:y>b.bottom-22?9:0
    if(dy){grid.scrollTop+=dy;frame=requestAnimationFrame(track)}
    const hit=document.elementFromPoint(x,Math.max(b.top+5,Math.min(b.bottom-5,y)))?.closest('.page-tile')
    if(!hit||!grid.contains(hit)||hit===drag.over)return
    drag.over?.classList.remove('landing')
    drag.over=hit
    if(hit!==drag.tile)hit.classList.add('landing')
  }
  function end(event){
    if(!drag||event&&event.pointerId!==drag.id)return
    const {tile,over}=drag
    drag=null;cancelAnimationFrame(frame)
    tile.classList.remove('in-hand')
    over?.classList.remove('landing')
    if(event?.type==='pointerup'&&over&&tile!==over)move(Number(tile.dataset.index),Number(over.dataset.index))
  }
  grid.addEventListener('pointerdown',e=>{
    const handle=e.target.closest('.page-handle')
    if(!handle||!e.isPrimary||e.button!==0||drag)return
    e.preventDefault()
    const tile=handle.closest('.page-tile')
    drag={id:e.pointerId,tile}
    handle.setPointerCapture(e.pointerId)
    tile.classList.add('in-hand')
  })
  grid.addEventListener('pointermove',e=>{
    if(e.pointerId!==drag?.id)return
    drag.x=e.clientX;drag.y=e.clientY
    cancelAnimationFrame(frame);track()
  })
  for(const type of ['pointerup','pointercancel','lostpointercapture'])grid.addEventListener(type,end)
  signal.addEventListener('abort',()=>end(),{once:true})
}

function initEditor(host,model,pdf,signal){
  const actions=[['undo','Undo2','撤销'],['redo','Redo2','重做'],['reverse','ArrowLeftRight','倒序'],['reset','ListRestart','还原']]
  host.innerHTML=`<div class="plan-menu">
    <span class="plan-count" role="status"></span>
    <div class="plan-selection"><button data-action="inspect" aria-label="放大预览" title="放大预览">${icon('ZoomIn',17)}</button>${button(['multi',null,'多选'])}${button(['all',null,'全选'])}</div>
  </div>
  <div class="page-grid" role="group" aria-label="页面缩略图"></div>
  <div class="plan-controls" role="group" aria-label="编辑所选页面">${controls.map(button).join('')}</div>
  <div class="plan-history">${actions.map(button).join('')}</div>`
  const grid=host.querySelector('.page-grid'),count=host.querySelector('.plan-count')
  const buttons=Object.fromEntries([...host.querySelectorAll('[data-edit]')].map(b=>[b.dataset.edit,b]))
  const thumbs=thumbnails(grid,pdf,signal)
  const tiles=new Map()
  let multi=model.chosen.size!==1
  function refresh(){
    const {pages,chosen}=model,n=pages.length
    count.textContent=`共 ${n} 页 · 已选 ${chosen.size} 页`
    for(const [key,b] of Object.entries(buttons)){
      if(key==='multi'||key==='all')continue
      b.disabled=!model.can(key)
    }
    buttons.multi.setAttribute('aria-pressed',multi)
    buttons.multi.textContent=multi?'退出多选':'多选'
    buttons.all.textContent=chosen.size===n?'取消全选':'全选'
    for(const [i,p] of pages.entries())tiles.get(p).firstElementChild.setAttribute('aria-pressed',chosen.has(i))
  }
  function render(reveal=true){
    const scroll=grid.scrollTop,active=document.activeElement
    const keep=new Set(model.pages)
    for(const [p,t] of tiles)if(!keep.has(p)){
      thumbs.remove(t.querySelector('.mini-page'));tiles.delete(p);t.remove()
    }
    for(const [i,p] of model.pages.entries()){
      let tile=tiles.get(p)
      if(!tile){
        tile=document.createElement('div')
        tile.className='page-tile'
        tile.innerHTML=`<button class="select-page"><span class="mini-page" data-source="${p.page}" style="--angle:${p.turn}deg"></span>
          <span class="page-index"></span><span class="page-source">原 ${p.page}${p.turn?' · '+p.turn+'°':''}</span></button>
          <span class="page-handle" title="拖动调整位置" aria-hidden="true">${icon('GripVertical',17)}</span>`
        tiles.set(p,tile)
        thumbs.add(tile.querySelector('.mini-page'))
      }
      tile.dataset.index=i
      tile.querySelector('.page-index').textContent=i+1
      tile.firstElementChild.setAttribute('aria-label',`第 ${i+1} 页，原第 ${p.page} 页`+(p.turn?'，顺时针旋转 '+p.turn+' 度':''))
      if(grid.children[i]!==tile)grid.insertBefore(tile,grid.children[i]||null)
    }
    refresh()
    grid.scrollTop=scroll
    if(reveal&&model.chosen.size){
      const t=tiles.get(model.pages[Math.min(...model.chosen)])
      if(t.offsetTop<grid.scrollTop)grid.scrollTop=t.offsetTop
      else if(t.offsetTop+t.offsetHeight>grid.scrollTop+grid.clientHeight)grid.scrollTop=t.offsetTop+t.offsetHeight-grid.clientHeight
      if(active?.classList.contains('select-page'))t.firstElementChild.focus({preventScroll:true})
    }
  }
  function edit(key,from,to){
    model.edit(key,from,to)
    if(model.chosen.size!==1)multi=true
    if(['reset','move','remove'].includes(key))multi=false
    render()
  }
  dragPages(grid,(from,to)=>edit('move',from,to),signal)
  host.onclick=e=>{
    const tile=e.target.closest('.select-page')?.parentElement
    const key=e.target.closest('[data-edit]')?.dataset.edit
    if(tile){
      multi||=e.ctrlKey||e.metaKey
      model.select(Number(tile.dataset.index),multi)
    }else if(key==='multi'){
      multi=!multi
      if(!multi)model.select(model.chosen.size?Math.min(...model.chosen):0)
    }else if(key==='all'){
      multi=true
      model.chosen=model.chosen.size===model.pages.length?new Set():new Set(model.pages.keys())
    }else if(key)return edit(key)
    else return
    refresh()
  }
  document.addEventListener('keydown',e=>{
    if(signal.aborted||document.querySelector('dialog[open]')||!(e.ctrlKey||e.metaKey))return
    const k=e.key.toLowerCase()
    if(k==='z'||k==='y'){e.preventDefault();edit(k==='y'||e.shiftKey?'redo':'undo')}
  },{signal})
  render()
}

// Only the plan (numbers and selection history) survives export and retry.
export function pageEditor(file){
  let model,ctrl,opened
  function close(){
    ctrl?.abort()
    const pending=opened?.close()
    opened=ctrl=null
    return pending
  }
  async function mount(host,run){
    const {signal}=ctrl=new AbortController()
    run.disabled=true
    host.innerHTML=`<p class="plan-loading">${icon('LoaderCircle',20)}正在读取页面…</p>`
    try{
      const doc=await openPDF(file,signal)
      if(signal.aborted){await doc.close();return}
      opened=doc
      model??=new PagePlan(doc.pdf.numPages)
      initEditor(host,model,doc.pdf,signal)
      run.disabled=false
    }catch(e){
      if(signal.aborted)return
      close()
      host.innerHTML='<p class="warn" role="alert"></p>'
      host.firstChild.textContent=friendly(e)
    }
  }
  function inspect(){
    const idx=model.chosen.size?Math.min(...model.chosen)+1:1
    return {opened:{pdf:opened.pdf},plan:model.pages,idx}
  }
  return {mount,close,inspect,get pages(){return model?.pages},get changed(){return !!model?.changed}}
}

