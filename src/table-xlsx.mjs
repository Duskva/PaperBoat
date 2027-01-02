import {zipSync,strToU8} from 'fflate'
import {escapeXML,MIME} from './core.mjs'

const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel='http://schemas.openxmlformats.org/package/2006/relationships'
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const spreadsheet='application/vnd.openxmlformats-officedocument.spreadsheetml.'
const tooLarge=()=>Error('表格内容过多，请缩小选区或分批导出。')

// Escape Excel's own _xHHHH_ syntax before encoding the surrounding XML.
function excelText(s){
  return escapeXML(s.replace(/_(?=x[0-9a-f]{4}_)/gi,'_x005F_'))
}

function sheetTitle(name,index,used){
  const raw=String(name||'').slice(0,256).normalize('NFC')
    .replace(/[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/gu,' ')
    .replace(/[:*?/\\[\]]/g,'_').replace(/^[\s']+|[\s']+$/g,'')
  const base=raw||'第 '+index+' 页'
  for(let i=1;;i++){
    const suffix=i===1?'':' ('+i+')'
    const name=base.slice(0,31-suffix.length).replace(/[\ud800-\udbff]$/,'').replace(/[\s']+$/,'')+suffix
    const key=name.toUpperCase()
    if(!used.has(key)){used.add(key);return excelText(name)}
  }
}

function columnName(index){
  let name=''
  for(let n=index+1;n;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name
  return name
}

function displayWidth(s){
  let best=0,w=0
  for(const ch of s){
    if(ch==='\n'){best=Math.max(best,w);w=0}
    else w+=ch.codePointAt(0)>=0x2e80?2:1
  }
  return Math.max(best,w)
}

// Recognize just decimal notation. Identifiers, dates, expressions and
// values outside Excel's 15-digit precision stay literal, never formulas.
function decimal(raw){
  if(raw.length>64)return
  let value=raw.trim().replace(/[０-９，．％（）－]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/−/g,'-')
  if(value.startsWith('(')&&value.endsWith(')'))value='-'+value.slice(1,-1).trim()
  const match=/^(-?)(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d+))?(\s*%)?$/.exec(value)
  if(!match)return
  const [,sign,whole,fraction='',percent]=match
  if(/^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(value))return
  const digits=whole.replace(/,/g,'')
  if(digits.length+fraction.length>15)return
  const format=(whole.includes(',')?'#,##0':'0')+(fraction?'.'+'0'.repeat(fraction.length):'')+(percent?'%':'')
  // Shift the decimal point in base ten to avoid binary rounding on percentages.
  const number=sign+digits+(fraction?'.'+fraction:'')+(percent?'E-2':'')
  return {number,format}
}

function styleTable(){
  const builtins=new Map([['',0],['0',1],['0.00',2],['#,##0',3],['#,##0.00',4],['0%',9],['0.00%',10]])
  const formats=[],styles=[],ids=new Map()
  function style(row,format=''){
    if(!builtins.has(format)){
      const id=164+formats.length
      builtins.set(format,id)
      formats.push(`<numFmt numFmtId="${id}" formatCode="${format}"/>`)
    }
    const header=row===0,fill=header?2:row%2?0:3,fmt=builtins.get(format)
    const key=fill+':'+fmt
    if(ids.has(key))return ids.get(key)
    const align=header?'center':format?'right':'left'
    const xf=`<xf numFmtId="${fmt}" fontId="${header?1:0}" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="${align}" vertical="center" wrapText="1"/></xf>`
    ids.set(key,styles.length)
    styles.push(xf)
    return ids.get(key)
  }
  const normal='<xf numFmtId="0" fontId="0" fillId="0" borderId="0"'
  styles.push(normal+' xfId="0"/>')
  function save(){
    const font=(color,bold='')=>`<font>${bold}<sz val="11"/><color rgb="FF${color}"/><name val="Microsoft YaHei"/></font>`
    const fill=color=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`
    return `<styleSheet xmlns="${ns}">
      ${formats.length?'<numFmts count="'+formats.length+'">'+formats.join('')+'</numFmts>':''}
      <fonts count="2">${font('183A39')}${font('FFFFFF','<b/>')}</fonts>
      <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('006B5A')}${fill('EAF6F3')}</fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1">${normal}/></cellStyleXfs>
      <cellXfs count="${styles.length}">${styles.join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`
  }
  return {style,save}
}

function worksheet(rows,numbers,style,budget){
  if(!Array.isArray(rows)||!rows.length)throw Error('未找到可导出的表格。')
  if(rows.length>budget.cells)throw tooLarge()
  let cols=0
  for(const row of rows){
    if(!Array.isArray(row))throw Error('表格行格式有误，请重新选择区域。')
    cols=Math.max(cols,row.length)
  }
  if(!cols)throw Error('未找到可导出的列。')
  budget.cells-=rows.length*cols
  if(cols>16384||budget.cells<0)throw tooLarge()
  const widths=Array(cols).fill(11),letters=widths.map((_,i)=>columnName(i))
  const isID=rows[0].map(v=>/(?:编号|代码|编码|单号|证号|账号|卡号|电话|手机号码?|邮编|条码|^id)$/i.test(String(v).trim()))
  const body=[]
  for(let r=0;r<rows.length;r++){
    const data=[]
    for(let c=0;c<cols;c++){
      let value=String(rows[r][c]??'')
      if(value.length>32767)throw Error('单元格文字超过 32767 个字符，请缩小表格区域。')
      budget.chars-=value.length
      if(budget.chars<0)throw tooLarge()
      value=value.replace(/\r\n?/g,'\n').replace(/[\ud800-\udfff]/gu,'�')
      const width=displayWidth(value)+(r?3:6)
      widths[c]=Math.max(widths[c],Math.min(56,width))
      const ref=letters[c]+(r+1)
      const parsed=numbers&&!isID[c]?decimal(value):null
      const attr=`r="${ref}" s="${style(r,parsed?.format)}"`
      if(!value)data.push(`<c ${attr}/>`)
      else if(parsed)data.push(`<c ${attr} t="n"><v>${parsed.number}</v></c>`)
      else data.push(`<c ${attr} t="inlineStr"><is><t xml:space="preserve">${excelText(value)}</t></is></c>`)
    }
    body.push(`<row r="${r+1}"${r?'':' ht="26" customHeight="1"'}>${data.join('')}</row>`)
  }
  const colsXML=widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')
  const range='A1:'+letters[cols-1]+rows.length
  return `<worksheet xmlns="${ns}"><dimension ref="${range}"/>
    <sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>
    <sheetFormatPr defaultRowHeight="20"/><cols>${colsXML}</cols>
    <sheetData>${body.join('')}</sheetData><autoFilter ref="${range}"/>
  </worksheet>`
}

export function tableWorkbook(sheets,{numbers=true}={}){
  if(!Array.isArray(sheets)||!sheets.length)throw Error('未找到可导出的表格。')
  if(sheets.length>200)throw Error('每份 Excel 最多 200 张工作表，请分批导出。')
  const used=new Set(['HISTORY']),budget={cells:200000,chars:2000000}
  const styles=styleTable(),book=[],files=Object.create(null),parts=[],links=[]
  const put=(path,body)=>{files[path]=strToU8(xml+body)}
  function addPart(path,type,body){
    put('xl/'+path,body)
    parts.push(`<Override PartName="/xl/${path}" ContentType="${spreadsheet}${type}+xml"/>`)
    if(type!=='sheet.main')links.push(`<Relationship Id="rId${links.length+1}" Type="${office}/${type}" Target="${path}"/>`)
  }
  for(const [i,sheet] of sheets.entries()){
    const title=sheetTitle(sheet?.name,i+1,used)
    addPart('worksheets/sheet'+(i+1)+'.xml','worksheet',worksheet(sheet?.rows,numbers,styles.style,budget))
    book.push(`<sheet name="${title}" sheetId="${i+1}" r:id="rId${i+1}"/>`)
  }
  addPart('styles.xml','styles',styles.save())
  addPart('workbook.xml','sheet.main',`<workbook xmlns="${ns}" xmlns:r="${office}"><bookViews><workbookView/></bookViews><sheets>${book.join('')}</sheets></workbook>`)
  put('xl/_rels/workbook.xml.rels',`<Relationships xmlns="${rel}">${links.join('')}</Relationships>`)
  put('_rels/.rels',`<Relationships xmlns="${rel}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  put('[Content_Types].xml',`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.join('')}</Types>`)
  return new Blob([zipSync(files,{level:4})],{type:MIME.xlsx})
}
