import {PDFArray,PDFDict,PDFDocument,PDFName,PDFNumber,PDFParser,PDFRawStream} from 'pdf-lib'
import {Unzlib,zlibSync} from 'fflate'
import {MB,check,pause} from './core.mjs'
import {ordinaryJPEG,recompress} from './pdf-compress-image.mjs'

const N=PDFName.of
const get=(d,k)=>d.lookup(N(k))
const is=(d,k,v)=>get(d,k)===N(v)
const has=(d,k)=>d.has(N(k))
const num=(d,k)=>get(d,k)?.asNumber?.()
const signed='此 PDF 包含签名或交互表单。请先导出普通 PDF 副本。'
const bad='PDF 数据不完整或已损坏，请检查原文件。'
const tooLarge='PDF 结构过大或过于复杂，请先分成较小的文件。'
const encrypted='此 PDF 已加密，请先使用原应用导出无密码副本。'
function requirePDF(valid,message=bad){if(!valid)throw Error(message)}

function filters(d){
  const f=get(d,'Filter')
  if(f instanceof PDFArray)return f.asArray().map((_,i)=>f.lookup(i)?.decodeText?.()).join(' ')
  return f?.decodeText?.()||''
}

// Never trust an image's claimed dimensions as an allocation guarantee.
// Feed small input slices and stop as soon as the decoded allowance is exceeded.
// The streaming zlib decoder does not itself check the trailing Adler-32.
function inflate(bytes,limit,onChunk){
  requirePDF(bytes.length>=6)
  let count=0,a=1,b=0
  const decoder=new Unzlib(block=>{
    count+=block.length
    requirePDF(count<=limit,tooLarge)
    for(let i=0;i<block.length;){
      const end=Math.min(i+5552,block.length)
      while(i<end){a+=block[i++];b+=a}
      a%=65521;b%=65521
    }
    onChunk?.(block)
  })
  let p=0
  while(p+2048+4<bytes.length){decoder.push(bytes.subarray(p,p+2048));p+=2048}
  decoder.push(bytes.subarray(p),true)
  requirePDF(new DataView(bytes.buffer,bytes.byteOffset).getUint32(bytes.length-4)===((b<<16|a)>>>0))
  return count
}

// pdf-lib expands object and xref streams while parsing. Check their size
// and declared entry counts before handing those streams to the library.
class MobileParser extends PDFParser{
  allowance=24*MB
  objects=0
  constructor(bytes){
    super(bytes,80,true,false)
    // Stream contents are immutable views. Replacements below assign a
    // different Uint8Array, so the parser needn't duplicate the entire file.
    this.bytes.slice=(start,end)=>bytes.subarray(start,end)
  }
  parseDictOrStream(){
    const item=super.parseDictOrStream()
    if(!(item instanceof PDFRawStream))return item
    const d=item.dict,objects=is(d,'Type','ObjStm')
    if(!objects&&!is(d,'Type','XRef'))return item
    if(has(d,'Encrypt'))throw Error(encrypted)
    if(objects){
      const n=num(d,'N')
      requirePDF(Number.isSafeInteger(n)&&n>=0&&n<=50000,tooLarge)
      this.objects+=n
    }else{
      const index=get(d,'Index'),widths=get(d,'W')
      requirePDF(widths instanceof PDFArray&&widths.size()===3)
      for(let i=0;i<3;i++){
        const width=widths.lookup(i,PDFNumber).asNumber()
        requirePDF(Number.isInteger(width)&&width>=0&&width<=8)
      }
      let count=0
      if(index instanceof PDFArray){
        requirePDF(index.size()%2===0)
        for(let i=1;i<index.size();i+=2){
          const n=index.lookup(i,PDFNumber).asNumber()
          requirePDF(Number.isSafeInteger(n)&&n>=0)
          count+=n
        }
      }else count=num(d,'Size')
      requirePDF(Number.isSafeInteger(count)&&count>0&&count<=150000,tooLarge)
    }
    const filter=filters(d)
    requirePDF(!has(d,'Filter')||filter==='FlateDecode','PDF 索引编码不受支持，请先另存普通 PDF。')
    const size=filter?inflate(item.contents,Math.min(8*MB,this.allowance)):item.contents.length
    this.allowance-=size
    requirePDF(this.allowance>=0&&this.objects<=100000,tooLarge)
    return item
  }
  async parseIndirectObject(){
    try{
      requirePDF(++this.objects<=100000,tooLarge)
      return await super.parseIndirectObject()
    }catch(e){this.problem=e;throw e}
  }
}

function validateEnvelope(bytes){
  const decode=part=>new TextDecoder('latin1').decode(part)
  const start=decode(bytes.subarray(0,1024))
  const end=decode(bytes.subarray(Math.max(0,bytes.length-4096)))
  const tail=/startxref\s+(\d+)\s+%%EOF[\s\0]*$/.exec(end)
  requirePDF(/%PDF-\d\.\d/.test(start)&&tail)
  const pos=Number(tail[1])
  requirePDF(pos>0&&pos<bytes.length&&/^(?:xref\b|\d+\s+\d+\s+obj\b)/.test(decode(bytes.subarray(pos,pos+80))))
  if(/\/Encrypt\b/.test(end.slice(end.lastIndexOf('trailer')>=0?end.lastIndexOf('trailer'):Math.max(0,end.length-256))))throw Error(encrypted)
}

