import {OPS,Util} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {check,pause} from './core.mjs'

const MAX_COLS=64, MAX_ROWS=2000
const full={x0:0,x1:1,y0:0,y1:1}
const tooLarge=()=>Error('表格内容过多，请缩小选区后分次导出。')
const noTable=(message='未找到对齐的多行表格。请框选一个表格，或手动设置列分隔线。')=>
  Object.assign(Error(message),{code:'NO_TABLE'})
const mid=t=>(t.l+t.r)/2
const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)]
function bin(cuts,value){
  let lo=0,hi=cuts.length
  while(lo<hi){
    const m=(lo+hi)>>1
    if(value<cuts[m])hi=m
    else lo=m+1
  }
  return lo
}

// Text, paths and the preview use the same rotated CropBox coordinate system.
async function textRuns(page,view,box,signal){
  const runs=[]
  const unit=Math.hypot(view.transform[0],view.transform[1])
  let count=0,chars=0,hasText=false,sideways=false
  function append(items){
    if((count+=items.length)>150000)throw tooLarge()
    for(const item of items){
      if(!item.str)continue
      if((chars+=item.str.length)>1000000)throw tooLarge()
      const text=item.str.replace(/[\u0000-\u001f\u007f\u200b\ufeff]/g,'').trim()
      if(!text||!/[^ \ufffd\ue000-\uf8ff]/u.test(text))continue
      hasText=true
      const [a,b,c,d,x,y]=Util.transform(view.transform,item.transform)
      const h=Math.hypot(c,d),w=item.width*unit
      if(!(h>0&&w>0&&Number.isFinite(h+w+x+y)))continue
      const cy=y-.34*h
      if(item.dir==='ttb'||!(a>0&&Math.abs(b)<.13*a)){
        if(x>=box.x0&&x<=box.x1&&y>=box.y0&&y<=box.y1)sideways=true
        continue
      }
      if(cy<box.y0||cy>box.y1||x+w/2<box.x0||x+w/2>box.x1)continue
      if(runs.length>=30000||text.length>32767)throw tooLarge()
      runs.push({l:x,r:x+w,y:cy,h,text})
    }
  }
  if(page.streamTextContent){
    const reader=page.streamTextContent().getReader()
    const stop=()=>reader.cancel(Error('停止读取表格')).catch(()=>{})
    signal?.addEventListener('abort',stop,{once:true})
    try{
      while(true){
        const {value,done}=await reader.read()
        check(signal)
        if(done)break
        append(value.items)
      }
    }catch(e){stop();throw e}
    finally{signal?.removeEventListener('abort',stop);reader.releaseLock()}
  }else append((await page.getTextContent()).items)
  check(signal)
  if(!hasText)throw noTable('未检测到可提取的文字。纯图片或扫描件请先做文字识别。')
  if(!runs.length&&sideways)throw Error('表格文字方向不正，请先用「整理 PDF 页面」转正后重试。')
  if(!runs.length)throw noTable('选区中没有可读文字，请重新框选。')
  runs.sort((a,b)=>a.y-b.y||a.l-b.l)
  const lines=[]
  for(const run of runs){
    let line=lines.at(-1)
    if(!line||run.y-line.y>.42*Math.min(run.h,line.h)){
      line={y:run.y,h:run.h,items:[]}
      lines.push(line)
    }
    line.items.push(run)
  }
  for(const line of lines)line.items.sort((a,b)=>a.l-b.l)
  return {lines,em:median(runs.map(r=>r.h))}
}

function join(a,b){
  if(a.text===b.text&&Math.abs(a.l-b.l)<.05*a.h&&Math.abs(a.r-b.r)<.05*a.h)return a
  const sep=b.l-a.r>.18*Math.min(a.h,b.h)?' ':''
  const text=a.text+sep+b.text
  if(text.length>32767)throw tooLarge()
  return {...a,r:Math.max(a.r,b.r),text}
}

function cells(items,em){
  const result=[]
  for(const item of items){
    const last=result.at(-1)
    if(last&&item.l-last.r<.65*em)result[result.length-1]=join(last,item)
    else result.push(item)
  }
  return result
}

