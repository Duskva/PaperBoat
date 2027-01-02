import { PermissionFlag } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { check, outName, pageList, pause } from './core.mjs'
import { openPDF } from './pdf.mjs'
import { detectTable } from './table-detect.mjs'
import { workerJob } from './resources.mjs'

export async function allowTables(pdf,signal){
  const perms=await pdf.getPermissions()
  check(signal)
  if(perms&&!perms.includes(PermissionFlag.COPY))throw Error('此 PDF 限制复制，请使用已授权导出的普通副本。')
}

export const readTable=(page,opt,signal)=>detectTable(page,{area:opt.tableArea,columns:opt.tableColumns,signal})

export async function exportTables(file,opt,signal,progress){
  progress('打开 PDF',.02)
  const opened=await openPDF(file,signal)
  const sheets=[],skipped=[],review=[]
  let cells=0,chars=0,reason=''
  try{
    const {pdf}=opened
    await allowTables(pdf,signal)
    const pages=pageList(opt.range,pdf.numPages,200)
    for(const [i,n] of pages.entries()){
      check(signal)
      progress('提取第 '+n+' 页表格（'+(i+1)+' / '+pages.length+'）',.05+.8*i/pages.length)
      const page=await pdf.getPage(n)
      try{
        const {rows,notice}=await readTable(page,opt,signal)
        cells+=rows.length*rows[0].length
        for(const row of rows)for(const v of row)chars+=v.length
        if(cells>200000||chars>2000000)throw Error('表格过大，请分批导出或缩小框选范围。')
        if(notice)review.push(n)
        sheets.push({name:'第 '+n+' 页',rows})
      }catch(e){
        check(signal)
        if(e.code!=='NO_TABLE')throw e
        reason ||= e.message
        skipped.push(n)
      }finally{page.cleanup()}
      await pause(0)
    }
  }finally{await opened.close()}
  check(signal)
  if(!sheets.length)throw Error(reason||'所选页没有可提取的文字表格。')
  progress('写入 Excel 工作簿',.89)
  const {blob}=await workerJob('workbook',{sheets,numbers:opt.numbers!==false},signal)
  check(signal)
  const list=nums=>'第 '+nums.slice(0,12).join('、')+(nums.length>12?' 等 '+nums.length:'')+' 页'
  const notice=(skipped.length?list(skipped)+'没有可提取的表格，已跳过。':'')+
    (review.length?list(review)+'可能包含多张表或跨列文字。':'')+'请核对列边界、空白和数字格式。'
  return {name:outName(file.name,'-表格','xlsx'),blob,details:sheets.length+' 张工作表',notice}
}
