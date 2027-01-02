import {resolve} from 'node:path'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve('tools/browsers')
const {webkit}=await import('playwright-core')
const browser=await webkit.launch({headless:true,timeout:25000})
try{
  const page=await browser.newPage()
  await page.setContent('<h1>WebKit canvas test</h1><div style="width:80px;height:80px;background:#e52;"></div>')
  page.on('console',m=>console.log(m.type(),m.text().slice(0,200)))
  console.log(await page.evaluate(()=>{
    let out=[]
    for(const opts of [{},{willReadFrequently:true},{alpha:false},{alpha:false,willReadFrequently:true}]){
      const c=document.createElement('canvas')
      c.width=180;c.height=90
      document.body.appendChild(c)
      const ctx=c.getContext('2d',opts)
      ctx.fillStyle='#2200ee';ctx.fillRect(0,0,90,90)
      ctx.fillStyle='#eeee00';ctx.fillRect(90,0,90,90)
      out.push([opts,Array.from(ctx.getImageData(10,10,1,1).data),Array.from(ctx.getImageData(100,10,1,1).data),c.toDataURL().length])
    }
    return out
  }))
  await page.screenshot({path:'build/wk-canvas.png',timeout:20000})
}finally{await browser.close()}