// Project rows onto x. A gutter must have enough whitespace and must
// separate real neighbours. This avoids mistaking a short left-aligned
// label and the right-aligned numbers below it for two different columns.
function gutters(rows,em){
  // A left-aligned heading can sit entirely to the left of the numbers
  // below it, leaving false vertical gaps. Align complete rows by ordinal
  // before falling back to the whitespace shared by sparse rows.
  const width=rows.reduce((max,row)=>Math.max(max,row.length),0)
  const complete=rows.filter(row=>row.length===width)
  if(complete.length>=2&&width<=MAX_COLS){
    const edges=[]
    for(let i=1;i<width;i++){
      const l=complete.reduce((x,row)=>Math.max(x,row[i-1].r),-Infinity)
      const r=complete.reduce((x,row)=>Math.min(x,row[i].l),Infinity)
      if(r-l<em*.28)break
      edges.push((l+r)/2)
    }
    if(edges.length===width-1&&rows.every(row=>row.every(item=>
      bin(edges,item.l)===bin(edges,item.r))))return edges
  }
  const spans=rows.flat().sort((a,b)=>a.l-b.l),cuts=[]
  let edge=spans[0].r
  for(const item of spans){
    if(item.l-edge>.36*em)cuts.push((item.l+edge)/2)
    edge=Math.max(edge,item.r)
  }
  if(cuts.length>256)throw tooLarge()
  if(!cuts.length)return []
  const supported=new Set()
  for(const row of rows){
    const order=row.map(item=>bin(cuts,mid(item)))
    for(let i=1;i<order.length;i++){
      if(order[i]===order[i-1]+1)supported.add(order[i-1])
    }
  }
  return cuts.filter((_,i)=>supported.has(i))
}

function stream(lines,em){
  const blocks=[]
  let prev,group
  for(const [i,line] of lines.entries()){
    const row=cells(line.items,em)
    if(row.length<2)continue
    if(!prev||line.y-prev.y>5*em||i-prev.i>3){
      group={first:i,rows:[]}
      blocks.push(group)
    }
    group.rows.push(row)
    group.last=i
    prev={i,y:line.y}
  }
  const matches=[]
  for(const {rows,first,last} of blocks){
    if(rows.length<2)continue
    const cuts=gutters(rows,em)
    if(!cuts.length)continue
    if(cuts.length>=MAX_COLS)throw tooLarge()
    // Two columns should have a repeating left, centre or right alignment.
    // Common spaces in justified prose alone are insufficient evidence.
    const anchors=new Map(),aligned=new Set()
    let support=0,wide=0
    for(const row of rows){
      const cols=new Map()
      for(const t of row){
        const k=bin(cuts,mid(t))
        cols.set(k,cols.has(k)?{l:cols.get(k).l,r:t.r}:t)
      }
      if(cols.size<2)continue
      support++
      if(row.some((item,i)=>i&&item.l-row[i-1].r>=2*em))wide++
      for(const [col,t] of cols){
        const prev=anchors.get(col)
        if(prev&&(Math.abs(prev.l-t.l)<.5*em||Math.abs(prev.r-t.r)<.5*em||
          Math.abs(mid(prev)-mid(t))<.5*em))aligned.add(col)
        anchors.set(col,t)
      }
    }
    if(support<2||aligned.size<2&&wide<support*.8)continue
    matches.push({cuts,lines:lines.slice(first,last+1),score:support*(cuts.length+1)})
  }
  return matches
}

