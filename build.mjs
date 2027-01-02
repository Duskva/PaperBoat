import {build} from 'esbuild'
import { readFileSync as read, writeFileSync as write, mkdirSync, existsSync as has, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { zipSync } from 'fflate'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
const fast=process.argv.includes('--quick')
const pkg='build/assets/pkg'
for(const dir of [pkg,'build/web','build/reports','build/browser'])mkdirSync(dir,{recursive:true})
const nm=f=>'node_modules/'+f
const text=f=>read(f,'utf8')
const esm=async (entry,flags={})=>{
  const bundler=await build({
    entryPoints:[entry],bundle:true,minify:true,format:'iife',platform:'browser',target:['chrome102','safari16.4'],
    write:false, metafile:true, legalComments:'inline',charset:'utf8',
    logOverride:{'empty-import-meta':'silent'}, ...flags
  })
  return bundler.outputFiles[0].contents
}
const assets=[]
function pack(k,gen){
  assets.push(k)
  const f=join(pkg,k+'.bin')
  if(!gen) return
  if(!fast||!has(f)||k==='heif'||k==='notices') write(f,gen())
}
function licenses() {
  const out=['纸舟 PaperBoat', text('LICENSE'), text('NOTICES.txt'), text('vendor/bundled-licenses.txt'),
    '\nNoto Sans SC · 400 / 700 静态子集，加入不可见字符的空白字形\n',text('vendor/NotoSansSC-OFL.txt')]
  // Include scoped and nested dependencies, without collecting unrelated local packages.
  const locked=JSON.parse(text('package-lock.json')).packages
  for (const dir of Object.keys(locked).sort()){
    if(!dir || locked[dir].dev || locked[dir].optional) continue
    const p=JSON.parse(text(join(dir,'package.json')))
    if(p.version!==locked[dir].version)throw Error('依赖版本不匹配，请运行 npm ci：'+dir)
    const list=readdirSync(dir,{withFileTypes:true})
      .filter(f=>f.isFile()&&/^(license|licence|copying|notice)([._-]|$)/i.test(f.name))
      .map(f=>f.name).sort()
    out.push('\n-------------------------------\n'+p.name+' '+p.version+' · '+p.license+'\nhttps://www.npmjs.com/package/'+p.name+'/v/'+p.version)
    for(const name of list)out.push(text(join(dir,name)))
  }
  for(const kind of ['standard_fonts','wasm','cmaps']){
    const dir=nm('pdfjs-dist/'+kind)
    for(const f of readdirSync(dir).filter(s=>s.startsWith('LICENSE')).sort())out.push(f+'\n'+text(join(dir,f)))
  }
  for(const lic of ['GPL-3.0.txt','libheif-LGPL.txt','libwebp-COPYING.txt'])out.push(text('vendor/'+lic))
  return out.join('\n').replace(/\r\n/g,'\n')
}
const notice=licenses()
write('build/开源许可.txt',notice)
pack('notices',()=>gzipSync(notice))
pack('fonts',()=>read('vendor/paper-fonts.zip'))
pack('pdfaux',()=>{
  const files={}
  for(const kind of ['cmaps','standard_fonts','wasm']){
    const dir=nm('pdfjs-dist/'+kind)
    for(const name of readdirSync(dir).sort()) if(/\.(?:bcmap|ttf|pfb|wasm)$/.test(name)&&!name.includes('quickjs'))files[name]=read(join(dir,name))
  }
  // ZIP writes local calendar fields. Avoid embedding the build time in every entry.
  return zipSync(files,{mtime:new Date(2000,0,1)})
})
pack('eng',()=>read(nm('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')))
pack('chi',()=>read(nm('@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz')))
pack('recognizer',()=>gzipSync(text(nm('tesseract.js-core/tesseract-core-lstm.wasm.js'))+'\n;self.TesseractCore=TesseractCore;\n'+text(nm('tesseract.js/dist/worker.min.js'))))
pack('heif',()=>gzipSync(text(nm('libheif-js/libheif-wasm/libheif-bundle.js'))+'\n;\n'+text('src/photo.worker.mjs')))
pack('webpwasm',()=>read(nm('@jsquash/webp/codec/enc/webp_enc.wasm')))
for(const [key,entry] of [['office','src/office.worker.mjs'],['pdfcompress','src/pdf-compress.worker.mjs'],['workbook','src/workbook.worker.mjs'],['webp','src/webp.worker.mjs'],['pdfworker',nm('pdfjs-dist/legacy/build/pdf.worker.mjs')]]) {
  if(!fast||!has(join(pkg,key+'.bin'))||key==='office'||key==='pdfcompress'||key==='workbook'){
    const body=await esm(entry)
    write(join(pkg,key+'.bin'),gzipSync(body))
  }
  pack(key)
}
const probe=process.argv.includes('--probe')
const entry=probe?'test/engine-entry.mjs':'src/app.mjs'
const front=await esm(entry)
const js=Buffer.from(front).toString('utf8').replace(/<\/script/gi,'<\\/script')
const template=has('src/index.html')?text('src/index.html'):'<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="__POLICY__"><body><main id="app"></main>__RESOURCES__<script>__SCRIPT__</script></body></html>'
const css=has('src/styles.css')?text('src/styles.css'):''
function compile(inline){
  const policy = "default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; child-src blob:; font-src blob: data:; connect-src blob: data:"+(inline?'':" https://appassets.androidplatform.net/pkg/")+";"
  return template.replace('__POLICY__',policy+(inline?'':' frame-src https://appassets.androidplatform.net/engine/engine.html;')).replace('__STYLE__',()=>css).replace('__SCRIPT__',()=>js)
    .replace('__RESOURCES__',()=>inline?assets.map(k=>'<script type="application/octet-stream" id="data-'+k+'">'+read(join(pkg,k+'.bin')).toString('base64')+'</script>').join('\n'):'')
}
const full=compile(true)
if(probe)write('build/browser/tests.html',full)
else {
  write('build/assets/index.html',compile(false))
  write('build/web/PaperBoat.html',full)
}
console.log('HTML:',(Buffer.byteLength(full)/1048576).toFixed(1),'MiB · SHA-256',createHash('sha256').update(full).digest('hex'))
