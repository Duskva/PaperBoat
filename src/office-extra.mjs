import { unzipSync, strFromU8 } from 'fflate'
import { ext, namedAbort } from './core.mjs'
import { selectRenderedPages } from './pdf-organize.mjs'
import { asset } from './resources.mjs'
import { inspectPackage } from './office-session.mjs'

const ORIGIN='https://appassets.androidplatform.net'
const ENGINE=ORIGIN+'/engine/engine.html'
const unavailable='此设备暂不支持增强排版，请更新 Android 系统 WebView 或改用轻量模式。'
const stopped='增强排版未能完成，请关闭其他应用释放内存，或改用轻量模式。'

export function extraSupported() {
  try {
    const wasm=globalThis.WebAssembly
    if(typeof wasm?.Suspending!=='function'||typeof wasm.promising!=='function')return false
    new wasm.Suspending(()=>{})
    new wasm.Memory({initial:0,maximum:0,shared:true})
    return true
  }catch{ return false }
}

function inspectInput(bytes,kind,includeHidden) {
  const ole=[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((n,i)=>bytes[i]===n)
  if(ole&&!kind.endsWith('x'))return 0
  if(ole)throw Error('该文件可能已加密，请在原应用中另存未加密版本。')
  if(bytes[0]!==0x50||bytes[1]!==0x4b||inspectPackage(bytes).kind!==kind)
    throw Error('文件内容与扩展名不符，请在原应用中重新另存。')
  if(kind!=='pptx'||includeHidden)return 0
  const slides=unzipSync(bytes,{filter:f=>/^ppt\/slides\/slide\d+\.xml$/i.test(f.name)})
  let hidden=0
  for(const slide of Object.values(slides)) {
    if(/<(?:\w+:)?sld\b[^>]*\bshow\s*=\s*(['"])(?:false|0|off)\1/i.test(strFromU8(slide)))hidden++
  }
  if(hidden&&hidden===Object.keys(slides).length)
    throw Error('文稿中只有隐藏页。勾选「包含隐藏页」后重试。')
  return hidden
}

// One private iframe per file. LibreOffice's headless process never exits,
// so remove its document, child contexts and timers before the next input.
export function createExtraSession(signal) {
  let closed=false,fonts=null,interrupt=null,queue=Promise.resolve()
  function checkOpen(){
    if(closed||signal?.aborted)throw namedAbort()
  }
  function close(){
    if(closed)return
    closed=true
    signal?.removeEventListener('abort',close)
    interrupt?.()
    fonts=null
  }
  signal?.addEventListener('abort',close,{once:true})
  function render(kind,bytes,includeHidden,progress) {
    return new Promise((resolve,reject)=>{
      const frame=document.createElement('iframe')
      frame.hidden=true
      frame.referrerPolicy='no-referrer'
      frame.src=ENGINE
      let sent=false,done=false
      const timer=setTimeout(()=>finish(Error('增强排版超时，请拆分文件或改用轻量模式。')),150000)
      function finish(error,result) {
        if(done)return
        done=true
        clearTimeout(timer)
        window.removeEventListener('message',receive)
        frame.onerror=null
        frame.remove()
        interrupt=null
        if(error)reject(error)
        else resolve(result)
      }
      function receive(e) {
        if(done||e.origin!==ORIGIN||e.source!==frame.contentWindow||!e.data)return
        try {
          if(frame.contentWindow.location.href!==ENGINE)return finish(Error(stopped))
          const d=e.data
          if(d.type==='lo-ready'&&!sent){
            sent=true
            // Clone only the two cached fonts. Transfer (detach) the input.
            frame.contentWindow.postMessage({
              type:'lo-run',kind,bytes,includeHidden,
              regular:fonts['400.ttf'].buffer,bold:fonts['700.ttf'].buffer
            },ORIGIN,[bytes])
          }else if(sent&&d.type==='lo-rendering'){
            progress?.('正在排版文档',.52)
          }else if(sent&&d.type==='lo-done'){
            if(d.error==='document')return finish(Error('无法读取这份文档，请确认文件完整且未加密。'))
            if(d.error||!(d.bytes instanceof ArrayBuffer)||!d.bytes.byteLength)return finish(Error(stopped))
            finish(null,new Uint8Array(d.bytes))
          }
        }catch{ finish(Error(stopped)) }
      }
      window.addEventListener('message',receive)
      interrupt=()=>finish(namedAbort())
      frame.onerror=()=>finish(Error(stopped))
      try{ document.body.appendChild(frame) }catch{ finish(Error(stopped)) }
    })
  }

  async function convert(file,opt={},progress) {
    checkOpen()
    if(globalThis.location?.origin!==ORIGIN||!extraSupported())throw Error(unavailable)
    const kind=ext(file.name)
    if(!['ppt','pptx','doc','docx','xls','xlsx'].includes(kind))throw Error('增强排版支持 PPT、Word 和 Excel 文档。')
    if(!file.size)throw Error('文件是空的。请先下载完整文件。')
    progress?.('检查文档结构',.06)
    const data=await file.arrayBuffer()
    checkOpen()
    const includeHidden=opt.includeHidden===true
    const hidden=inspectInput(new Uint8Array(data),kind,includeHidden)
    if(!fonts){
      progress?.('加载本机中英文字体',.12)
      const pack=await asset('fonts')
      checkOpen()
      fonts=unzipSync(pack)
      if(!fonts['400.ttf']||!fonts['700.ttf'])throw Error('缺少本机字体，请重新安装应用。')
    }
    progress?.('启动本机增强排版',.18)
    checkOpen()
    const rendered=await render(kind,data,includeHidden,progress)
    checkOpen()
    progress?.('检查输出页数',.86)
    const {bytes,pages}=await selectRenderedPages(rendered,opt.range,signal)
    checkOpen()
    const notice=kind.startsWith('xls')?'已按工作簿原打印设置排版':hidden?'已跳过 '+hidden+' 张隐藏幻灯片':''
    return {bytes,pages:pages.length,notice}
  }
  return {
    convert(file,opt,progress){
      const pending=queue.then(()=>convert(file,opt,progress))
      queue=pending.then(()=>{},()=>{})
      return pending
    },
    close
  }
}
