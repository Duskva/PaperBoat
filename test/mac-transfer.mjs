/** Exercise the production page's WKScriptMessageHandler protocol in WebKit.
 * The receiver is a test double. This cannot test a native macOS window. */
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {webkit}=await import('playwright-core')
const browser=await webkit.launch({headless:true})
const errors=[]
try{
  const page=await browser.newPage({offline:true,locale:'zh-CN',viewport:{width:1100,height:780}})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Network attempt')})
  await page.addInitScript(()=>{
    window.saves=[]
    let entry
    const handlers={paperBoat:{postMessage:m=>{
      if(m.type==='begin')entry={name:m.name,expected:m.size,chunks:[],type:m.mime}
      if(m.type==='data')entry.chunks.push(m.chunk)
      if(m.type==='abort')entry=null
      if(m.type==='end'){
        window.saves.push(entry)
        const response=window.saves.length===1?'已取消保存':'文件已保存'
        setTimeout(()=>window.boatTransferFinished(true,response),40)
      }
    }}}
    Object.defineProperty(window,'webkit',{value:{messageHandlers:handlers},configurable:true})
  })
  await page.goto(pathToFileURL(resolve('build/darwin/PaperBoat.app/Contents/Resources/PaperBoat.html')).href)
  const act=async a=>page.locator('[data-action="'+a+'"]').first().click()
  await page.locator('[data-id="pdfimg"]').click()
  await page.locator('#picker').setInputFiles(resolve('test/fixtures/中文.pdf'))
  const dpi=page.locator('[data-choice="dpi"][data-value="216"]')
  if(await dpi.count())await dpi.click()
  await act('run')
  await page.waitForSelector('.completed')
  assert.equal(await page.locator('.result').count(),2)
  assert.equal(await page.locator('[data-action="share"]').count(),0)
  await act('zip')
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('已取消保存'))
  await act('home')
  await page.waitForSelector('dialog [data-action="leave"]')
  await page.locator('dialog .confirm [data-action="close"]').click()
  await act('zip')
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('文件已保存'))
  const saves=await page.evaluate(()=>saves)
  assert.equal(saves.length,2)
  for(const rec of saves){
    const buf=Buffer.concat(rec.chunks.map(p=>Buffer.from(p,'base64')))
    assert.equal(rec.expected,buf.length)
    assert.equal(rec.name,'纸舟-转换结果.zip')
    const doc=unzipSync(buf)
    assert.equal(Object.keys(doc).length,2)
    console.log('received',rec.name,rec.chunks.length,'chunk(s)',rec.expected,'bytes')
  }
  await act('home')
  await page.waitForSelector('.hero')
  // A second test uses 3 files to guarantee more than one native transfer chunk.
  await page.locator('[data-id="imgfmt"]').click()
  await page.locator('#picker').setInputFiles(['scan.png','photo.jpg','photo.heic'].map(f=>resolve('test/fixtures',f)))
  await page.locator('[data-choice="imgType"][data-value="png"]').click()
  await act('run')
  await page.waitForSelector('.completed')
  await act('zip')
  await page.waitForFunction(()=>window.saves.length===3)
  const third=await page.evaluate(()=>window.saves[2])
  assert.ok(third.chunks.length>=2)
  const bytes=Buffer.concat(third.chunks.map(s=>Buffer.from(s,'base64')))
  assert.equal(bytes.length,third.expected)
  assert.equal(Object.keys(unzipSync(bytes)).length,3)
  mkdirSync('build/reports',{recursive:true})
  writeFileSync('build/reports/bridge.zip',bytes)
  await act('home')
  await page.locator('[data-id="pdfexcel"]').click()
  await page.locator('#picker').setInputFiles(resolve('build/v14-samples/table.pdf'))
  await act('run')
  await act('save')
  await page.waitForFunction(()=>window.saves.length===4)
  const book=await page.evaluate(()=>window.saves[3])
  assert.equal(book.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(book.name,'table-表格.xlsx')
  const sheets=unzipSync(Buffer.concat(book.chunks.map(s=>Buffer.from(s,'base64'))))
  assert.ok(sheets['xl/worksheets/sheet2.xml'])
  assert.deepEqual(errors,[])
  console.log('WebKit local native page: cancel, unsaved guard, ZIP, XLSX and multi-chunk transfers passed',third.chunks.length)
}finally{await browser.close()}
