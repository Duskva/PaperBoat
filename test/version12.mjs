// Real controls + saved files. Use --release after packaging to check the shipped standalone build.
import {readFileSync as read,writeFileSync as write,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {PDFDocument,PDFName} from 'pdf-lib'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit'),release=process.argv.includes('--release')
const kind=wk?'webkit':'chrome', dir='build/v12/'+kind+(release?'-release':'')
mkdirSync(dir,{recursive:true})
const html=release?'release-v1.4.1/纸舟-免安装版.html':'build/web/PaperBoat.html'
const base=resolve('build/compression-qa/photo-text.pdf'),original=read(base)
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
const errors=[],stats={kind,source:original.length}
let page
try{
  page=await browser.newPage({viewport:{width:390,height:844},offline:true,acceptDownloads:true,hasTouch:true,locale:'zh-CN',colorScheme:'light'})
  page.setDefaultTimeout(35000)
  page.on('pageerror',e=>{console.log(e.message);errors.push(e.message.slice(0,230))})
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Network '+r.url())})
  const shot=async name=>{
    await page.waitForTimeout(170)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+name)
    await page.screenshot({path:dir+'/'+name+'.png',animations:'disabled',fullPage:true})
  }
  const click=sel=>page.locator(sel).first().click()
  const act=k=>click('[data-action="'+k+'"]')
  const select=files=>page.locator('#picker').setInputFiles(files)
  await page.goto(pathToFileURL(resolve(html)).href,{timeout:65000})
  await page.waitForSelector('.hero')
  await shot('home')
  assert.equal(await page.locator('.grid .tool').count(),17)
  await select(base)
  await click('dialog [data-id=pdfcompress]')
  assert.equal(await page.locator('[data-choice=pdfCompression][aria-pressed=true]').getAttribute('data-value'),'balanced')
  await shot('settings')
  const compare=async side=>{
    await click('[data-action=side][data-id='+side+']')
    await page.waitForSelector('.pdf-sides [data-id='+side+'][aria-pressed=true]:not(:disabled)')
    await page.waitForSelector('#preview canvas')
    assert.equal(await page.locator('#preview canvas').count(),1)
  }
  const verify=async(name,bytes,source)=>{
    const orig=await PDFDocument.load(source),doc=await PDFDocument.load(bytes)
    assert.equal(doc.getPageCount(),orig.getPageCount())
    for(const [i,p] of doc.getPages().entries()){
      const match=orig.getPage(i)
      assert.deepEqual(p.getSize(),match.getSize())
      const count=page=>page.node.lookup(PDFName.of('Annots'))?.size()||0
      assert.equal(count(p),count(match))
    }
    assert.ok(bytes.length<=source.length)
    stats[name]=bytes.length
  }
  for(const mode of ['balanced','small','lossless']){
    await click('[data-choice=pdfCompression][data-value='+mode+']')
    await act('run')
    await page.waitForSelector('.completed')
    if(await page.locator('.error-panel').count())throw Error(await page.locator('.error-panel').innerText())
    assert.equal(await page.locator('.result').count(),1)
    if(mode==='balanced'){
      await shot('result')
      await act('preview')
      await page.waitForSelector('#preview canvas')
      await shot('comparison')
      await act('next')
      await page.waitForFunction(()=>document.querySelector('#pager').textContent.includes('2 / 2'))
      await compare('original')
      assert.ok((await page.locator('#pager').innerText()).includes('2 / 2'))
      await compare('output')
      await act('prev')
      await page.waitForFunction(()=>document.querySelector('#pager').textContent.includes('1 / 2'))
      await act('close')
    }
    const [download]=await Promise.all([page.waitForEvent('download'),act('save')])
    const target=dir+'/'+mode+'.pdf'
    await download.saveAs(target)
    await verify(mode,read(target),original)
    await act('resume')
  }
  assert.ok(stats.balanced<stats.source&&stats.small<stats.balanced,JSON.stringify(stats))
  await act('clear')
  await select([base,resolve('test/fixtures/password.pdf'),resolve('test/fixtures/坏文件.pdf')])
  await act('run');await page.waitForSelector('.completed')
  assert.equal(await page.locator('.result').count(),1)
  assert.equal(await page.locator('.error-panel .err-row').count(),2)
  await act('resume');await act('leave');await act('clear')
  const payload=Array.from({length:8},(_,i)=>({name:'sample-'+i+'.pdf',mimeType:'application/pdf',buffer:original}))
  await select(payload)
  await click('[data-choice=pdfCompression][data-value=balanced]')
  await act('run')
  await act('cancel')
  await page.waitForSelector('#settings')
  assert.equal(await page.locator('.file-area li').count(),payload.length)
  await act('home')
  await click('[data-id=imgpdf]')
  const files=Array.from({length:35},(_,i)=>({name:'photo-'+i+'.jpg',mimeType:'image/jpeg',buffer:read('test/fixtures/photo.jpg')}))
  await select(files)
  await page.waitForSelector('img.loaded')
  await page.waitForTimeout(600)
  stats.firstPreviews=await page.locator('.file-area img.loaded').count()
  assert.ok(stats.firstPreviews>0&&stats.firstPreviews<files.length/2,'should load viewport only')
  await page.locator('.file-area .items').evaluate(el=>el.scrollTop=el.scrollHeight)
  await page.waitForSelector('.file-area li:last-child img.loaded')
  await act('clear')
  await act('home')
  await page.setViewportSize({width:320,height:665})
  await act('theme')
  await click('[data-id=pdfcompress]')
  await select(base)
  await shot('narrow')
  await act('run')
  await act('preview')
  await page.waitForSelector('#preview canvas')
  await shot('narrow-preview')
  await act('close')
  assert.deepEqual(errors,[])
  write(dir+'/report.json',JSON.stringify(stats,null,2))
  console.log('Passed',stats)
}catch(e){
  await page?.screenshot({path:dir+'/failure.png',timeout:6000}).catch(()=>{})
  throw e
}finally{await browser.close()}
