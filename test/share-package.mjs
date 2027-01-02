/** Read the shipping ZIP, not the development browser harness. No network. */
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {unzipSync} from 'fflate'
import {PDFDict,PDFDocument,PDFName,PDFRawStream} from 'pdf-lib'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const dist=resolve('release-v1.4.1')
const zip=name=>unzipSync(readFileSync(resolve(dist,name)))
const raw=zip('纸舟-发给朋友.zip')
const folder=resolve('build/packed-test')
mkdirSync(folder,{recursive:true})
const html='纸舟-免安装版.html'
assert.ok(Buffer.from(raw[html]).equals(Buffer.from(raw['纸舟.app/Contents/Resources/PaperBoat.html'])))
assert.ok(Buffer.from(raw['纸舟-安卓.apk']).equals(readFileSync(resolve(dist,'纸舟-安卓.apk'))))
assert.ok(Buffer.from(raw[html]).equals(readFileSync(resolve(dist,html))))
assert.ok(Buffer.from(raw['先看这里.txt']).toString().includes('1.4.1'))
assert.ok(!Object.keys(raw).some(path=>/office-kit|\.p12|\.keystore|源码|增强版/i.test(path)))
const samples=Object.keys(raw).filter(n=>/^真机样例\/\d\d-.+/.test(n)).sort()
assert.equal(samples.length,15)
assert.equal(samples[12],'真机样例/13-混合页面.pdf')
assert.equal(samples[8],'真机样例/09-照片与文字.pdf')
assert.equal(samples[11],'真机样例/12-日期时间.xlsx')
assert.equal(samples[7],'真机样例/08-倾斜纸张.png')
const standalone=zip('纸舟-真机测试样例.zip')
assert.equal(Object.keys(standalone).length,samples.length+1)
for(const name of [...samples,'真机样例/真机测试.txt']){
  const short=name.split('/').pop()
  assert.ok(Buffer.from(raw[name]).equals(Buffer.from(standalone[short])),short)
}
const local={}
for(const name of [html,...samples]) {
  const dest=resolve(folder,name.split('/').pop())
  assert.ok(dest.startsWith(folder))
  // Identical files may already be open in another browser's file picker.
  if(!existsSync(dest)||!readFileSync(dest).equals(raw[name]))writeFileSync(dest,raw[name])
  local[name]=dest
}
const wk=process.argv.includes('--webkit')
const engine=wk?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
const result=resolve(folder,wk?'webkit.pdf':'chrome.pdf')
const errors=[]
try{
  const page=await engine.newPage({offline:true,acceptDownloads:true,viewport:{width:wk?1100:390,height:844},locale:'zh-CN'})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Attempted network access')})
  await page.goto(pathToFileURL(local[html]).href,{timeout:65000})
  await page.waitForSelector('.hero')
  assert.equal(await page.evaluate(()=>typeof window.testKit),'undefined')
  const act=async a=>page.locator('[data-action="'+a+'"]').first().click()
  await page.locator('#picker').setInputFiles(samples.slice(0,3).map(k=>local[k]))
  assert.equal(await page.locator('.file-area .item').count(),3)
  await page.locator('[data-toggle="merge"]').click()
  await page.locator('[data-field="pdfName"]').fill('三份文件合并.pdf')
  await act('run')
  await page.waitForSelector('.completed',{timeout:65000})
  assert.equal(await page.locator('.result').count(),1)
  assert.equal(await page.locator('.error-panel').count(),0)
  const download=page.waitForEvent('download')
  await act('save')
  const f=await download
  assert.equal(f.suggestedFilename(),'三份文件合并.pdf')
  await f.saveAs(result)
  assert.equal((await PDFDocument.load(readFileSync(result))).getPageCount(),4)
  await act('home')
  await page.locator('#picker').setInputFiles([local[samples[5]],local[samples[6]]])
  await page.locator('dialog [data-id="imgpdf"]').click()
  await act('run')
  await page.waitForSelector('.result')
  await act('preview')
  await page.waitForSelector('canvas')
  await act('next')
  await page.waitForFunction(()=>document.querySelector('#pager').textContent.includes('2 / 2'))
  await act('close')
  await act('home')
  await act('leave')
  // Exercise the actual synthetic page in the ZIP, including the PDF preview.
  await page.locator('#picker').setInputFiles(local[samples[7]])
  await page.locator('dialog [data-id="imgpdf"]').click()
  await page.locator('[data-toggle="scanCrop"]').click()
  await page.locator('[data-toggle="scanClean"]').click()
  await act('run')
  await page.waitForSelector('.result',{timeout:45000})
  await act('preview')
  await page.waitForSelector('#preview canvas',{timeout:45000})
  const scan=await page.locator('#preview canvas').evaluate(c=>{
    const {width:w,height:h}=c
    const ctx=c.getContext('2d')
    const paper=ctx.getImageData(Math.floor(w*.75),Math.floor(h*.04),1,1).data
    const data=ctx.getImageData(0,0,w,h).data
    let red=0,blue=0,ink=0
    for(let i=0;i<data.length;i+=28){
      if(data[i]>data[i+2]+90)red++
      if(data[i+2]>data[i]+60)blue++
      if(data[i]+data[i+1]+data[i+2]<300)ink++
    }
    return {ratio:w/h,white:Math.min(...paper),red,blue,ink}
  })
  assert.ok(scan.ratio>.72&&scan.ratio<.78&&scan.white>224,JSON.stringify(scan))
  assert.ok(scan.red>10&&scan.blue>10&&scan.ink>10,JSON.stringify(scan))
  await act('close')
  const scanned=page.waitForEvent('download')
  await act('save')
  const scanFile=resolve(folder,wk?'webkit-scan.pdf':'chrome-scan.pdf')
  await (await scanned).saveAs(scanFile)
  const pdf=await PDFDocument.load(readFileSync(scanFile))
  assert.equal(pdf.getPageCount(),1)
  const {width,height}=pdf.getPage(0).getSize()
  assert.ok(width>470&&width<540&&height>630&&height<710)
  await act('home')
  await act('help')
  await act('licenses')
  await page.waitForFunction(()=>document.querySelector('.licenses').textContent.includes('GNU LESSER GENERAL PUBLIC LICENSE'))
  const notices=await page.locator('.licenses').textContent()
  for(const phrase of ['Duskva and PaperBoat contributors','Fair Oaks Labs','Jameson Little',
      'Feross Aboukhadijeh, and other contributors','Redistributions in binary form']){
    assert.ok(notices.includes(phrase),phrase)
  }
  await act('close')
  assert.deepEqual(errors,[])
  await page.locator('#picker').setInputFiles(local[samples[8]])
  await page.locator('dialog [data-id="pdfcompress"]').click()
  await act('run')
  await page.waitForSelector('.result')
  const [compressed]=await Promise.all([page.waitForEvent('download'),act('save')])
  const compressedFile=resolve(folder,wk?'webkit-small.pdf':'chrome-small.pdf')
  await compressed.saveAs(compressedFile)
  const smaller=readFileSync(compressedFile)
  assert.ok(smaller.length<raw[samples[8]].length)
  assert.equal((await PDFDocument.load(smaller)).getPageCount(),2)
  await act('home')
  // Sample 09 links both pages. Verify the downloaded bytes, including unlisted objects.
  const source=await PDFDocument.load(raw[samples[8]])
  const original=source.getPages().map(p=>Buffer.from(p.node.Contents().lookup(0).contents))
  assert.ok(source.getPages().every(p=>p.node.Annots()?.size()))
  assert.notDeepEqual(original[0],original[1])
  for(const zipPages of [false,true]){
    await page.locator('[data-id="extract"]').first().click()
    await page.locator('#picker').setInputFiles(local[samples[8]])
    await page.waitForSelector('.file-area .item')
    await page.locator('[data-field="range"]').fill('1')
    if(zipPages){
      await page.locator('[data-toggle="single"]').click()
      await page.locator('[data-toggle="zipPages"]').click()
    }
    await act('run')
    await page.waitForSelector('.result')
    const [download]=await Promise.all([page.waitForEvent('download'),act('save')])
    const dest=resolve(folder,(wk?'webkit':'chrome')+'-selection.'+(zipPages?'zip':'pdf'))
    await download.saveAs(dest)
    const bytes=readFileSync(dest)
    const files=zipPages?Object.values(unzipSync(bytes)):[bytes]
    assert.equal(files.length,1)
    const output=await PDFDocument.load(files[0])
    const objects=output.context.enumerateIndirectObjects().map(([,v])=>v)
    assert.equal(output.getPageCount(),1)
    assert.equal(objects.filter(v=>v instanceof PDFDict&&v.lookup(PDFName.of('Type'))===PDFName.of('Page')).length,1)
    const streams=objects.filter(v=>v instanceof PDFRawStream)
    assert.deepEqual(original.map(data=>streams.some(s=>data.equals(s.contents))),[true,false])
    await act('home')
  }
  console.log('Sample 09 PDF and ZIP: retained first page only, no second-page drawing stream')
  await page.locator('#picker').setInputFiles(samples.slice(9,12).map(n=>local[n]))
  await act('run')
  await page.waitForSelector('.completed',{timeout:75000})
  assert.equal(await page.locator('.error-panel').count(),0)
  assert.equal(await page.locator('.result').count(),3)
  assert.deepEqual(errors,[])
  console.log(wk?'WebKit':'Chrome','released HTML + 15 shipped samples: merge 2+1+1, Unicode filenames, image pages, scan PDF, compression, Office layout and license viewer OK')
}finally{await engine.close()}