function inspect(doc){
  const objects=doc.context.enumerateIndirectObjects()
  const protectedImages=new Set(),images=[],contents=new Set()
  let complexColor=false,visited=0
  function visit(o,depth=0){
    requirePDF(++visited<1000000&&depth<100,tooLarge)
    if(o instanceof PDFArray){for(const child of o.asArray())visit(child,depth+1);return}
    const d=o instanceof PDFRawStream?o.dict:o
    if(!(d instanceof PDFDict))return
    if(is(d,'Type','Sig')||is(d,'Type','DocTimeStamp')||is(d,'FT','Sig')||is(d,'Subtype','Widget')||
       ['ByteRange','Perms','XFA','DocMDP'].some(k=>has(d,k)))throw Error(signed)
    if(has(d,'AcroForm')){
      const form=get(d,'AcroForm'),fields=form instanceof PDFDict&&get(form,'Fields')
      if(!(fields instanceof PDFArray)||fields.size()||has(form,'XFA'))throw Error(signed)
    }
    if(has(d,'DefaultRGB')||has(d,'OutputIntents'))complexColor=true
    for(const k of ['Mask','SMask'])if(has(d,k))protectedImages.add(get(d,k))
    for(const v of d.values())visit(v,depth+1)
  }
  for(const [ref,o] of objects){
    visit(o)
    if(o instanceof PDFRawStream){
      const d=o.dict,size=num(d,'Length')
      requirePDF(Number.isSafeInteger(size)&&size>=0&&size<=o.contents.length)
      if(size!==o.contents.length){
        // Indirect lengths can leave the endstream newline in the parser's slice.
        requirePDF(o.contents.length-size<=2&&o.contents.subarray(size).every(c=>c===10||c===13))
        o.contents=o.contents.subarray(0,size)
      }
      if(is(d,'Subtype','Image'))images.push(o)
    }
  }
  requirePDF(doc.catalog instanceof PDFDict&&is(doc.catalog,'Type','Catalog'))
  const seen=new Set()
  function pages(d,parent,depth=0){
    requirePDF(d instanceof PDFDict&&!seen.has(d)&&depth<100)
    seen.add(d)
    if(parent)requirePDF(get(d,'Parent')===parent)
    if(is(d,'Type','Page')){
      const stream=get(d,'Contents')
      if(stream instanceof PDFArray)for(let i=0;i<stream.size();i++)contents.add(stream.lookup(i,PDFRawStream))
      else if(has(d,'Contents')){requirePDF(stream instanceof PDFRawStream);contents.add(stream)}
      requirePDF(!has(d,'Resources')||get(d,'Resources') instanceof PDFDict)
      return 1
    }
    requirePDF(is(d,'Type','Pages'))
    const kids=get(d,'Kids')
    requirePDF(kids instanceof PDFArray)
    let n=0
    for(let i=0;i<kids.size();i++)n+=pages(kids.lookup(i),d,depth+1)
    requirePDF(n===num(d,'Count'))
    return n
  }
  const count=pages(get(doc.catalog,'Pages'))
  requirePDF(count>0&&count<=3000,tooLarge)
  requirePDF(doc.getPages().length===count)
  for(const p of doc.getPages()){
    const {width,height}=p.getSize()
    requirePDF(width>0&&height>0&&Number.isFinite(width*height))
  }
  return {pages:count,images,contents,protectedImages,complexColor}
}

// Adobe ASCII85. The optional leading delimiter is sometimes present in
// exported scans. Only accept a complete, bounded stream with a valid tail.
function ascii85(input,max){
  const out=new Uint8Array(Math.min(input.length,max))
  let i=input[0]===60&&input[1]===126?2:0,at=0,n=0,value=0
  function emit(len){
    requirePDF(value<=0xffffffff&&at+len<=out.length)
    for(let j=0;j<len;j++)out[at++]=value>>>(24-j*8)
    n=0;value=0
  }
  for(;i<input.length;i++){
    const b=input[i]
    if([0,9,10,12,13,32].includes(b))continue
    if(b===126){
      requirePDF(input[i+1]===62&&n!==1&&input.subarray(i+2).every(b=>[0,9,10,12,13,32].includes(b)))
      if(n){const len=n-1;while(n++<5)value=value*85+84;emit(len)}
      return out.subarray(0,at)
    }
    if(b===122){requirePDF(!n);emit(4);continue}
    requirePDF(b>=33&&b<=117)
    value=value*85+b-33
    if(++n===5)emit(4)
  }
  throw Error(bad)
}

