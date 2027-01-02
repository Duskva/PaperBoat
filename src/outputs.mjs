import {zipSync,strToU8} from 'fflate'
import PptxGenJS from 'pptxgenjs'
import {escapeXML, MB, MIME, check, pause} from './core.mjs'
import {asBase64} from './resources.mjs'

const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const wr='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rel='http://schemas.openxmlformats.org/package/2006/relationships'
const wns='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
function picture(id,w,h) {
  const cx=w*635,cy=h*635
  return `<w:p><w:pPr><w:spacing w:after="0" w:before="0" w:line="1" w:lineRule="exact"/></w:pPr><w:r><w:drawing>
    <wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
    <wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH>
    <wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>
    <wp:extent cx="${cx}" cy="${cy}"/><wp:wrapNone/><wp:docPr id="${id}" name="第 ${id} 页"/>
    <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
    <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
      <pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="p${id}.jpg"/><pic:cNvPicPr/></pic:nvPicPr>
      <pic:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
      <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>
    </a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`
}

export function wordFile(pages) {
  const pkg=Object.create(null), body=[], links=[]
  if(!pages.length) throw Error('文档没有可保存的页面。')
  for(let i=0;i<pages.length;i++){
    const p=pages[i], id=i+1
    let w=11906,h=16838,m=1100
    if(p.jpeg){
      const scale=Math.min(20,31680/Math.max(p.width,p.height))
      w=Math.max(100,Math.round(p.width*scale));h=Math.max(100,Math.round(p.height*scale));m=0
      pkg['word/media/p'+id+'.jpg']=[p.jpeg,{level:0}]
      links.push(`<Relationship Id="rId${id}" Type="${wr}/image" Target="media/p${id}.jpg"/>`)
      body.push(picture(id,w,h))
    }else{
      const lines=(p.text||'').split(/\r?\n/g)
      for(const s of lines) body.push(`<w:p><w:pPr><w:spacing w:after="75" w:line="330" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="宋体"/><w:sz w:val="23"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr><w:t xml:space="preserve">${escapeXML(s)}</w:t></w:r></w:p>`)
    }
    const section=`<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="${w}" w:h="${h}" w:orient="${w>h?'landscape':'portrait'}"/><w:pgMar w:top="${m}" w:right="${m}" w:bottom="${m}" w:left="${m}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`
    body.push(id===pages.length ? section : `<w:p><w:pPr><w:spacing w:after="0" w:line="1" w:lineRule="exact"/>${section}</w:pPr></w:p>`)
  }
  const put=(key,s)=>{pkg[key]=strToU8(xml+s)}
  put('[Content_Types].xml',`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`)
  put('_rels/.rels',`<Relationships xmlns="${rel}"><Relationship Id="rId1" Type="${wr}/officeDocument" Target="word/document.xml"/></Relationships>`)
  put('word/_rels/document.xml.rels',`<Relationships xmlns="${rel}">${links.join('')}</Relationships>`)
  put('word/document.xml',`<w:document xmlns:w="${wns}" xmlns:r="${wr}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body>${body.join('')}</w:body></w:document>`)
  return new Blob([zipSync(pkg,{level:4})],{type:MIME.docx})
}

export class Presentation {
  constructor(first){
    const ratio=Math.min(8,Math.max(.125,first.width/first.height))
    this.w=ratio>=1 ? 13.333333 : 13.333333*ratio
    this.h=this.w/ratio
    this.file=new PptxGenJS()
    this.file.defineLayout({name:'PaperBoat',width:this.w,height:this.h})
    this.file.layout='PaperBoat'
    this.file.author='纸舟'
    this.file.company=''
    this.file.subject='从 PDF 转换'
    this.file.title='演示文稿'
    this.file.theme={headFontFace:'Microsoft YaHei',bodyFontFace:'Microsoft YaHei',lang:'zh-CN'}
    this.size=0
  }
  add(page,bytes,labels=[]){
    this.size+=bytes.length
    if(this.size>96*MB) throw Error('幻灯片体积过大。请选择部分页码，或降低清晰度。')
    const slide=this.file.addSlide()
    const k=Math.min(this.w/page.width,this.h/page.height)
    const w=k*page.width,h=k*page.height,x=(this.w-w)/2,y=(this.h-h)/2
    slide.background={color:'FFFFFF'}
    slide.addImage({data:'data:image/jpeg;base64,'+asBase64(bytes),x,y,w,h,altText:'原页图像'})
    for(const it of labels){
      const fontSize=Math.max(1,Math.min(320,it.fontSize*k*72))
      const tx=x+k*it.x,ty=y+k*it.y
      const boxW=Math.max(.02,Math.min(this.w-tx+.03,k*it.w*1.065+.03))
      slide.addText(it.text,{
        x:tx,y:ty,w:boxW,h:Math.max(fontSize/72*1.32,k*it.h),
        margin:0, breakLine:false, fontSize, lineSpacing:fontSize*1.06,
        fontFace:it.family, color:it.color, italic:it.italic, bold:it.bold,
        align:'left',valign:'top',lang:'zh-CN',wrap:false,
        paraSpaceBefore:0,paraSpaceAfter:0,objectName:'可编辑文字'
      })
    }
  }
  async save(signal) {
    check(signal);await pause(10)
    const data=await this.file.write({outputType:'arraybuffer',compression:true})
    check(signal)
    return new Blob([data],{type:MIME.pptx})
  }
}
