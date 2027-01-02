// Exercise all new controls with no network. Pass --release for the HTML
// and sample data actually extracted by test/share-package.mjs.
import {readFileSync as read,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {PDFDocument} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit'),release=process.argv.includes('--release')
const dir='build/v13/'+(wk?'webkit':'chrome')+(release?'-release':'')
mkdirSync(dir,{recursive:true})
const input=release?'build/packed-test/13-混合页面.pdf':'build/blink/merge.pdf'
const picture=release?'build/packed-test/06-文字截图.png':'test/fixtures/scan.png'
const html=release?'build/packed-test/纸舟-免安装版.html':'build/web/PaperBoat.html'
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,offline:true,acceptDownloads:true,colorScheme:'light',locale:'zh-CN'})
const errors=[]
page.setDefaultTimeout(35000)
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
const locate=q=>page.locator(q).first()
const click=q=>locate(q).click()
const act=k=>click('[data-action='+k+']')
const edit=k=>click('[data-edit='+k+']')
const select=f=>page.locator('#picker').setInputFiles(f)
const shot=async name=>{
  await page.waitForTimeout(200)
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflow')
  await page.screenshot({path:dir+'/'+name+'.png',fullPage:true,animations:'disabled'})
}
const save=async file=>{
  const download=page.waitForEvent('download')
  await act('save')
  await (await download).saveAs(dir+'/'+file)
  return read(dir+'/'+file)
}
async function pdfText(bytes){
  const pdf=await getDocument({data:Uint8Array.from(bytes),useSystemFonts:true,verbosity:0}).promise
  const text=[]
  try{
    for(let n=1;n<=pdf.numPages;n++){
      const p=await pdf.getPage(n)
      text.push((await p.getTextContent()).items.map(it=>it.str).join(''))
    }
    return text
  }finally{await pdf.loadingTask.destroy()}
}
try{
  await page.goto(pathToFileURL(resolve(html)).href,{timeout:80000})
  await page.waitForSelector('.hero')
  await select(input)
  await click('dialog [data-id=organize]')
  await page.waitForFunction(()=>document.querySelectorAll('.mini-page canvas').length===3)
  await shot('organize')
  const order=async()=>page.locator('.mini-page').evaluateAll(els=>els.map(e=>+e.dataset.source))
  const pick=async n=>page.locator('.select-page').nth(n).click()
  const drag=async(from,to)=>{
    const a=await page.locator('.page-handle').nth(from).boundingBox()
    const b=await page.locator('.select-page').nth(to).boundingBox()
    await page.mouse.move(a.x+a.width/2,a.y+a.height/2)
    await page.mouse.down()
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:8})
    await page.mouse.up()
  }
  await drag(2,0)
  assert.deepEqual(await order(),[3,1,2])
  await edit('right')
  await edit('duplicate')
  await edit('after')
  assert.deepEqual(await order(),[3,1,3,2])
  await edit('undo')
  assert.deepEqual(await order(),[3,3,1,2])
  await edit('redo')
  await edit('left')
  await edit('remove')
  assert.deepEqual(await order(),[3,1,2])
  await edit('all')
  assert(await locate('[data-edit=remove]').isDisabled())
  await edit('left')
  await edit('undo')
  await edit('multi')
  await pick(1)
  await edit('duplicate')
  await edit('right')
  assert.deepEqual(await order(),[3,1,1,2])
  await act('inspect')
  await page.waitForSelector('#preview canvas')
  assert.match(await page.locator('#pager').innerText(),/3 \/ 4/)
  assert(await page.locator('#preview canvas').evaluate(c=>c.height>c.width))
  await act('next')
  await page.waitForFunction(()=>document.querySelector('#pager').innerText.includes('4 / 4'))
  assert.match(await page.locator('#modal-title').innerText(),/原第 2 页/)
  await act('close')
  await page.setViewportSize({width:320,height:680})
  await shot('organize320')
  await act('theme')
  await page.setViewportSize({width:1250,height:905})
  await shot('organize-dark')
  await act('theme')
  await page.setViewportSize({width:390,height:844})
  await act('home')
  await page.waitForSelector('dialog [data-action=leave]')
  await act('close')
  await act('run')
  await page.waitForSelector('.result')
  await act('preview')
  await page.waitForSelector('#preview canvas')
  await act('close')
  const organized=await save('organized.pdf')
  const out=await PDFDocument.load(organized)
  assert.deepEqual(out.getPages().map(p=>p.getRotation().angle),[90,0,90,0])
  const original=await pdfText(read(input))
  assert.deepEqual(await pdfText(organized),[original[2],original[0],original[0],original[1]])
  await act('resume')
  await page.waitForSelector('.mini-page canvas')
  assert.deepEqual(await order(),[3,1,1,2])
  await edit('reset')
  assert.deepEqual(await order(),[1,2,3])
  await act('home')
  await click('[data-id=pdftext]')
  await select(input)
  await click('[data-toggle=pageLabels]')
  await page.locator('[data-field=range]').fill('3,2')
  await shot('pdftext')
  await act('run')
  await act('preview')
  const text=await page.locator('.readout').inputValue()
  assert.match(text,/第 3 页[\s\S]*纸舟可以离线处理文件[\s\S]*第 2 页[\s\S]*第二页的表格/)
  await shot('txt-preview')
  await act('close')
  assert.equal((await save('mixed.txt')).toString('utf8').replace(/\r/g,''),'\ufeff'+text)
  await act('home')
  await click('[data-id=imgpdf]')
  await select(picture)
  assert.equal(await locate('[data-toggle=searchable]').getAttribute('aria-checked'),'false')
  await click('[data-toggle=searchable]')
  await click('[data-choice=paper][data-value=a4]')
  await shot('searchable')
  await act('run')
  const searchable=await save('searchable.pdf')
  assert.match((await pdfText(searchable))[0],/纸舟可以离线处理文件/)
  await act('home')
  await click('[data-id=organize]')
  await select('test/fixtures/password.pdf')
  await page.waitForSelector('#editor [role=alert]')
  assert(await locate('[data-action=run]').isDisabled())
  await act('clear')
  await select(input)
  await page.waitForSelector('.mini-page canvas')
  await act('home')
  await select([input,'test/fixtures/中文.pdf'])
  await page.waitForSelector('dialog [data-id=pdftext]')
  assert.equal(await page.locator('dialog [data-id=organize]').count(),0)
  assert.deepEqual(errors,[])
  console.log(dir,'offline editor, saved PDF, OCR TXT, searchable PDF and password recovery OK')
}catch(err){
  await page.screenshot({path:dir+'/error.png',fullPage:true})
  console.log((await page.locator('body').innerText()).slice(0,500))
  throw err
}finally{await browser.close()}

