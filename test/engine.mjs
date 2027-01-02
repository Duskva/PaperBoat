import {readFileSync as read, writeFileSync as write, mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {zipSync,unzipSync,strFromU8,strToU8} from 'fflate'
process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||'tools/browsers')
const {chromium,webkit}=await import('playwright-core')
const wk=process.argv.includes('--webkit')
const dir=wk?'build/wk':'build/blink'
mkdirSync(dir,{recursive:true})
const browser=wk?await webkit.launch({headless:true}):await chromium.launch({
  headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-background-networking','--disable-component-update','--no-first-run']
})
const failures=[],passed=[]
try{
  const page=await browser.newPage({offline:true,acceptDownloads:true})
  page.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.type(),m.text().slice(0,300))})
  page.on('pageerror',e=>console.log('pageerror',e.message,e.stack?.slice(0,400)))
  page.on('request',r=>{if(/^https?:/.test(r.url())) failures.push('attempted access to '+r.url().slice(0,80))})
  await page.goto(pathToFileURL(resolve('build/browser/tests.html')).href,{timeout:90000})
  await page.waitForFunction(()=>!!globalThis.testKit,undefined,{timeout:12000})
  await page.evaluate(()=>{globalThis.out={};globalThis.fixture={}})
  const slideData=unzipSync(read('test/fixtures/sample.pptx'))
  for(const [name,number] of [['hidden.pptx',1],['tucked.pptx',2]]){
    const key='ppt/slides/slide'+number+'.xml'
    slideData[key]=strToU8(strFromU8(slideData[key]).replace('<p:sld ','<p:sld show="false" '))
    const str=Buffer.from(zipSync(slideData)).toString('base64')
    await page.evaluate(({name,str})=>{fixture[name]=new File([Uint8Array.from(atob(str),c=>c.charCodeAt(0))],name,{type:testKit.MIME.pptx})},{name,str})
  }
  for(const file of ['中文.pdf','扫描件.pdf','sample.pptx','basic_test_ppt_file.ppt','Simple.xls','SampleSS.xlsx','中文表格.xlsx','simple.doc','scan.png','photo.jpg','photo.heic','坏文件.pptx','坏文件.pdf','password.pdf','empty.ppt']){
    await page.evaluate(({name,str})=>{fixture[name]=new File([Uint8Array.from(atob(str),c=>c.charCodeAt(0))],name,{type:testKit.MIME[testKit.ext(name)]})},{name:file,str:read('test/fixtures/'+file).toString('base64')})
  }
  const cases=[
    ['oldppt','ppt',['basic_test_ppt_file.ppt']], ['newppt','ppt',['sample.pptx']],['word','word',['simple.doc']],
    ['xls','excel',['Simple.xls']],['xlsx','excel',['SampleSS.xlsx']],['cjk-xls','excel',['中文表格.xlsx'],{fit:true,aspect:'landscape'}],
    ['office-join','office',['sample.pptx','simple.doc'],{merge:true}],
    ['page-select','ppt',['sample.pptx'],{range:'2'}],
    ['hidden','ppt',['hidden.pptx']],['showhidden','ppt',['hidden.pptx'],{includeHidden:true}],
    ['onlyhidden','ppt',['tucked.pptx'],{},'error'],['reveal','ppt',['tucked.pptx'],{includeHidden:true}],
    ['badjoin','office',['sample.pptx','坏文件.pptx','simple.doc'],{merge:true},'partial'],
    ['photo-pdf','imgpdf',['scan.png','photo.jpg'],{paper:'a4',margin:6}],
    ['png','imgfmt',['photo.jpg'],{imgType:'png'}],['webp','imgfmt',['scan.png'],{imgType:'webp'}],
    ['compress','compress',['photo.jpg'],{edge:600,quality:65}],
    ['heic','imgfmt',['photo.heic'],{imgType:'jpg'}],
    ['same-name','imgfmt',['photo.heic','photo.jpg'],{imgType:'png'}],
    ['invalidmerge','merge',['中文.pdf','坏文件.pdf'],{},'error'],
    ['pdf-range','docx',['中文.pdf'],{range:'2'}],['empty-scan','docx',['扫描件.pdf'],{},'error'],
    ['merge','merge',['中文.pdf','扫描件.pdf']],['extract','extract',['中文.pdf'],{range:'2,1'}],
    ['split','extract',['中文.pdf'],{single:true}], ['pdf-img','pdfimg',['中文.pdf'],{range:'1',imgType:'png'}],
    ['pdf-jpg','pdfimg',['中文.pdf'],{range:'2',imgType:'jpg',dpi:180}],
    ['pdf-pptx','pptx',['中文.pdf']], ['edit-pptx','pptx',['中文.pdf'],{pptMode:'edit'}],
    ['pdf-docx','docx',['中文.pdf']],['img-docx','docx',['中文.pdf'],{docMode:'visual'}],
    ['ocr','ocr',['scan.png']], ['scan-docx','docx',['扫描件.pdf'],{docMode:'scan'}],
    ['roundtrip','ppt',['@edit-pptx']],['roundtrip-image','ppt',['@pdf-pptx']],
    ['roundtrip-doc','word',['@scan-docx']],['roundtrip-editdoc','word',['@pdf-docx']],
    ['invalid','ppt',['坏文件.pptx'],{},'error'],['invalidpdf','pdfimg',['坏文件.pdf'],{},'error'],
    ['empty','ppt',['empty.ppt'],{},'error'],['wrongpages','pdfimg',['中文.pdf'],{range:'3-7'},'error'],
    ['password','pptx',['password.pdf'],{},'error'], ['badbatch','ppt',['坏文件.pptx','sample.pptx'],{},'partial'],
  ]
  const filter=process.argv.find(s=>s.startsWith('--only='))?.slice(7)
  for(const [label,id,names,opts,expected] of cases){
    if(filter&&!new RegExp(filter).test(label))continue
    const start=Date.now()
    try {
      const task=page.evaluate(async ({label,id,names,opts})=>{
        const files=names.map(n=>n.startsWith('@')?out[n.slice(1)]:fixture[n])
        if(files.some(f=>!f)) throw Error('Missing preceding conversion')
        const kit=globalThis.testKit,ctrl=new AbortController()
        let ans
        try {
          ans=await kit.batch(files,id,{...kit.defaults(id),...opts},ctrl.signal,()=>{})
        }catch(error){
          // An all-or-nothing merge throws to the application, unlike a failed
          // file in a batch. Check the exact failing index and diagnostic.
          if(label!=='invalidmerge'||!error.message.includes('第 2 份 PDF 无法读取'))throw error
          ans={results:[],errors:[error]}
        }
        const errors=ans.errors.map(e=>e.message)
        const records=[]
        for(const r of ans.results){
          const file=new File([r.blob],r.name,{type:r.blob.type})
          out[label]=file
          const data=new Uint8Array(await file.arrayBuffer())
          records.push({name:r.name,pages:r.pages,bytes:kit.asBase64(data),size:file.size,notice:r.notice,type:file.type,text:r.text?.slice(0,100)})
        }
        return {errors,records}
      },{label,id,names,opts})
      let timer
      const r=await Promise.race([task,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Timed out')),45000))]).finally(()=>clearTimeout(timer))
      const f=r.records[0]
      console.log(label,(Date.now()-start)+'ms',f?[f.name,f.size,f.notice||'',f.text||''].join(' '):'',...r.errors)
      if(expected==='error')assert.ok(r.errors.length>0&&!r.records.length)
      else {
        assert.equal(r.errors.length,expected==='partial'?1:0)
        assert.ok(f?.size>10)
        for (const [idx,row] of r.records.entries())write(dir+'/'+label+(idx?'-'+idx:'')+'.'+row.name.split('.').pop(),Buffer.from(row.bytes,'base64'))
        if(label==='ocr')assert.match(f.text,/中文/)
        if(label==='split')assert.equal(r.records.length,2)
        if(label==='hidden')assert.equal(f.pages,1)
        if(label==='showhidden'||label==='reveal')assert.equal(f.pages,2)
        if(label==='badjoin'||label==='same-name'){
          assert.equal(r.records.length,2)
          assert.notEqual(f.name,r.records[1].name)
        }
        if(label==='webp')assert.equal(Buffer.from(f.bytes,'base64').toString('ascii',8,12),'WEBP')
      }
      passed.push(label)
    }catch(e){failures.push(label+': '+e.message.slice(0,300));console.log('FAIL',failures.at(-1))}
  }
}finally{await browser.close()}
write(dir+'/tests.json',JSON.stringify({passed,failures},null,2))
console.log('Passed',passed.length,'failed',failures)
if(failures.length)process.exitCode=1
