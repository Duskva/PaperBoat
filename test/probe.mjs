import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {Ream} from 'reamkit'
import {unzipSync} from 'fflate'
import {PDFDocument} from 'pdf-lib'
const r=unzipSync(readFileSync('vendor/paper-fonts.zip'))
const fonts={regular:r['400.ttf'],bold:r['700.ttf']}
globalThis.fetch=()=>{throw Error("offline")}
mkdirSync('build/probes',{recursive:true})
for (const file of readdirSync('test/fixtures').filter(f=>/\.(pptx?|docx?|xlsx?)$/i.test(f))) {
 try {
  let t=performance.now()
  const doc=Ream.parse(readFileSync('test/fixtures/'+file))
  if(doc.sheet) console.log('sheet keys',Object.keys(doc.sheet),Object.keys(doc.sheet.sheets?.[0]||{}),doc.sheet.sheets?.[0]?.pageSetup)
  const x=await doc.convertWithReport('pdf',{fonts})
  const pdf=await PDFDocument.load(x.bytes)
  console.log(file,doc.format,pdf.getPageCount(),x.bytes.length,'ms',Math.ceil(performance.now()-t),x.losses.length,x.losses.slice(0,3))
  writeFileSync('build/probes/'+file+'.pdf',x.bytes)
 } catch(e){ console.log(e.message,e.stack?.slice(0,800)) }
}
