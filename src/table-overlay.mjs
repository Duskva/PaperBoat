// Coordinates are fractions of the rotated page, independent of zoom and DPI.
const full={x0:0,y0:0,x1:1,y1:1}
const clamp=n=>Math.min(1,Math.max(0,n))
const rect=(a,b)=>({x0:Math.min(a.x,b.x),x1:Math.max(a.x,b.x),y0:Math.min(a.y,b.y),y1:Math.max(a.y,b.y)})
const instructions={
  view:'自动识别每页的主表格。分列不准时可框选表格或调整列线。',
  area:'从表格一角拖到对角，包含表头。重新框选时会恢复自动分列。',
  cuts:'点空白处加线，拖动调位置，轻点已有线删除。删除最后一条后自动分列。'
}

export function tableOverlay(host,opt,update){
  const stage=host.querySelector('.table-page'),hint=host.querySelector('.table-hint')
  const buttons=[...host.querySelectorAll('[data-mode]')]
  let mode='view',auto=[],drag
  const columns=()=>opt.tableColumns.length?opt.tableColumns:auto
  function paint(area=opt.tableArea,cuts=columns()){
    const canvas=stage.querySelector('canvas')
    if(!canvas)return
    const {x0,x1,y0,y1}=area||full
    const marks=document.createElement('div')
    marks.className='table-marks'
    if(area){
      const selection=document.createElement('span')
      selection.style.cssText=`left:${100*x0}%;width:${100*(x1-x0)}%;top:${100*y0}%;height:${100*(y1-y0)}%`
      marks.append(selection)
    }
    for(const x of cuts){
      const cut=document.createElement('i')
      cut.style.cssText=`left:${100*x}%;top:${100*y0}%;height:${100*(y1-y0)}%`
      marks.append(cut)
    }
    stage.querySelector('.table-marks')?.remove()
    stage.append(marks)
  }
  function setMode(value){
    mode=stage.dataset.mode=value
    drag=null
    hint.textContent=instructions[mode]
    for(const b of buttons)if(b.dataset.mode!=='reset')b.setAttribute('aria-pressed',b.dataset.mode===mode)
    paint()
  }
  for(const b of buttons)b.onclick=()=>{
    if(b.dataset.mode==='reset'){
      opt.tableArea=null;opt.tableColumns=[];auto=[]
      setMode('view')
      update()
    }else setMode(b.dataset.mode)
  }
  function point(e){
    const b=stage.getBoundingClientRect()
    return {x:clamp((e.clientX-b.left)/b.width),y:clamp((e.clientY-b.top)/b.height)}
  }
  stage.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||mode==='view'||drag||!stage.querySelector('canvas'))return
    const a=point(e),area=opt.tableArea||full,lines=columns().slice()
    const index=lines.map((x,i)=>[Math.abs(a.x-x),i]).sort((l,r)=>l[0]-r[0])[0]
    const near=index&&index[0]*stage.clientWidth<(e.pointerType==='touch'?12:7)?index[1]:-1
    if(mode==='cuts'&&(a.x<area.x0||a.x>area.x1||a.y<area.y0||a.y>area.y1))return
    drag={a,id:e.pointerId,near,lines}
    stage.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  function adjust({lines,near},x){
    const {x0,x1}=opt.tableArea||full
    const cuts=lines.filter((_,i)=>i!==near)
    if(x<=x0+.003||x>=x1-.003||cuts.some(k=>Math.abs(x-k)<.004)||cuts.length>=63)return lines
    return [...cuts,x].sort((l,r)=>l-r)
  }
  stage.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return
    const b=point(e)
    if(mode==='area')paint(rect(drag.a,b),[])
    else paint(opt.tableArea,adjust(drag,b.x))
  }
  stage.onpointerup=e=>{
    if(e.pointerId!==drag?.id)return
    const {a,lines,near}=drag,b=point(e),before=drag
    drag=null
    if(mode==='area'){
      const area=rect(a,b)
      if(area.x1-area.x0<.025||area.y1-area.y0<.015){
        paint();hint.textContent='选区太小，请拖动框选完整表格。';return
      }
      opt.tableArea=area;opt.tableColumns=[];auto=[]
      setMode('view')
    }else{
      const tap=Math.abs(a.x-b.x)*stage.clientWidth<4
      const next=near!==-1&&tap?lines.filter((_,i)=>i!==near):adjust(before,b.x)
      if(next===lines){paint();hint.textContent='请将分隔线放在选区内，避免线条重叠。最多 64 列。';return}
      opt.tableColumns=next;auto=[]
      hint.textContent=instructions.cuts
      paint()
    }
    update()
  }
  stage.onpointercancel=stage.onlostpointercapture=e=>{
    if(e.pointerId===drag?.id){drag=null;paint()}
  }
  return {resetView(){auto=[];setMode('view')},draw(cuts){auto=cuts;paint()}}
}
