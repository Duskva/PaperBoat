// Only the handle captures a finger. The rest of the row remains scrollable.
export function reorder(list,commit){
  if(!list||!list.querySelector('.grip'))return
  const rows=[...list.children]
  let drag
  list.addEventListener('contextmenu',e=>{if(e.target.closest('.grip'))e.preventDefault()})
  list.addEventListener('pointerdown',e=>{
    const handle=e.target.closest('.grip')
    if(!handle||drag||!e.isPrimary||e.button!==0)return
    e.preventDefault()
    const row=handle.closest('.item'),from=rows.indexOf(row)
    const next=drag={id:e.pointerId,from,to:from,y:e.clientY}
    handle.setPointerCapture(e.pointerId)
    const update=()=>{
      if(!list.isConnected||next!==drag)return
      const bounds=list.getBoundingClientRect()
      const delta=next.y<bounds.top+18?-7:next.y>bounds.bottom-18?7:0
      if(delta)list.scrollTop+=delta
      let dist=Infinity,to=next.from
      for(const [i,r] of rows.entries()){
        const b=r.getBoundingClientRect(),d=Math.abs(next.y-b.top-b.height/2)
        if(d<dist){dist=d;to=i}
      }
      if(to!==next.to){
        rows[next.to].classList.remove('insert-top','insert-bottom')
        if(to!==from)rows[to].classList.add(to<from?'insert-top':'insert-bottom')
        next.to=to
      }
      if(delta)next.frame=requestAnimationFrame(update)
    }
    next.update=update
    next.timer=setTimeout(()=>{
      if(next!==drag||!list.isConnected)return
      row.classList.add('carried');next.started=true;update()
    },e.pointerType==='mouse'?90:270)
  })
  list.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return
    drag.y=e.clientY
    if(drag.started){cancelAnimationFrame(drag.frame);drag.update()}
  })
  function finish(e){
    if(!drag||drag.id!==e.pointerId)return
    const {timer,frame,from,to,started}=drag
    drag=null;clearTimeout(timer);cancelAnimationFrame(frame)
    rows[from].classList.remove('carried');rows[to].classList.remove('insert-top','insert-bottom')
    if(started&&e.type==='pointerup'&&from!==to)commit(from,to,list.scrollTop)
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])list.addEventListener(event,finish)
}
