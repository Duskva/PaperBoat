// Controlled phone-sized desktop exercise. No user files or network connections.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {PDFDocument} from 'pdf-lib'
import {mountainJPEG} from './pdf-compress-sample.mjs'
import {chromium} from 'playwright-core'
const dir='build/v12/stress'
mkdirSync(dir,{recursive:true})
const input=resolve(dir,'Ledger12.pdf'),count=72
async function make(){
  const picture=mountainJPEG()
  const doc=await PDFDocument.create()
  for(let i=1;i<=count;i++){
    const p=doc.addPage([600,440])
    const x=await doc.embedJpg(picture)
    p.drawImage(x,{x:0,y:40,width:600,height:400})
    p.drawText('Ledger page '+i+' of '+count,{x:30,y:15,size:13})
  }
  const data=await doc.save()
  assert.ok(data.length>35*1024*1024 && data.length<50*1024*1024)
  writeFileSync(input,data)
  return data.length
}
const bytes=await make()
const browser=await chromium.launch({headless:true, executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
const stats={inputBytes:bytes,pages:count,abortMs:[]},errors=[]
try{
  const page=await browser.newPage({viewport:{width:390,height:844},offline:true,locale:'zh-CN',acceptDownloads:true})
  page.setDefaultTimeout(60000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  await page.goto(pathToFileURL(resolve('build/web/PaperBoat.html')).href)
  await page.locator('[data-id="pdfcompress"]').first().click()
  await page.locator('#picker').setInputFiles(input)
  const act=name=>page.locator('[data-action="'+name+'"]').first().click()
  await page.locator('[data-value=small]').click()
  for(let i=0;i<2;i++){
    await act('run')
    await page.waitForFunction(()=>document.querySelector('#jobLabel')?.textContent.includes('张图片'))
    const started=Date.now()
    await act('cancel')
    await page.waitForSelector('#settings')
    stats.abortMs.push(Date.now()-started)
    assert.equal(await page.locator('.file-area li').count(),1)
    assert.equal(await page.locator('.result').count(),0)
  }
  const start=Date.now()
  await act('run')
  await page.waitForSelector('.completed',{timeout:120000})
  stats.finalMs=Date.now()-start
  assert.equal(await page.locator('.result').count(),1)
  const [download]=await Promise.all([page.waitForEvent('download'),act('save')])
  const target=dir+'/output.pdf'
  await download.saveAs(target)
  const out=readFileSync(target)
  assert.ok(out.length<bytes*.3)
  assert.equal((await PDFDocument.load(out)).getPageCount(),count)
  stats.outputBytes=out.length
  stats.notice=await page.locator('.file-note').innerText()
  assert.match(stats.notice,/已压缩 72 张图片/)
  assert.deepEqual(errors,[])
  writeFileSync(dir+'/report.json',JSON.stringify(stats,null,2))
  console.log(stats)
}finally{await browser.close()}
