/**
 * Generate shareable regression fixtures with --fixtures. The full run
 * compares the actual Office worker with unadjusted ReamKit, reading every
 * result back as a PDF to check numbers, text positions, dates and pages.
 */
import assert from 'node:assert/strict'
import {readFileSync as read,writeFileSync as write,mkdirSync} from 'node:fs'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import PptxGenJS from 'pptxgenjs'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {Ream} from 'reamkit'
import {wordIndents,slideNumbering,localizedDates} from '../src/office-layout.mjs'

const dir='build/office-qa/layout/'
mkdirSync(dir,{recursive:true})
const files=['自动编号.pptx','字符缩进.docx','日期时间.xlsx']
const inFile=i=>dir+files[i]
const font='Noto Sans SC'
const dark='183656',green='096F61',grey='415870'
async function slides(){
  const deck=new PptxGenJS()
  deck.layout='LAYOUT_WIDE'
  deck.author='纸舟'
  deck.title='工作坊议程'
  const slide=deck.addSlide()
  slide.background={color:'FAFCFC'}
  const text=(s,x,y,w,size,color=dark,bold=false)=>slide.addText(s,{x,y,w,h:0.62,fontSize:size,fontFace:font,bold,color,margin:0,align:'left'})
  text('工作坊议程',0.84,0.66,10,32,dark,true)
  text('周六   /   创作教室',0.86,1.46,10,16,grey)
  const lists=[
    ['ea1ChsPeriod','上午',['主题介绍','小组讨论','交换想法']],
    ['alphaUcPeriod','下午',['观察记录','手工制作','调整细节']],
    ['romanUcPeriod','傍晚',['小组分享','现场提问','合影留念']]
  ]
  for(const [i,[type,title,rows]] of lists.entries()){
    const x=.86+i*4.02
    slide.addShape(deck.ShapeType.rect,{x,y:2.47,w:3.52,h:0.05,fill:{color:green},line:{transparency:100}})
    text(title,x,2.73,3.5,18,green,true)
    slide.addText(rows.join('\n'),{x,y:3.55,w:3.78,h:2.85,margin:0,fontSize:19,color:dark,fontFace:font,paraSpaceAfter:16,align:'left',valign:'top',objectName:type})
  }
  const zip=unzipSync(new Uint8Array(await deck.write({outputType:'nodebuffer'})))
  const key='ppt/slides/slide1.xml'
  const xml=strFromU8(zip[key]).replace(/<p:sp>[\s\S]*?<\/p:sp>/g,shape=>{
    const type=lists.find(([name])=>shape.includes('name="'+name+'"'))?.[0]
    if(!type)return shape
    return shape.replace(/<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/g,
      '<a:pPr marL="462000" indent="-462000"><a:spcAft><a:spcPts val="1800"/></a:spcAft><a:buAutoNum type="'+type+'"/></a:pPr>')
  })
  assert.equal(xml.match(/<a:buAutoNum\b/g)?.length,9)
  zip[key]=strToU8(xml)
  return zipSync(zip)
}
const rel='http://schemas.openxmlformats.org/package/2006/relationships'
const officeRel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
function ooxml(root,main,parts,relationships={}){
  const relationshipsXml=records=>'<Relationships xmlns="'+rel+'">'+Object.entries(records).map(([type,path],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+officeRel+'/'+type+'" Target="'+path+'"/>').join('')+'</Relationships>'
  const manifest='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
    Object.entries(parts).map(([name,[type]])=>'<Override PartName="/'+root+'/'+name+'" ContentType="application/vnd.openxmlformats-officedocument.'+type+'+xml"/>').join('')+'</Types>'
  const obj={'[Content_Types].xml':manifest,'_rels/.rels':relationshipsXml({officeDocument:root+'/'+main})}
  for(const [name,[,text]] of Object.entries(parts))obj[root+'/'+name]=text
  if(Object.keys(relationships).length)obj[root+'/_rels/'+main+'.rels']=relationshipsXml(relationships)
  return zipSync(Object.fromEntries(Object.entries(obj).map(([name,text])=>[name,strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+text)])))
}

