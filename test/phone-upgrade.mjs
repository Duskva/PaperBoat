// Run after building PaperBoat.html and generating the scanner QA fixtures.
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync as read,writeFileSync as write,rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {PDFDocument} from 'pdf-lib'
import {unzipSync} from 'fflate'
import {loadImage} from '@napi-rs/canvas'

process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const dir='build/upgrade-test/'+(wk?'webkit':'chrome')
const bundle=resolve('build/web/PaperBoat.html'), shadow=resolve('build/scan-qa/shadow-input.png')
const scan=resolve('test/fixtures/scan.png'), source=resolve('test/fixtures/中文.pdf')
const input=await PDFDocument.load(read(source))
const stats={browser:wk?'WebKit':'Chrome',width:390,offline:true},bugs=[]
mkdirSync(dir,{recursive:true})
for(const old of ['failure.png','report.json'])rmSync(dir+'/'+old,{force:true})
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({
  headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
})
let page
try{
  page=await browser.newPage({acceptDownloads:true,offline:true,hasTouch:true,
    viewport:{width:390,height:844},colorScheme:'light',locale:'zh-CN'})
  page.setDefaultTimeout(15000)
  const localOrigin='https://paperboat.test/index.html'
  page.on('pageerror',e=>bugs.push(e.message.slice(0,240)))
  page.on('request',r=>{if(/^https?:/.test(r.url())&&r.url()!==localOrigin)bugs.push('Network attempt '+r.url())})
  const action=name=>page.locator('[data-action="'+name+'"]').first()
  const act=name=>action(name).click()
  const shot=async (name,fullPage=true)=>{
    const sizes=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth])
    if(sizes[0]>sizes[1]+2)bugs.push('Horizontal overflow on '+name+' '+sizes.join('/'))
    await page.screenshot({path:dir+'/'+name+'.png',fullPage,animations:'disabled'})
  }
  const start=async (id,...files)=>{
    await page.locator('.hero').waitFor()
    await page.locator('[data-id="'+id+'"]').first().click()
    await page.locator('#picker').setInputFiles(files)
    await page.locator('.file-area .item').nth(files.length-1).waitFor()
  }
  const enable=async key=>{
    const b=page.locator('[data-toggle="'+key+'"]')
    assert.equal(await b.getAttribute('aria-checked'),'false',key+' default')
    await b.click()
    assert.equal(await b.getAttribute('aria-checked'),'true',key+' enabled')
  }
  const run=async ()=>{
    await act('run')
    await page.waitForSelector('.completed',{timeout:50000})
    assert.equal(await page.locator('.error-panel').count(),0,(await page.locator('.error-panel').allInnerTexts()).join())
    assert.equal(await page.locator('.result').count(),1)
  }
  const save=async name=>{
    const [file]=await Promise.all([page.waitForEvent('download'),act('save')])
    assert.ok(file.suggestedFilename().toLowerCase().endsWith(name.slice(name.lastIndexOf('.'))),file.suggestedFilename())
    await file.saveAs(dir+'/'+name)
    await act('home')
    await page.locator('.hero').waitFor()
    return read(dir+'/'+name)
  }
  const records=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('paperboat.history.v1')))
  const history=async enabled=>{
    await act('history')
    await page.locator('dialog[open]').waitFor()
    assert.equal(await action('remember').getAttribute('aria-checked'),String(enabled))
  }
  const remember=async enabled=>{
    await act('remember')
    assert.equal(await action('remember').getAttribute('aria-checked'),String(enabled))
  }
  const reload=async ()=>{
    await page.reload({waitUntil:'load',timeout:50000})
    await page.waitForSelector('.hero')
  }

  await page.goto(pathToFileURL(bundle).href,{waitUntil:'load',timeout:50000})
  await page.waitForSelector('.hero')
  const canStore=await page.evaluate(()=>{try{localStorage.setItem('qa.probe','yes');return true}catch{return false}})
  if(canStore)await reload()
  const persists=canStore&&await page.evaluate(()=>{const item=localStorage.getItem('qa.probe');localStorage.removeItem('qa.probe');return item==='yes'})
  if(!persists){
    // Some WebKit builds isolate file: storage. Provide only the same local bytes on a test origin.
    await page.route(localOrigin,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:read(bundle)}))
    await page.goto(localOrigin,{waitUntil:'load',timeout:50000})
    await page.waitForSelector('.hero')
  }
  stats.storage=persists?'file':'intercepted local origin'
  await shot('home')
  await history(false)
  assert.equal(await records(),null)
  await shot('history-default',false)
  await remember(true)
  assert.deepEqual(await records(),[])
  await act('close')

  await start('compress',shadow)
  const target=page.locator('[data-field="targetKB"]')
  assert.equal(await target.inputValue(),'')
  await target.fill('81921')
  await act('run')
  assert.equal(await target.evaluate(el=>el===document.activeElement),true,'invalid KB should not start conversion')
  await target.fill('24')
  await shot('compress')
  await run()
  assert.equal((await action('preview').innerText()).trim(),'对比')
  await shot('compress-result')
  await act('preview')
  await page.locator('.comparison canvas').nth(1).waitFor()
  const slider=page.locator('dialog input[type=range]')
  assert.equal(await slider.inputValue(),'50')
  await slider.fill('38')
  assert.equal(await page.locator('.comparison').evaluate(el=>el.style.getPropertyValue('--split')),'38%')
  await shot('compare',false)
  await act('close')
  const compressed=await save('compressed.jpg')
  assert.equal(compressed.readUInt16BE(0),0xffd8)
  assert.ok(compressed.length<=24*1024,'compressed output exceeds 24 KB')
  const image=await loadImage(compressed)
  assert.ok(image.width>1&&image.height>1)
  stats.compressed={bytes:compressed.length,width:image.width,height:image.height}
  await reload()
  await history(true)
  const log=await records()
  assert.equal(log.length,1)
  assert.deepEqual(Object.keys(log[0]).sort(),['count','id','size','time'],'only non-file metadata should persist')
  assert.equal(log[0].id,'compress')
  assert.equal(log[0].size,compressed.length)
  assert.match(await page.locator('dialog').innerText(),/图片压缩/)
  await shot('history-reloaded',false)
  await act('forget')
  assert.deepEqual(await records(),[])
  assert.doesNotMatch(await page.locator('dialog').innerText(),/图片压缩/)
  await act('close')

  await start('imgpdf',scan,shadow)
  const rows=page.locator('.file-area .items')
  await rows.scrollIntoViewIfNeeded()
  const filenames=()=>rows.locator('bdi').allTextContents()
  assert.deepEqual(await filenames(),['scan.png','shadow-input.png'])
  const [a,b]=await Promise.all([0,1].map(i=>rows.locator('.grip').nth(i).boundingBox()))
  const x=a.x+a.width/2,y=a.y+a.height/2,end=b.y+b.height/2
  const cdp=wk?null:await page.context().newCDPSession(page)
  const touch=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:y===undefined?[]:[{x,y,id:1}]})
  if(cdp)await touch('touchStart',y)
  else{await page.mouse.move(x,y);await page.mouse.down()}
  await rows.locator('.carried').waitFor()
  if(cdp)for(let i=1;i<=8;i++)await touch('touchMove',y+(end-y)*i/8)
  else await page.mouse.move(x,end,{steps:8})
  await rows.locator('.insert-bottom').waitFor()
  await shot('reorder',false)
  if(cdp){await touch('touchEnd');await cdp.detach()}
  else await page.mouse.up()
  assert.deepEqual(await filenames(),['shadow-input.png','scan.png'])
  stats.reorder=cdp?'touch':'mouse'
  await enable('scanCrop')
  await enable('scanClean')
  await shot('scanner')
  await run()
  const note=await page.locator('.result .file-note').innerText()
  assert.match(note,/已自动裁切 1 页/)
  assert.match(note,/已增强 2 页/)
  stats.scan=note
  await shot('scan-result')
  await act('preview')
  await page.waitForSelector('dialog canvas')
  await shot('scan-preview',false)
  await act('close')
  const pdf=await PDFDocument.load(await save('scan.pdf'))
  assert.equal(pdf.getPageCount(),2)
  const [first,last]=pdf.getPages().map(p=>p.getSize())
  assert.ok(first.height>first.width&&last.width>last.height,'scanned PDF must follow reordered input')
  await history(true)
  assert.deepEqual((await records()).map(r=>r.id),['imgpdf'])
  await remember(false)
  assert.equal(await records(),null)
  await act('close')
  await reload()
  await history(false)
  assert.doesNotMatch(await page.locator('dialog').innerText(),/图片转 PDF/)
  await act('close')

  for(const id of ['pdfimg','extract']){
    const split=id==='extract',suffix=split?'pdf':'png'
    await start(id,source)
    if(split){
      await enable('single')
      await page.locator('[data-field="range"]').fill('2,1')
    }
    await enable('zipPages')
    await shot(id+'-zip')
    await run()
    assert.equal(await action('zip').count(),0)
    assert.match(await page.locator('.result bdi').innerText(),/\.zip$/i)
    await shot(id+'-result')
    const files=unzipSync(await save(id+'.zip')),names=Object.keys(files)
    const order=split?[2,1]:[1,2]
    assert.deepEqual(names,order.map(i=>'中文-第00'+i+'页.'+suffix))
    assert.notDeepEqual(files[names[0]],files[names[1]])
    for(const [i,name] of names.entries()){
      const bytes=files[name],original=input.getPage(order[i]-1)
      if(split){
        const pagePDF=await PDFDocument.load(bytes)
        assert.equal(pagePDF.getPageCount(),1)
        assert.ok(Buffer.from(pagePDF.getPage(0).node.Contents().getContents()).equals(original.node.Contents().getContents()))
      }else{
        assert.equal(Buffer.from(bytes.subarray(0,8)).toString('hex'),'89504e470d0a1a0a')
        const png=await loadImage(Buffer.from(bytes))
        assert.deepEqual([png.width,png.height],[original.getWidth()*2,original.getHeight()*2])
      }
    }
    stats[id]=names
    assert.equal(await records(),null,'history must remain off')
  }
  assert.deepEqual(bugs,[])
  write(dir+'/report.json',JSON.stringify(stats,null,2))
  console.log(stats)
}catch(e){
  console.error(bugs)
  await page?.screenshot({path:dir+'/failure.png',animations:'disabled',timeout:3000}).catch(()=>{})
  throw e
}finally{
  await browser.close()
}
