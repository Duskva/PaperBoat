import {photoCanvas,dropCanvas} from './images.mjs'

// Cache only small rendered previews. Dropping the File releases its thumbnail too.
let thumbnails=new WeakMap()
let stop,queue=Promise.resolve()
export function stopThumbnails(clear=false) {
  stop?.()
  stop=null
  if(clear)thumbnails=new WeakMap()
}
export function observeThumbnails(list,files) {
  stopThumbnails()
  const targets=[...list.querySelectorAll('img[data-thumb]')]
  if(!targets.length)return
  const ctrl=new AbortController(),visible=new Set()
  let busy=false,observer
  const show=(img,data)=>{
    img.src=data;img.classList.add('loaded')
  }
  const pump=()=>{
    if(busy||!visible.size||ctrl.signal.aborted)return
    busy=true
    // A new list waits for the previous decode to finish or abort.
    queue=queue.then(async()=>{
      while(visible.size&&!ctrl.signal.aborted){
        const target=visible.values().next().value
        visible.delete(target)
        observer?.unobserve(target)
        const img=target.matches('img')?target:target.querySelector('img')
        const f=files[Number(img.dataset.thumb)]
        let c
        try{
          if(!img.isConnected||!f)continue
          if(!thumbnails.has(f)){
            c=await photoCanvas(f,130,false,ctrl.signal)
            if(ctrl.signal.aborted)return
            thumbnails.set(f,c.toDataURL('image/png'))
          }
          show(img,thumbnails.get(f))
        }catch{
          // The format icon remains a usable fallback.
        }finally{if(c)dropCanvas(c)}
      }
    }).catch(()=>{}).finally(()=>{busy=false;pump()})
  }
  if(typeof IntersectionObserver==='function'){
    observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(entry.isIntersecting)visible.add(entry.target)
        else visible.delete(entry.target)
      }
      pump()
    },{root:list,rootMargin:'96px 0px'})
  }
  for(const img of targets){
    const row=img.closest('.item')
    // Invisible img elements have no layout box, observe their visible parent.
    if(observer&&row){
      const holder=img.closest('.item-art')
      observer.observe(holder)
    }else visible.add(img)
  }
  stop=()=>{observer?.disconnect();visible.clear();ctrl.abort()}
  pump()
}
