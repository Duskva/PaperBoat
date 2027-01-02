import { XMLParser } from 'fast-xml-parser'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

// Target only the specific metadata missing from the lightweight reader.
// Preserve the original XML outside the edited tags (including whitespace,
// extensions and character entities). No rendering or writes to disk here.
const meta=XMLParser.getMetaDataSymbol()
const parse=text=>new XMLParser({
  preserveOrder:true,ignoreAttributes:false,attributeNamePrefix:'',
  processEntities:false,parseTagValue:false,captureMetaData:true
}).parse(text)
const child=(nodes,name)=>nodes?.find(n=>n[name])
const attr=(node,name)=>node?.[':@']?.[name]
function* elements(nodes,tag){
  const pending=[nodes]
  while(pending.length){
    for(const n of pending.pop()){
      const k=Object.keys(n)[0]
      if(k===tag)yield n
      else if(Array.isArray(n[k])&&n[k].length)pending.push(n[k])
    }
  }
}
function apply(text,edits){
  if(!edits.length)return text
  let start=0
  const parts=[]
  for(const {startIndex,endIndex,value} of edits.sort((a,b)=>a.startIndex-b.startIndex)){
    if(startIndex<start||text[startIndex]!=='<'||text[endIndex-1]!=='>')return text
    parts.push(text.slice(start,startIndex),value)
    start=endIndex
  }
  return parts.join('')+text.slice(start)
}

function chineseNumber(value){
  if(value>9999)return
  let s='',zero=false
  for(let place=3;place>=0;place--){
    const digit=Math.floor(value/10**place)%10
    if(!digit){zero=!!s;continue}
    if(zero)s+='零'
    if(!(place===1&&digit===1&&!s))s+='零一二三四五六七八九'[digit]
    s+=' 十百千'[place].trim()
    zero=false
  }
  return s
}
function roman(n){
  if(n>3999)return
  let s=''
  for(const [v,label] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]){
    while(n>=v){s+=label;n-=v}
  }
  return s
}
function marker(type,n){
  const suffix=type.endsWith('Period')?'.':type.endsWith('ParenR')?')':''
  let label
  if(/^ea1Ch[st](Period|Plain)$/.test(type))label=chineseNumber(n)
  else if(type==='circleNumDbPlain'&&n<=20)label=String.fromCodePoint(0x245f+n)
  else if(type==='arabicParenBoth')label=String(n)
  else if(/^roman[UL]c/.test(type))label=roman(n)
  else if(/^alpha[UL]c/.test(type)&&n<=26)label=String.fromCharCode(64+n)
  if(!label)return
  if(type.includes('Lc'))label=label.toLowerCase()
  return type.endsWith('ParenBoth')?'('+label+')':label+suffix
}

// PowerPoint numbering is scoped to a text body and list level. The reader
// otherwise flattens both "一. 二." and "A. B." to "1. 2.".
export function slideNumbering(xml){
  if(!xml.includes('<a:buAutoNum'))return xml
  const tree=parse(xml),edits=[]
  for(const tag of ['p:txBody','a:txBody'])for(const box of elements(tree,tag)){
    const levels=[]
    for(const p of box[tag]){
      if(!p['a:p'])continue
      const prop=child(p['a:p'],'a:pPr')
      const level=Number(attr(prop,'lvl')??0)
      if(!Number.isInteger(level)||level<0||level>8)continue
      const bullet=child(prop?.['a:pPr'],'a:buAutoNum')
      if(!bullet){levels.length=level;continue}
      const type=attr(bullet,'type')||''
      const start=Number(attr(bullet,'startAt')??1)
      if(!Number.isInteger(start)||start<1||start>32767)continue
      const prev=levels[level]
      const n=prev?.type===type&&(start===prev.start||attr(bullet,'startAt')==null)?prev.n+1:start
      levels[level]={type,start,n}
      levels.length=level+1
      const value=marker(type,n)
      if(value)edits.push({...bullet[meta],value:'<a:buChar char="'+value+'"/>'})
    }
  }
  return apply(xml,edits)
}

