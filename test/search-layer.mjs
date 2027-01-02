// Run after node build.mjs --probe --quick. Add --pypdf for an independent
// text extraction check. Set PYTHON to the interpreter with pypdf installed.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {PDFDocument,PDFName} from 'pdf-lib'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({
  headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-background-networking','--disable-component-update','--no-first-run']
})
try{
  const errors=[]
  const page=await browser.newPage({offline:true})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  await page.goto(pathToFileURL(resolve('build/browser/tests.html')).href,{timeout:90000})
  const output=await page.evaluate(async data=>{
    const {defaults,imagePDF,openPDF,renderPage,dropCanvas,canvas,encode,asBase64,Recognizer}=testKit
    const check=(value,msg)=>{if(!value)throw Error(msg)}
    const img=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'scan.png',{type:'image/png'})
    const blank=canvas(450,250,true)
    const white=new File([await encode(blank,'png')],'blank.png',{type:'image/png'})
    dropCanvas(blank)
    const opts={...defaults('imgpdf'),paper:'portrait',margin:10}
    check(!opts.searchable,'search must be opt-in')
    const signal=new AbortController().signal
    const search={...opts,searchable:true}
    const stop=new AbortController()
    const noop=()=>{}
    let cancelled=false,started=0,terminated=0
    const {init,close}=Recognizer.prototype
    Recognizer.prototype.init=async function(){
      if(!this.engine)started++
      return init.call(this)
    }
    Recognizer.prototype.close=function(){
      if(this.engine)terminated++
      return close.call(this)
    }
    const plain=await imagePDF([img],opts,signal,noop)
    check(started===0,'no recognition workers for an ordinary image PDF')
    try{
      await imagePDF([img],search,stop.signal,(label,p)=>{
        if(label.startsWith('识别')&&p>.36)stop.abort()
      })
    }catch(e){cancelled=e.name==='AbortError'}
    check(cancelled&&started===1&&terminated===1,'cancel during OCR must release the worker')
    const result=await imagePDF([img,white,img],search,signal,noop)
    check(started===2&&terminated===2,'one worker per document')
    check(result.pages===3&&result.notice.includes('2 页添加可搜索文字')&&result.notice.includes('1 页未识别'),'blank page notice')
    async function inspect(blob,render=true){
      const opened=await openPDF(blob,signal)
      try{
        const pages=[]
        for(let i=1;i<=opened.pdf.numPages;i++){
          const p=await opened.pdf.getPage(i)
          try{
            const items=(await p.getTextContent()).items.filter(row=>row.str)
            const entry={text:items.map(row=>row.str).join('\n'),first:items[0]}
            if(i===1&&render){
              const c=await renderPage(p,96,signal)
              entry.pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data
              dropCanvas(c)
            }
            pages.push(entry)
          }finally{p.cleanup()}
        }
        return pages
      }finally{await opened.close()}
    }
    const [original]=await inspect(plain.blob)
    const [first,empty,last]=await inspect(result.blob)
    check(!original.text&&!empty.text,'no invented text')
    check(first.text.includes('中文文件转换测试')&&first.text.includes('Paper Boat 2026')&&last.text===first.text,'mixed-language search')
    check(original.pixels.length===first.pixels.length&&first.pixels.every((v,i)=>v===original.pixels[i]),'text must not alter pixels')
    // 1350 x 488 source, first line bounding box (83,110) to (635,176).
    const m=10*72/25.4,scale=(595.28-2*m)/1350
    const [,,,,x,y]=first.first.transform
    check(Math.abs(x-(m+83*scale))<2&&Math.abs(y-(841.89/2+(244-176)*scale))<2,'A4 placement')
    check(Math.abs(first.first.width-552*scale)<2&&Math.abs(first.first.height-66*scale)<2,'text bounds')
    const scan=await imagePDF([img],{...search,scanClean:true,scanCrop:true,quality:85,paper:'auto'},signal,noop)
    const [scanned]=await inspect(scan.blob,false)
    check(scanned.text.includes('中文')&&scanned.text.includes('2026'),'processed scan OCR')
    return {bytes:asBase64(new Uint8Array(await result.blob.arrayBuffer())),text:first.text,notice:result.notice}
  },readFileSync('test/fixtures/scan.png').toString('base64'))
  assert.deepEqual(errors,[])
  const bytes=Buffer.from(output.bytes,'base64')
  const doc=await PDFDocument.load(bytes)
  const fonts=doc.getPages().map(page=>page.node.Resources().lookup(PDFName.of('Font'))?.values()||[])
  assert.equal(fonts[0].length,1)
  assert.equal(fonts[1].length,0)
  assert.equal(fonts[0][0].toString(),fonts[2][0].toString())
  if(process.argv.includes('--pypdf')){
    const script='from io import BytesIO\nimport sys,json,pypdf\npdf=pypdf.PdfReader(BytesIO(sys.stdin.buffer.read()))\nprint(json.dumps([p.extract_text().strip() for p in pdf.pages]))'
    const result=spawnSync(process.env.PYTHON||'python',['-c',script],{input:bytes})
    if(result.error)throw result.error
    assert.equal(result.status,0,result.stderr.toString())
    assert.deepEqual(JSON.parse(result.stdout),[output.text,'',output.text])
  }
  console.log(wk?'WebKit':'Chromium','offline searchable PDF verified',bytes.length,'bytes',output.notice,output.text)
}finally{await browser.close()}
