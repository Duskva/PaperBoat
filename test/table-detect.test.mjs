import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {PDFDocument,StandardFonts,degrees,rgb} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {detectTable} from '../src/table-detect.mjs'

async function open(bytes,fn){
  const pdf=await getDocument({data:Uint8Array.from(bytes),verbosity:0}).promise
  try{await fn(pdf)}
  finally{await pdf.loadingTask.destroy()}
}
async function sample(draw,fn){
  const src=await PDFDocument.create()
  const font=await src.embedFont(StandardFonts.Helvetica)
  const page=src.addPage([400,400])
  const label=(text,x,y,angle=0)=>page.drawText(text,{x,y,font,size:10,rotate:degrees(angle)})
  draw(page,label,font)
  await open(await src.save(),async pdf=>fn(await pdf.getPage(1)))
}
const none={code:'NO_TABLE'}

test('网格按矢量边界保留全空列、空单元格和换行，排除标题与页脚',async()=>{
  await sample((p,draw)=>{
    draw('January 2027',30,375)
    draw('Footnote',30,20)
    for(let i=0;i<4;i++)for(let j=0;j<3;j++){
      p.drawRectangle({x:20+90*i,y:300-40*j,width:90,height:40,borderWidth:.5,borderColor:rgb(0,0,0)})
    }
    draw('Order',30,317);draw('Count',207,317);draw('Total',296,317)
    draw('0011',30,278);draw('09',257,278);draw('1,234.50',310,278)
    draw('New',30,241);draw('York',30,229);draw('7.8%',305,235)
  },async page=>{
    const result=await detectTable(page)
    assert.deepEqual(result.rows,[['Order','','Count','Total'],['0011','','09','1,234.50'],['New\nYork','','','7.8%']])
    assert.deepEqual(result.columns,[.275,.5,.725])
    const area={x0:.49,x1:.96,y0:.14,y1:.47}
    assert.deepEqual((await detectTable(page,{area})).rows,[['Count','Total'],['09','1,234.50'],['','7.8%']])
  })
})

test('无框线表格支持左右对齐、空数据和多行独立选区',async()=>{
  await sample((p,draw,font)=>{
    draw('Company',10,382);draw('Q1',350,382)
    draw('City',20,300);draw('Qty',135,300);draw('Revenue',241,300)
    for(const [i,row] of [['Boston','7','13.00'],['Rome','','45.67'],['New York','102','12.00']].entries()){
      const y=279-i*20
      draw(row[0],20,y)
      if(row[1])draw(row[1],205-font.widthOfTextAtSize(row[1],10),y)
      draw(row[2],345-font.widthOfTextAtSize(row[2],10),y)
    }
    draw('Reason',25,110);draw('Status',165,110)
    draw('Late',25,90);draw('Pending',165,90)
    draw('Page 1 of 1',190,25)
  },async page=>{
    const {rows,notice}=await detectTable(page)
    assert.deepEqual(rows,[['City','Qty','Revenue'],['Boston','7','13.00'],['Rome','','45.67'],['New York','102','12.00']])
    assert.match(notice,/多张/)
    assert.deepEqual((await detectTable(page,{columns:[.55,.25]})).rows,rows)
    const small=await detectTable(page,{area:{x0:0,x1:1,y0:.65,y1:.84}})
    assert.deepEqual(small.rows,[['Reason','Status'],['Late','Pending']])
    assert.equal(small.notice,'')
  })
})

test('手动分隔线按预览页横坐标计算，正确处理 CropBox 和 90 度旋转',async()=>{
  await sample((p,draw)=>{
    p.setCropBox(50,30,200,340);p.setRotation(degrees(90))
    draw('Name',90,60,90);draw('Amount',90,235,90)
    draw('East',135,60,90);draw('12',135,235,90)
  },async page=>{
    const opts={area:{x0:.04,x1:.93,y0:.05,y1:.58},columns:[.44]}
    const detected=await detectTable(page,opts)
    assert.deepEqual(detected.rows,[['Name','Amount'],['East','12']])
    assert.deepEqual(detected.columns,[.44])
    assert.deepEqual((await detectTable(page)).rows,detected.rows)
  })
})

test('纯图片、段落、空白选区不会虚构表格；方向错误单独提示',async()=>{
  await sample(p=>p.drawRectangle({x:100,y:100,width:100,height:50}),async page=>{
    await assert.rejects(detectTable(page),none)
  })
  await sample((p,draw)=>{
    draw('An ordinary paragraph spread over',55,307)
    draw('a few lines of text, with spaces.',55,290)
    draw('No numeric table here.',55,273)
  },async page=>{
    await assert.rejects(detectTable(page),none)
    await assert.rejects(detectTable(page,{area:{x0:0,x1:1,y0:.8,y1:.99}}),none)
  })
  await sample((p,draw)=>{
    p.setRotation(degrees(90))
    draw('Heading',30,60);draw('Second',180,60)
    draw('A',30,40);draw('B',180,40)
  },async page=>{
    await assert.rejects(detectTable(page),/方向/)
  })
})

test('限制选区、列数、页负载，支持取消',async()=>{
  for(const columns of [[.4,.4],[0],[1],[Infinity],[NaN],Array(64).fill(.25)]){
    await assert.rejects(detectTable(null,{columns}),/列/)
  }
  for(const area of [{},{x0:.1,x1:.1,y0:.2,y1:.3},{x0:.1,x1:.5,y0:-1,y1:.3}]){
    await assert.rejects(detectTable(null,{area}),/选区/)
  }
  const controller=new AbortController()
  controller.abort()
  await assert.rejects(detectTable(null,{signal:controller.signal}),{name:'AbortError'})
  const page={getViewport:()=>({width:100,height:200,transform:[1,0,0,-1,0,200]}),
    getTextContent:async()=>({items:[{str:'x'.repeat(1000001)}]})}
  await assert.rejects(detectTable(page),/过多/)
})

const path='build/v14-samples/table.pdf'
test('真实中英文字层样例的两页分别按有线和无线模式回读', {skip:!existsSync(path)},async()=>{
  await open(readFileSync(path),async pdf=>{
    for(let i=1;i<=2;i++){
      const p=await pdf.getPage(i)
      const expected=[['编号','品名','数量','金额（元）','折扣'],
        ['00'+i+'1','素描本',String(i*10),'1,280.50','10%'],
        ['00'+i+'2','铅笔',String(i*48),'96.00',''],
        ['00'+i+'3','水彩颜料',String(i*8),'256.80','5%'],
        ['00'+i+'4','橡皮',String(i*16),'32.00','0%']]
      const auto=await detectTable(p)
      assert.deepEqual(auto.rows,expected)
      assert.equal(auto.columns.length,4)
      assert.equal(auto.notice,'')
      if(i===1)assert.deepEqual(auto.columns,[127,281,377,512].map(x=>x/640))
      assert.deepEqual((await detectTable(p,{columns:auto.columns})).rows,expected)
    }
  })
})