function document(){
  const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  function paragraph(text,indent='',size=24,color=dark,bold=false){
    return '<w:p><w:pPr>'+(indent?'<w:ind '+indent+'/>':'')+'<w:spacing w:after="240" w:line="400" w:lineRule="auto"/></w:pPr>'+
      '<w:r><w:rPr><w:rFonts w:ascii="'+font+'" w:eastAsia="'+font+'"/>'+(bold?'<w:b/>':'')+'<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/></w:rPr><w:t>'+text+'</w:t></w:r></w:p>'
  }
  const body=[
    paragraph('工作坊来信','',40,dark,true),
    paragraph('致本周参加活动的朋友','',26,green,true),
    paragraph('欢迎来到创作教室。','',24),
    paragraph('春天的周末，我们将一起观察街角的植物，记录树叶的形状与纹理。请带上铅笔和笔记本，教室里备有纸张、画板和彩色笔。','w:firstLineChars="200"'),
    paragraph('请提前十分钟到场，按报名时选择的小组就座。交流结束后，每组可以选出一份作品带到展示区，与其他朋友分享创作过程。','w:firstLineChars="200"'),
    paragraph('温馨提示','',26,green,true),
    paragraph('一、如遇下雨，户外观察环节将改在教室进行。大家可在入场时领取一份植物标本图册，原有的分组和展示时间保持不变。','w:leftChars="200" w:hangingChars="200"'),
    paragraph('二、活动结束后，请将画板放回原处，并随身带好自己的作品。','w:leftChars="200" w:hangingChars="200"'),
    paragraph('创作教室','',22,grey)
  ].join('')
  return ooxml('word','document.xml',{'document.xml':['wordprocessingml.document.main',
    '<w:document xmlns:w="'+ns+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1450" w:right="1440" w:bottom="1450" w:left="1440"/></w:sectPr></w:body></w:document>']})
}

function workbook(){
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const grid=[
    ['活动安排','日期','开始时间','结束时间'],
    ['植物观察',46099,.375,.4375],
    ['作品制作',46100,.5,.625],
    ['交流展示',46101,.625,.75]
  ]
  const rows=grid.map((cells,r)=>'<row r="'+(r+1)+'" ht="32" customHeight="1">'+cells.map((v,c)=>{
    const key=String.fromCharCode(65+c)+(r+1)
    return typeof v==='string'?'<c r="'+key+'" s="'+(r?0:1)+'" t="inlineStr"><is><t>'+v+'</t></is></c>':
      '<c r="'+key+'" s="'+(c+1)+'"><v>'+v+'</v></c>'
  }).join('')+'</row>').join('')
  const xf=[0,0,31,32,33].map((id,i)=>'<xf numFmtId="'+id+'" fontId="'+(i===1?1:0)+'" fillId="'+(i===1?2:0)+'" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>').join('')
  const fonts=[0,1].map(i=>'<font><name val="'+font+'"/><sz val="11"/><color rgb="FF'+(i?'FFFFFF':dark)+'"/>'+(i?'<b/>':'')+'</font>').join('')
  const styles='<styleSheet xmlns="'+ns+'"><fonts count="2">'+fonts+'</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF'+green+'"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">'+xf+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  const sheet='<worksheet xmlns="'+ns+'"><dimension ref="A1:D4"/><cols><col min="1" max="1" width="15" customWidth="1"/><col min="2" max="2" width="25" customWidth="1"/><col min="3" max="4" width="18" customWidth="1"/></cols><sheetData>'+rows+'</sheetData></worksheet>'
  return ooxml('xl','workbook.xml',{
    'workbook.xml':['spreadsheetml.sheet.main','<workbook xmlns="'+ns+'" xmlns:r="'+officeRel+'"><sheets><sheet name="活动安排" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    'worksheets/sheet1.xml':['spreadsheetml.worksheet',sheet],
    'styles.xml':['spreadsheetml.styles',styles]
  },{worksheet:'worksheets/sheet1.xml',styles:'styles.xml'})
}
const samples=[await slides(),document(),workbook()]
samples.forEach((bytes,i)=>write(inFile(i),bytes))
console.log('Wrote',files.map((name,i)=>inFile(i)))
if(process.argv.includes('--fixtures'))process.exit(0)

const fontPack=new Uint8Array(read('vendor/paper-fonts.zip'))
const cache=unzipSync(fontPack)
const fonts={regular:cache['400.ttf'],bold:cache['700.ttf']}
const opts={fit:true,aspect:'auto',includeHidden:false,range:''}
async function baseline(data,name){
  const doc=Ream.parse(data)
  if(doc.sheet)for(const sheet of doc.sheet.sheets){
    sheet.grid.fitToPage=true
    sheet.grid.pageSetup={...sheet.grid.pageSetup,fitToWidth:1,fitToHeight:0}
  }
  return (await doc.convertWithReport('pdf',{fonts,fileName:name,fontFetch:()=>{throw Error('network disabled')}})).bytes
}
globalThis.self={}
await import('../src/office.worker.mjs')
const endpoint=self.onmessage
async function convert(data,name){
  globalThis.self={postMessage(value){if(value.error)throw Error(value.error);if(value.out)self.result=value.out}}
  await endpoint({data:{action:'office',bytes:data,name,opt:opts,fontsZip:fontPack}})
  assert.ok(self.result?.bytes)
  return self.result.bytes
}
async function extract(bytes,file){
  write(file,bytes)
  const doc=await getDocument({data:bytes.slice(),isEvalSupported:false}).promise
  assert.equal(doc.numPages,1)
  const page=await doc.getPage(1)
  const items=(await page.getTextContent()).items.filter(t=>t.str.trim()).map(t=>({s:t.str,x:+t.transform[4].toFixed(2),y:+t.transform[5].toFixed(2)}))
  await doc.loadingTask.destroy()
  return {items,text:items.map(t=>t.s).join('').replace(/\s+/g,'')}
}
const results=[]
for(const [i,data] of samples.entries()){
  const bytes=await baseline(data,files[i])
  const after=await convert(data,files[i])
  const name=files[i].split('.')[0]
  const beforePDF=await extract(bytes,dir+name+'-before.pdf')
  const afterPDF=await extract(after,dir+name+'-after.pdf')
  results.push([beforePDF,afterPDF])
  console.log(name,[beforePDF,afterPDF].map(x=>i===1?x.items.map(t=>[t.s.slice(0,6),t.x]):x.text))
}
write(dir+'layout.json',JSON.stringify(results,null,2))

const [[oldSlides,newSlides],[oldWord,newWord],[oldSheet,newSheet]]=results
for(const s of ['1.主题介绍','1.观察记录','1.小组分享'])assert.ok(oldSlides.text.includes(s))
for(const s of ['一.主题介绍二.小组讨论三.交换想法','A.观察记录B.手工制作C.调整细节','I.小组分享II.现场提问III.合影留念'])assert.ok(newSlides.text.includes(s))
assert.equal(oldWord.text,newWord.text)
const lines=(doc,starts)=>doc.items.slice(doc.items.findIndex(line=>line.s.startsWith(starts))).map(line=>line.x)
for(const s of ['春天','请提前']){
  assert.deepEqual(lines(oldWord,s).slice(0,2),[72,72])
  assert.deepEqual(lines(newWord,s).slice(0,2),[96,72])
}
assert.deepEqual(lines(oldWord,'一、').slice(0,2),[72,72])
assert.deepEqual(lines(newWord,'一、').slice(0,2),[72,96])
assert.ok(oldSheet.text.includes('植物观察460990.3750.4375'))
for(const s of ['2026年3月18日9时00分10时30分00秒','2026年3月19日12时00分15时00分00秒','2026年3月20日15时00分18时00分00秒'])assert.ok(newSheet.text.includes(s))

// Character metadata supplements missing values only. Do not overwrite
// explicit twip measurements or a workbook's own date format.
const explicit='<w:p><w:pPr><w:ind w:firstLineChars="200" w:firstLine="360"/></w:pPr></w:p>'
assert.equal(wordIndents(explicit),explicit)
const derived='<w:p>\r\n<w:pPr><w:ind w:firstLineChars="150"/></w:pPr><w:r><w:t>例 &amp; 文</w:t></w:r></w:p>'
assert.equal(wordIndents(derived,()=>28),derived.replace('<w:ind ','<w:ind w:firstLine="420" '))
const custom={styles:{numFmts:new Map([[31,'YYYY/MM/DD']]),cellXfs:[{numFmtId:31},{numFmtId:14}]}}
localizedDates(custom)
assert.deepEqual([...custom.styles.numFmts],[[31,'YYYY/MM/DD']])
const paragraph=(lvl,type,at='')=>'<a:p><a:pPr lvl="'+lvl+'"><a:buAutoNum type="'+type+'"'+at+'/></a:pPr><a:r><a:t>例</a:t></a:r></a:p>'
const body='<p:txBody>'+paragraph(0,'ea1ChsPeriod',' startAt="10"')+paragraph(1,'alphaLcParenBoth')+paragraph(0,'ea1ChsPeriod')+paragraph(1,'alphaLcParenBoth')+'</p:txBody>'
assert.deepEqual([...slideNumbering(body).matchAll(/<a:buChar char="(.*?)"/g)].map(m=>m[1]),['十.','(a)','十一.','(a)'])
const standard='<p:txBody>'+paragraph(0,'arabicPeriod')+'</p:txBody>'
assert.equal(slideNumbering(standard),standard)
console.log('Office layout regression tests passed')
