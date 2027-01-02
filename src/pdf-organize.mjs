import {PDFArray,PDFDict,PDFDocument,PDFName,PDFNull,PDFNumber,degrees} from 'pdf-lib'
import {check,pageList,pause} from './core.mjs'
import {openCheckedPDF} from './pdf-compress-core.mjs'

const N=PDFName.of
const get=(obj,key)=>obj.lookup(N(key))
const drawingKeys=new Set(['Type','Parent','Resources','Contents','Rotate','Group','UserUnit',
  'MediaBox','CropBox','BleedBox','TrimBox','ArtBox'].map(N))
const destinations=new Map([['Fit',2],['FitB',2],['FitH',3],['FitV',3],['FitBH',3],
  ['FitBV',3],['XYZ',5],['FitR',6]].map(([name,size])=>[N(name),size]))
const numeric=value=>value instanceof PDFNumber&&Number.isFinite(value.asNumber())

// Only explicit local jumps can be mapped without bringing the source page
// tree, action chains or attachments along. Rebuild them from scalar values.
function localLink(item,targets){
  if(!(item instanceof PDFDict))return
  const type=get(item,'Subtype')
  if(type===N('Redact'))throw Error('保留的页面含未应用的密文标记。请在原应用中永久移除被遮盖的内容后再整理。')
  if(type!==N('Link'))return
  const rect=get(item,'Rect'),action=get(item,'A')
  if(!(rect instanceof PDFArray)||rect.size()!==4)return
  const area=[0,1,2,3].map(i=>rect.lookup(i))
  if(!area.every(numeric))return
  const dest=action instanceof PDFDict&&get(action,'S')===N('GoTo')?get(action,'D'):get(item,'Dest')
  if(!(dest instanceof PDFArray))return
  const target=targets.get(dest.get(0)),mode=dest.lookup(1)
  if(!target||destinations.get(mode)!==dest.size())return
  const jump=[target,mode]
  for(let i=2;i<dest.size();i++){
    const arg=dest.lookup(i)
    if(!numeric(arg)&&arg!==PDFNull)return
    jump.push(arg)
  }
  return {Type:'Annot',Subtype:'Link',Rect:area,Border:[0,0,0],Dest:jump}
}

function restoreLinks(doc,plan,copies,originals,annotations){
  const targets=new Map()
  // A destination that now has multiple copies goes to its first occurrence.
  for(const [i,{page}] of plan.entries()){
    const ref=originals[page-1].ref
    if(!targets.has(ref))targets.set(ref,copies[i].ref)
  }
  let skipped=0,total=0
  for(const [i,{page}] of plan.entries()){
    const items=annotations[page-1]
    if(!items)continue
    total+=items.size()
    if(total>20000)throw Error('批注或链接过多，请先分成较小的 PDF。')
    const refs=[]
    for(let j=0;j<items.size();j++){
      const link=localLink(items.lookup(j),targets)
      if(link)refs.push(doc.context.register(doc.context.obj({...link,P:copies[i].ref})))
      else skipped++
    }
    if(refs.length)copies[i].node.set(N('Annots'),doc.context.obj(refs))
  }
  return skipped
}

export async function organizePages(bytes,plan,signal,progress){
  check(signal)
  if(!Array.isArray(plan)||!plan.length)throw Error('请至少保留一页。')
  const limit='原稿与整理结果均不能超过 500 页，请先分批提取。'
  if(plan.length>500)throw Error(limit)
  const {doc:src,pages}=await openCheckedPDF(bytes,signal,progress)
  if(pages>500)throw Error(limit)
  for(const item of plan){
    if(!Number.isInteger(item?.page)||item.page<1||item.page>pages||![0,90,180,270].includes(item.turn))
      throw Error('页码或旋转角度无效，请重新选择页面。')
  }
  progress('整理页面和原有资源',.28)
  check(signal)
  const {bytes:output,pages:count,skipped}=await writeSelection(prepareSource(src),plan,signal,progress)
  const notice=(skipped?'有 '+skipped+' 项批注或链接未保留。':'')+
    '新文件不保留书签、附件和外部链接，请核对后保存。'
  return {bytes:output,pages:count,notice}
}

// Prepare the source once per job. Retain annotations separately so a
// reference to a page outside the selection cannot copy that page into output.
function prepareSource(src){
  const originals=src.getPages()
  const annotations=originals.map(({node})=>{
    const items=node.Annots()
    for(const key of node.keys())if(!drawingKeys.has(key))node.delete(key)
    return items
  })
  return {src,originals,annotations}
}

async function writeSelection({src,originals,annotations},plan,signal,progress=()=>{}){
  check(signal)
  const doc=await PDFDocument.create()
  doc.setCreator('纸舟')
  // A single copier shares content streams, images and fonts across copies.
  const copies=await doc.copyPages(src,plan.map(({page})=>page-1))
  check(signal)
  for(const [i,page] of copies.entries()){
    const angle=page.getRotation().angle
    if(!Number.isSafeInteger(angle)||angle%90!==0)throw Error('原稿含无效的页面旋转角度。')
    page.setRotation(degrees(((angle%360)+plan[i].turn+360)%360))
    doc.addPage(page)
  }
  // Unusual cross-page references inside resources must not silently add
  // invisible pages, even when they are outside the ordinary annotation tree.
  const kept=new Set(copies.map(p=>p.node))
  for(const [,obj] of doc.context.enumerateIndirectObjects()){
    if(obj instanceof PDFDict&&get(obj,'Type')===N('Page')&&!kept.has(obj))
      throw Error('页面间存在特殊引用，请先用原应用另存普通 PDF。')
  }
  progress('更新内部链接',.72)
  const skipped=restoreLinks(doc,plan,copies,originals,annotations)
  progress('保存整理后的 PDF',.87)
  await pause(0)
  check(signal)
  const output=await doc.save({updateFieldAppearances:false,objectsPerTick:80})
  check(signal)
  return {bytes:output,pages:copies.length,skipped}
}

// The caller owns the input document. Strip non-drawing fields once and keep
// the annotations aside, even when writing many separate one-page files.
export function pageWriter(src,signal){
  const source=prepareSource(src)
  return pages=>writeSelection(source,pages.map(page=>({page,turn:0})),signal)
}

// Both Office engines return a PDF. Keep their original bytes on full export.
export async function selectRenderedPages(bytes,range,signal){
  check(signal)
  const src=await PDFDocument.load(bytes,{updateMetadata:false})
  check(signal)
  const count=src.getPageCount()
  if(!count)throw Error('没有可导出的页面，请检查原文件。')
  const pages=pageList(range,count)
  if(pages.length===count&&pages.every((page,i)=>page===i+1))return {bytes,pages}
  const write=pageWriter(src,signal)
  const result=await write(pages)
  return {bytes:result.bytes,pages}
}

// One writer per dedicated worker, one destination at a time. Demand
// comes from the consumer after the preceding chapter has been saved.
export async function chapterWriter(bytes,expectedPages,signal){
  check(signal)
  const silent=()=>{}
  const {doc,pages}=await openCheckedPDF(bytes,signal,silent)
  if(pages!==expectedPages)throw Error('PDF 页数与书签索引不一致，请用原应用重新保存后再试。')
  const write=pageWriter(doc,signal)
  let next=1
  return async(start,end)=>{
    check(signal)
    if(start!==next||!Number.isInteger(end)||end<start||end>pages)throw Error('章节页码无效，请重新读取书签。')
    const output=await write(Array.from({length:end-start+1},(_,i)=>start+i))
    next=end+1
    return output
  }
}