const sizeOf=props=>Number(attr(child(props,'w:sz'),'w:val'))
function wordStyles(text){
  const styles=child(parse(text),'w:styles')?.['w:styles']||[]
  const base=child(styles,'w:docDefaults')?.['w:docDefaults']
  const size=sizeOf(child(base,'w:rPrDefault')?.['w:rPrDefault']?.[0]?.['w:rPr'])
  const definitions=new Map()
  let normal
  for(const s of styles){
    const id=attr(s,'w:styleId')
    if(!id||attr(s,'w:type')!=='paragraph')continue
    if(/^(1|true|on)$/.test(attr(s,'w:default')))normal=id
    const body=s['w:style']
    definitions.set(id,{
      size:sizeOf(child(body,'w:rPr')?.['w:rPr']),
      parent:attr(child(body,'w:basedOn'),'w:val')
    })
  }
  return id=>{
    let current=id||normal
    for(let i=0;i<32&&definitions.has(current);i++){
      const def=definitions.get(current)
      if(def.size)return def.size
      current=def.parent
    }
    return size
  }
}

const charIndent=/\bw:(?:firstLine|hanging|left|right)Chars\s*=/
// w:*Chars is in hundredths of a character. A full-width ideograph spans
// one em. w:sz is in half points and the reader's indent fields are twips.
export function wordIndents(xml,styleSize=()=>undefined){
  if(!charIndent.test(xml))return xml
  const tree=parse(xml),edits=[]
  for(const tag of ['w:p','w:style'])for(const p of elements(tree,tag)){
    const body=p[tag]
    const props=child(body,'w:pPr')?.['w:pPr']
    const ind=child(props,'w:ind')
    if(!ind)continue
    const styleId=attr(p,'w:styleId')||attr(child(props,'w:pStyle'),'w:val')
    const run=child(body,'w:r')?.['w:r']
    const halfPoints=sizeOf(child(props,'w:rPr')?.['w:rPr'])||sizeOf(child(body,'w:rPr')?.['w:rPr'])||
      sizeOf(child(run,'w:rPr')?.['w:rPr'])||styleSize(styleId)||22
    if(!(halfPoints>=2&&halfPoints<=3276))continue
    let extra=''
    for(const name of ['firstLine','hanging','left','right']){
      const n=Number(attr(ind,'w:'+name+'Chars'))
      if(!Number.isInteger(n)||Math.abs(n)>10000||attr(ind,'w:'+name)!=null)continue
      if((name==='firstLine'||name==='hanging')&&(attr(ind,'w:firstLine')!=null||attr(ind,'w:hanging')!=null))continue
      extra+=' w:'+name+'="'+Math.round(n*halfPoints/10)+'"'
    }
    if(extra){
      const pos=ind[meta]
      const value=xml.slice(pos.startIndex,pos.endIndex).replace(/^<w:ind\b/,'<w:ind'+extra)
      edits.push({...pos,value})
    }
  }
  return apply(xml,edits)
}

export function normalizeWord(data){
  const xml=unzipSync(data,{filter:f=>/^word\/(?:document|styles|header\d+|footer\d+)\.xml$/.test(f.name)})
  const parts=Object.entries(xml).map(([key,v])=>[key,strFromU8(v)])
  if(!parts.some(([,text])=>charIndent.test(text)))return data
  const styleText=parts.find(([name])=>name==='word/styles.xml')?.[1]
  const styleSize=styleText?wordStyles(styleText):undefined
  const edits=Object.create(null)
  for(const [key,text] of parts){
    const out=wordIndents(text,styleSize)
    if(out!==text)edits[key]=strToU8(out)
  }
  return Object.keys(edits).length?zipSync({...unzipSync(data),...edits},{level:0}):data
}

// Chinese regional defaults for the built-in date and time IDs not covered
// by ReamKit. See ECMA-376 §18.8.30. Explicit workbook formats always win.
// Leave the serial and 1900/1904 epoch handling to the original formatter.
const cnDateFormats=[
  [[27,36,50,52,57],'yyyy"年"m"月"'],
  [[28,29,51,53,54,58],'m"月"d"日"'],
  [[30],'m-d-yy'],[[31],'yyyy"年"m"月"d"日"'],
  [[32],'h"时"mm"分"'],[[33],'h"时"mm"分"ss"秒"'],
  [[34,55],'AM/PM h"时"mm"分"'],[[35,56],'AM/PM h"时"mm"分"ss"秒"']
]
export function localizedDates(sheet){
  const styles=sheet.styles
  const used=new Set(styles.cellXfs.map(style=>style.numFmtId))
  for(const [ids,code] of cnDateFormats){
    for(const id of ids)if(used.has(id)&&!styles.numFmts.has(id))styles.numFmts.set(id,code)
  }
}
