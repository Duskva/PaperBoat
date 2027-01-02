/* Isolated browser check. No shipping files are written or patched. */
import {resolve} from 'node:path'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const js=await build({
  stdin:{contents:"import {processScan} from './src/scan.mjs';import {sheet} from './test/scan-sample.mjs';window.scanTest={processScan,sheet}",resolveDir:process.cwd()},
  write:false,format:'iife',platform:'browser',target:['chrome102','safari16.4'],minify:true,bundle:true
})
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try{
  const page=await browser.newPage({viewport:{width:390,height:844},offline:true})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  await page.addScriptTag({content:js.outputFiles[0].text})
  const checks=await page.evaluate(async()=>{
    const {sheet,processScan}=window.scanTest
    const create=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c}
    const results=[]
    for(const options of [{},{w:1700,h:2320},{light:true,shadow:false},
      {w:1480,h:1010,corners:[[.07,.1],[.78,.05],[.98,.88],[.14,.92]]},
      {corners:[[.21,.12],[.88,.22],[.8,.87],[-.09,.72]]}]){
      const c=sheet(create,options)
      const start=performance.now()
      const out=await processScan(c,{scanClean:true,scanCrop:true})
      const actual=out.canvas,ctx=actual.getContext('2d')
      const white=Math.min(...ctx.getImageData(Math.floor(.75*actual.width),Math.floor(.04*actual.height),1,1).data)
      const pixels=ctx.getImageData(0,0,actual.width,actual.height).data
      let blue=0,red=0,ink=0
      for(let i=0;i<pixels.length;i+=124){
        if(pixels[i]>pixels[i+2]+100)red++
        if(pixels[i+2]>pixels[i]+70)blue++
        if(pixels[i]+pixels[i+1]+pixels[i+2]<210)ink++
      }
      const total=pixels.length/124
      results.push({width:actual.width,height:actual.height,crop:out.cropped,clean:out.enhanced,notice:out.notice,white,
        color:red>total*.0008&&blue>total*.003&&ink>total*.01,time:Math.round(performance.now()-start)})
      c.width=actual.width=1;c.height=actual.height=1
    }
    return results
  })
  console.log(wk?'WebKit':'Chrome',checks)
  checks.forEach((item,i)=>{
    assert.equal(item.crop,i!==checks.length-1)
    assert.equal(item.clean,true)
    if(item.crop)assert.ok(item.white>224)
    assert.ok(item.color)
  })
  assert.deepEqual(errors,[])
}finally{await browser.close()}