// Page editing and compression both require an intact, unsigned document.
export async function openCheckedPDF(bytes,signal,progress){
  validateEnvelope(bytes)
  progress('读取 PDF 结构',.08)
  const parser=new MobileParser(bytes)
  let context
  try{context=await parser.parseDocument()}catch(e){throw parser.problem||e}
  check(signal)
  requirePDF(!context.trailerInfo.Encrypt,encrypted)
  const doc=new PDFDocument(context,false,false)
  return {doc,...inspect(doc)}
}

async function compress(bytes,mode,pixelLimit,signal,progress){
  const {doc,pages,images,contents,protectedImages,complexColor}=await openCheckedPDF(bytes,signal,progress)
  progress('检查页面和图片',.20)
  check(signal)
  let changed=0,unwrapped=0,limited=0,remaining=192*MB,contentBudget=48*MB
  // Existing compressed content streams are kept byte-for-byte. Check the
  // common Flate format before exporting, and only deflate raw page commands.
  let streams=0
  for(const s of contents){
    if(++streams%16===0)await pause(0)
    const encoding=filters(s.dict)
    if(encoding==='FlateDecode')contentBudget-=inflate(s.contents,contentBudget)
    else if(encoding==='ASCII85Decode FlateDecode'){
      requirePDF(s.contents.length<=8*MB,tooLarge)
      contentBudget-=inflate(ascii85(s.contents,8*MB),contentBudget)
    }
    else if(!has(s.dict,'Filter')&&s.contents.length>128&&s.contents.length<4*MB){
      const stream=zlibSync(s.contents,{level:6})
      if(stream.length+24<s.contents.length){s.contents=stream;s.dict.set(N('Filter'),N('FlateDecode'))}
    }
    check(signal)
  }
  const maxStream=Math.min(20*MB,Math.max(4*MB,pixelLimit*2))
  for(const [i,o] of images.entries()){
    progress('处理第 '+(i+1)+' / '+images.length+' 张图片',.22+.62*i/images.length)
    if(i%8===0)await pause(0)
    check(signal)
    const d=o.dict,w=num(d,'Width'),h=num(d,'Height')
    requirePDF(Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>0&&h>0)
    if(['DecodeParms','F','FFilter','FDecodeParms'].some(k=>has(d,k)))continue
    let format=filters(d)
    if(!['DCTDecode','FlateDecode','ASCII85Decode DCTDecode','ASCII85Decode FlateDecode'].includes(format))continue
    if(o.contents.length>maxStream){limited++;continue}
    if(format.startsWith('ASCII85Decode ')){
      format=format.slice(14)
      const binary=ascii85(o.contents,maxStream)
      if(format==='DCTDecode')requirePDF(binary[0]===255&&binary[1]===216)
      o.contents=binary
      d.set(N('Filter'),N(format))
      unwrapped++
    }
    if(complexColor||protectedImages.has(o)||
       !is(d,'ColorSpace','DeviceRGB')||num(d,'BitsPerComponent')!==8||
       ['Mask','SMask','ImageMask','SMaskInData','Decode','Alternates','Matte','Intent','OPI'].some(k=>has(d,k)))continue
    if(format==='DCTDecode'&&!ordinaryJPEG(o.contents,w,h))continue
    // Limit cumulative expansion of deflate streams separately. Native JPEG
    // decodes are sequential and their bitmaps are closed after each image.
    if(w*h>pixelLimit||(format==='FlateDecode'&&w*h*3>remaining)||w>16384||h>16384){limited++;continue}
    if(mode==='lossless'||w*h<160000||Math.min(w,h)<100||o.contents.length<16384){
      if(format==='FlateDecode'){
        remaining-=w*h*3
        requirePDF(inflate(o.contents,w*h*3)===w*h*3)
      }
      continue
    }
    if(format==='FlateDecode')remaining-=w*h*3
    const result=await recompress(o.contents,format,w,h,mode,signal,inflate)
    check(signal)
    if(result?.unavailable){limited++;continue}
    if(!result||result.bytes.length>=o.contents.length*.98)continue
    o.contents=result.bytes
    d.set(N('Width'),PDFNumber.of(result.w))
    d.set(N('Height'),PDFNumber.of(result.h))
    d.set(N('Filter'),N('DCTDecode'))
    changed++
  }
  progress('整理并保存 PDF',.88)
  await pause(0);check(signal)
  const output=await doc.save({updateFieldAppearances:false,useObjectStreams:true,objectsPerTick:80})
  check(signal)
  validateEnvelope(output)
  return {pages,changed,unwrapped,limited,bytes:output.length<bytes.length?output:null}
}

export async function repack(bytes,mode,pixelLimit,signal,progress){
  try{return await compress(bytes,mode,pixelLimit,signal,progress)}
  catch(e){
    check(signal)
    if(/encrypted|password/i.test(e.message))throw Error(encrypted)
    if(/[\u3400-\u9fff]/.test(e.message))throw e
    if(/allocation|out of memory/i.test(e.message))throw Error(tooLarge)
    throw Error(bad)
  }
}
