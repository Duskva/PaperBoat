import {
  PDFDocument, PDFName, PDFObjectCopier, PDFHexString,
  pushGraphicsState, popGraphicsState, beginText, endText, setTextMatrix,
  setFontAndSize, setTextRenderingMode, TextRenderingMode, showText
} from 'pdf-lib'

// Reuse the glyphless TrueType font and identity ToUnicode map bundled in
// Tesseract. Its own PDF inserts spaces after individual Chinese words.
// Import just the font once, then position the original OCR lines ourselves.
async function copyFont(pdf,bytes) {
  const source=await PDFDocument.load(bytes,{updateMetadata:false})
  const fonts=source.getPage(0).node.Resources().lookup(PDFName.of('Font'))
  for(const ref of fonts.values()){
    const font=source.context.lookup(ref)
    if(font.get(PDFName.of('BaseFont'))===PDFName.of('GlyphLessFont') &&
       font.get(PDFName.of('Encoding'))===PDFName.of('Identity-H') && font.has(PDFName.of('ToUnicode'))){
      return PDFObjectCopier.for(source.context,pdf.context).copy(ref)
    }
  }
  throw Error('无法加载文字层字体。请关闭可搜索选项后重试。')
}

export class SearchLayer {
  constructor(pdf){
    this.pdf=pdf
    this.pages=0
    this.lines=0
    this.chars=0
  }
  async read(ocr,canvas,progress,release){
    const {width,height}=canvas
    const result=await ocr.recognize(canvas,progress,release,
      {text:false,blocks:true,pdf:!this.font},{pdfTextOnly:true})
    const lines=[]
    for(const block of result.blocks||[])for(const para of block.paragraphs)for(const line of para.lines){
      const text=line.text.replace(/[\x00-\x1f\x7f]/g,'').trim()
        .replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff，。、“”！？：；])/gu,'$1')
      if(!text)continue
      const {x0,y0,x1,y1}=line.bbox
      if(!(x0>=0&&x1<=width&&x0<x1&&y0>=0&&y1<=height&&y0<y1))continue
      this.chars+=text.length
      if(++this.lines>30000||this.chars>1000000)throw Error('识别文字过多，请分批生成可搜索 PDF。')
      // Relative to the processed image, with the PDF origin at bottom left.
      lines.push({text,x:x0/width,y:1-y1/height,w:(x1-x0)/width,h:(y1-y0)/height})
    }
    if(lines.length&&!this.font)this.font=await copyFont(this.pdf,result.pdf)
    return lines
  }
  draw(page,box,lines){
    if(!lines.length)return
    this.pages++
    const key=page.node.newFontDictionary('OCR',this.font)
    page.pushOperators(pushGraphicsState(),beginText(),setTextRenderingMode(TextRenderingMode.Invisible))
    for(const line of lines){
      const height=line.h*box.height
      // GlyphLessFont advances half an em per UTF-16 code unit. Exclude
      // the byte-order mark from the Identity-H content stream.
      const stretch=line.w*box.width/(height*.5*line.text.length)
      const hex=PDFHexString.fromText(line.text).asString().slice(4)
      page.pushOperators(setFontAndSize(key,height),
        setTextMatrix(stretch,0,0,1,box.x+line.x*box.width,box.y+line.y*box.height),
        showText(PDFHexString.of(hex)))
    }
    page.pushOperators(endText(),popGraphicsState())
  }
}