const stroke=new Set([OPS.stroke,OPS.closeStroke,OPS.fillStroke,OPS.eoFillStroke,OPS.closeFillStroke,OPS.closeEOFillStroke])
// PDF.js 5 packs straight path operators as 0 x y, 1 x y and 4.
// Curved artwork, clipping paths and oversized drawings are ignored.
function ruledLines(ops,view,em,signal){
  const vertical=[],horizontal=[],stack=[]
  let matrix=view.transform,budget=180000
  const mapPoint=(x,y)=>{
    const p=[x,y]
    Util.applyTransform(p,matrix)
    return p
  }
  function segment(a,b){
    if(!a||!b)return
    const dx=Math.abs(a[0]-b[0]),dy=Math.abs(a[1]-b[1])
    const axis=dx<.08*em&&dy>.6*em?0:dy<.08*em&&dx>.6*em?1:-1
    if(axis===-1)return
    const pos=(a[axis]+b[axis])/2,lo=Math.min(a[1-axis],b[1-axis]),hi=Math.max(a[1-axis],b[1-axis])
    if(Number.isFinite(pos+lo+hi))(axis?horizontal:vertical).push({pos,lo,hi})
  }
  if(ops.fnArray.length>150000)return
  for(const [i,id] of ops.fnArray.entries()){
    if((i&4095)===0)check(signal)
    const args=ops.argsArray[i]
    if(id===OPS.save||id===OPS.paintFormXObjectBegin){
      stack.push(matrix)
      if(id===OPS.paintFormXObjectBegin&&args[0])matrix=Util.transform(matrix,args[0])
    }else if(id===OPS.restore||id===OPS.paintFormXObjectEnd)matrix=stack.pop()||view.transform
    else if(id===OPS.transform)matrix=Util.transform(matrix,args)
    else if(id===OPS.constructPath){
      const [paint,paths,bounds]=args
      if(!stroke.has(paint)){
        if((paint===OPS.fill||paint===OPS.eoFill)&&bounds?.length===4){
          const a=mapPoint(bounds[0],bounds[1])
          const b=mapPoint(bounds[2],bounds[3])
          segment(a,b)
        }
        continue
      }
      const data=paths?.[0]
      if(!data?.length)continue
      if((budget-=data.length)<0)return
      let point,first
      for(let j=0;j<data.length;){
        const code=data[j++]
        if(code===4){segment(point,first);point=first}
        else if(code===0||code===1){
          const next=mapPoint(data[j++],data[j++])
          if(code===0)first=next
          else segment(point,next)
          point=next
        }else break
      }
      if(vertical.length+horizontal.length>25000)return
    }
  }
  // Adjacent cell boxes and double strokes often describe the same rule.
  function merge(segments){
    const rules=[]
    const eps=.17*em
    segments.sort((a,b)=>a.pos-b.pos)
    for(let i=0;i<segments.length;){
      const start=i,position=segments[i].pos
      while(i<segments.length&&segments[i].pos-position<=eps)i++
      let prev
      for(const part of segments.slice(start,i).sort((a,b)=>a.lo-b.lo)){
        if(prev&&part.lo<=prev.hi+eps)prev.hi=Math.max(prev.hi,part.hi)
        else {prev=part;rules.push(part)}
      }
    }
    return rules
  }
  return [merge(vertical),merge(horizontal)]
}

// Intersecting rules form separate connected grids. Rows come from the
// horizontal spans so wrapped text stays in one cell and blanks stay blank.
async function grids(page,view,box,lines,em,signal){
  if(!page.getOperatorList)return []
  let rules
  try{rules=ruledLines(await page.getOperatorList(),view,em,signal)}
  catch{check(signal);return []}
  check(signal)
  if(!rules)return []
  const [xs,ys]=rules
  if(xs.length<3||ys.length<3||xs.length*ys.length>1200000)return []
  const root=rule=>{
    while(rule.parent){rule.parent=rule.parent.parent||rule.parent;rule=rule.parent}
    return rule
  }
  const eps=.18*em
  for(const x of xs)for(const y of ys){
    if(x.pos<y.lo-eps||x.pos>y.hi+eps||y.pos<x.lo-eps||y.pos>x.hi+eps)continue
    const a=root(x),b=root(y)
    if(a!==b)b.parent=a
    x.hits=(x.hits||0)+1
    y.hits=(y.hits||0)+1
  }
  const groups=new Map()
  for(const [axis,rs] of rules.entries())for(const r of rs){
    if(!(r.hits>=2))continue
    const key=root(r)
    if(!groups.has(key))groups.set(key,[[],[]])
    const values=groups.get(key)[axis]
    if(!values.length||r.pos-values.at(-1)>eps)values.push(r.pos)
  }
  const matches=[]
  for(const [xx,yy] of groups.values()){
    if(xx.length<3||yy.length<3)continue
    const l=xx[0]-eps,r=xx.at(-1)+eps
    // A drag slightly outside a rule should not create a sliver of a
    // neighbouring empty column. Keep a meaningful fraction on each side.
    const cuts=xx.slice(1,-1).filter((x,i)=>
      x>box.x0+Math.min(em,.25*(x-xx[i]))&&x<box.x1-Math.min(em,.25*(xx[i+2]-x)))
    if(!cuts.length)continue
    const inside=[]
    for(const line of lines){
      if(line.y<yy[0]||line.y>yy.at(-1))continue
      const items=line.items.filter(t=>mid(t)>=l&&mid(t)<=r)
      if(items.length)inside.push({...line,items})
    }
    if(inside.length<2)continue
    if(cuts.length>=MAX_COLS)throw tooLarge()
    matches.push({lines:inside,cuts,yy,score:inside.length*(cuts.length+1)})
  }
  return matches
}

