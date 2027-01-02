import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {strFromU8,unzipSync} from 'fflate'
import {XMLParser,XMLValidator} from 'fast-xml-parser'
import {tableWorkbook} from '../src/table-xlsx.mjs'
import {MIME} from '../src/core.mjs'

const sales={name:'第 3 页',rows:[
  ['编号','品名','成交金额','增幅','日期','备注'],
  ['00123','茶叶 & 咖啡','1,234.50','-2.75%','2026-01-31','=SUM(C1:C2)'],
  ['123456789012345678','书本','(240.00)','5%','20260131','+A1'],
  ['63012','','−16.25','１２．５０％','1/2/2027','-B2'],
  ['123','纸舟 🛶','0.00','0.01%','2026年5月','@SUM(1,2)']
]}
const sample=[sales,{name:'第 1 页',rows:[['项目','数量'],['  领先\n  进度 ','15']]}]
const parser=new XMLParser({ignoreAttributes:false,parseTagValue:false,trimValues:false})
async function inspect(sheets,opt){
  const blob=tableWorkbook(sheets,opt)
  assert.equal(blob.type,MIME.xlsx)
  const bytes=new Uint8Array(await blob.arrayBuffer())
  const xml={}
  for(const [path,part] of Object.entries(unzipSync(bytes))){
    const raw=strFromU8(part)
    assert.equal(XMLValidator.validate(raw),true,path)
    assert.doesNotMatch(raw,/<f[ >]|TargetMode="External"|<hyperlink/)
    xml[path]=parser.parse(raw)
  }
  return {bytes,xml,sheet:xml['xl/worksheets/sheet1.xml'].worksheet}
}

test('PDF 表格生成多工作表，首行冻结、筛选和数值样式',async()=>{
  const {xml,sheet}=await inspect(sample)
  const names=xml['xl/workbook.xml'].workbook.sheets.sheet.map(s=>s['@_name'])
  assert.deepEqual(names,['第 3 页','第 1 页'])
  assert.equal(sheet.dimension['@_ref'],'A1:F5')
  assert.equal(sheet.autoFilter['@_ref'],'A1:F5')
  assert.equal(sheet.sheetViews.sheetView.pane['@_state'],'frozen')
  const rows=sheet.sheetData.row.map(r=>r.c)
  assert.ok(+sheet.cols.col[1]['@_width']>=10)
  assert.notEqual(rows[0][1]['@_s'],rows[1][1]['@_s'])
  assert.notEqual(rows[1][1]['@_s'],rows[2][1]['@_s'])
  for(const [i,money,ratio] of [[1,1234.5,-.0275],[2,-240,.05],[3,-16.25,.125],[4,0,.0001]]){
    assert.equal(+rows[i][2].v,money)
    assert.equal(+rows[i][3].v,ratio)
    for(const j of [0,4,5])assert.ok(['s','inlineStr'].includes(rows[i][j]['@_t']))
  }
  assert.equal(xml['xl/worksheets/sheet2.xml'].worksheet.sheetData.row[1].c[1].v,'15')
})

test('纯文本开关、前导零、公式、数字边界、超过 Z 列和不规则行',async()=>{
  const values=['1,2,3','-003','1.2.3','1e2','=12','+86','-20+5','003.5','1,234,56','12%#','1234567890123456','11:30','2026.05.01','０２６']
  const {sheet}=await inspect([{name:'B', rows:[['类型'],values,Array(27).fill('2')]}])
  assert.equal(sheet.dimension['@_ref'],'A1:AA3')
  const rows=sheet.sheetData.row
  assert.equal(rows[2].c[26]['@_r'],'AA3')
  for(const cell of rows[1].c.slice(0,values.length))assert.ok(['s','inlineStr'].includes(cell['@_t']))
  const allText=await inspect(sample,{numbers:false})
  for(const row of allText.sheet.sheetData.row)for(const cell of row.c)assert.ok(cell['@_t']!=='n'&&cell['@_s']!==undefined)
})

test('工作表名称避开保留字、重名、非法字符和 UTF-16 截断，文本中保留 XML 特殊字符',async()=>{
  const names=['',"'A:B/[]*?\\'","History",'AA','aa','纸'.repeat(30)+'🍵','纸'.repeat(30)+'🍵','\u0000\u0003']
  const {xml}=await inspect(names.map(name=>({name,rows:[[' A \u0007 <xml> & 🛶\n \ud800 ']]})))
  const titles=xml['xl/workbook.xml'].workbook.sheets.sheet.map(s=>s['@_name'])
  assert.equal(new Set(titles.map(s=>s.toUpperCase())).size,names.length)
  for(const title of titles){
    assert.ok(title.length>0&&title.length<=31)
    assert.doesNotMatch(title,/^history$|^'|'$|[:?*\/\\\[\]\ufffd]/i)
  }
})

test('拒绝空工作簿、过大单元格、过多列和超出整簿预算的文件',()=>{
  for(const sheets of [[],[{rows:[]}],[{rows:[[]]}],[{rows:[['1'.repeat(32768)]]}],[{rows:[Array(16385).fill('a')]}],
    Array(201).fill({rows:[['a']]}),[{rows:Array(2001).fill(Array(100).fill('a'))}],[{rows:[Array(100).fill('x'.repeat(20001))]}]]){
    assert.throws(()=>tableWorkbook(sheets),/[\u3400-\u9fff]/)
  }
})

// Optional independent reader. Set PAPERBOAT_XLSX_PYTHON to Python with openpyxl installed.
test('openpyxl 独立读取 XLSX，核对编号、小数、比例、原文和样式',{skip:!process.env.PAPERBOAT_XLSX_PYTHON},async()=>{
  for(const numbers of [true,false]){
    const {bytes}=await inspect(sample,{numbers})
    const code=`
import io,sys,openpyxl
numbers=sys.argv[1]=='true'
book=openpyxl.load_workbook(io.BytesIO(sys.stdin.buffer.read()))
assert book.sheetnames==['第 3 页','第 1 页']
ws=book.active
assert ws.freeze_panes=='A2' and ws.auto_filter.ref=='A1:F5'
assert ws['B1'].font.bold and ws['B1'].fill.fgColor.rgb!=ws['B2'].fill.fgColor.rgb
assert ws['B2'].value=='茶叶 & 咖啡' and ws['B5'].value=='纸舟 🛶'
assert ws['A2'].value=='00123' and ws['A3'].value=='123456789012345678'
assert ws['F2'].value=='=SUM(C1:C2)' and all(c.data_type=='s' for c in ws['F'])
assert ws['C2'].value==(1234.5 if numbers else '1,234.50')
assert ws['D2'].value==(-.0275 if numbers else '-2.75%')
if numbers: assert ws['C2'].number_format=='#,##0.00' and ws['D2'].number_format=='0.00%'
assert ws['E3'].value=='20260131'
assert book.worksheets[1]['A2'].value=='  领先\\n  进度 '
assert book.worksheets[1]['B2'].value==(15 if numbers else '15')
`
    const result=spawnSync(process.env.PAPERBOAT_XLSX_PYTHON,['-c',code,String(numbers)],{input:bytes})
    if(result.error)throw result.error
    assert.equal(result.status,0,result.stderr.toString())
  }
})