function outputRows(lines,cuts,yy,manual){
  const rows=[]
  let last,overlap=false
  for(const [i,line] of lines.entries()){
    const y=yy?bin(yy,line.y):i
    const slots=Array(cuts.length+1).fill(null)
    for(const t of line.items){
      const start=bin(cuts,t.l+.05*t.h),end=bin(cuts,t.r-.05*t.h)
      if(start!==end)overlap=true
      const k=manual?bin(cuts,mid(t)):start
      slots[k]=slots[k]?join(slots[k],t):t
    }
    if(y!==last){
      if(rows.length>=MAX_ROWS)throw tooLarge()
      rows.push(Array(slots.length).fill(''));last=y
    }
    const row=rows.at(-1)
    for(const [k,t] of slots.entries())if(t){
      row[k]+=(row[k]?'\n':'')+t.text
      if(row[k].length>32767)throw tooLarge()
    }
  }
  return {rows,overlap}
}

export async function detectTable(page,{area=null,columns=[],signal}={}){
  check(signal)
  const {x0,x1,y0,y1}=area||full
  if(![x0,y0,x1,y1].every(Number.isFinite)||x0<0||x0>=x1||x1>1||y0<0||y0>=y1||y1>1)
    throw Error('选区无效，请在页面内重新框选表格。')
  if(!Array.isArray(columns)||columns.length>=MAX_COLS)throw Error('最多支持 64 列，请减少分隔线。')
  const sorted=[...columns].sort((a,b)=>a-b)
  if(sorted.some((v,i)=>!Number.isFinite(v)||v<=x0||v>=x1||v===sorted[i-1]))throw Error('请将列分隔线放在选区内，避免重叠。')
  const view=page.getViewport({scale:1}),{width,height}=view
  if(!(width>0&&height>0&&Number.isFinite(width*height)))throw Error('PDF 页面尺寸无效。')
  const box={x0:x0*width,x1:x1*width,y0:y0*height,y1:y1*height}
  const {lines,em}=await textRuns(page,view,box,signal)
  await pause(0)
  check(signal)
  const matches=await grids(page,view,box,lines,em,signal)
  const manual=!!sorted.length
  if(!matches.length&&(!manual||!area))matches.push(...stream(lines,em))
  const notes=[]
  const best=matches.sort((a,b)=>b.score-a.score)[0]
  if(!best&&!manual)throw noTable()
  if(matches.length>1)notes.push('检测到多张表格，已选择内容较多的一张。请框选需要的区域。')
  const cuts=manual?sorted.map(x=>x*width):best.cuts
  const {rows,overlap}=outputRows(best?.lines||lines,cuts,best?.yy,manual)
  const filled=row=>row.filter(Boolean).length>1
  const first=rows.findIndex(filled),last=rows.findLastIndex(filled)
  if(first<0||(!manual&&first===last))throw noTable()
  if(manual&&!area&&!best){
    rows.splice(last+1)
    rows.splice(0,first)
  }
  if(overlap)notes.push('部分文字跨越分隔线，请核对合并单元格或调整列线。')
  check(signal)
  return {rows,columns:manual?sorted:cuts.map(x=>x/width),notice:notes.join('')}
}
