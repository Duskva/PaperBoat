/* On-device document camera. All edge detection happens on a small preview.
 * Only a perspective warp needs random access to a full source bitmap. */
import {check,pause} from './core.mjs'

const MAX_PIXELS=4300000
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n))
const length=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
const drop=c=>{if(c){c.width=1;c.height=1}}

function make(w,h){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  const ctx=c.getContext('2d',{alpha:false,willReadFrequently:true})
  if(!ctx)throw Error('无法创建扫描画布')
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,w,h)
  if(ctx.getImageData(0,0,1,1).data[0]<250){drop(c);throw Error('扫描画布不可用')}
  return c
}
function preview(src){
  const scale=Math.min(1,480/Math.max(src.width,src.height))
  const w=Math.max(1,Math.round(src.width*scale)),h=Math.max(1,Math.round(src.height*scale))
  const c=make(w,h)
  try{
    const ctx=c.getContext('2d')
    ctx.drawImage(src,0,0,w,h)
    const rgba=ctx.getImageData(0,0,w,h).data
    const gray=new Uint8Array(w*h),hist=new Uint32Array(256)
    for(let i=0,j=0;i<gray.length;i++,j+=4){
      const y=(77*rgba[j]+150*rgba[j+1]+29*rgba[j+2])>>8
      gray[i]=y;hist[y]++
    }
    return {w,h,gray,hist}
  }finally{drop(c)}
}
function quantile(hist,n){
  for(let i=0;i<256;i++)if((n-=hist[i])<=0)return i
  return 255
}
// Split the preview at the luminance with maximum between-class variance.
function split(hist){
  let count=0,total=0,n=0,sum=0,best=0,threshold=128
  for(let i=0;i<256;i++){count+=hist[i];total+=hist[i]*i}
  for(let i=0;i<255;i++){
    n+=hist[i];sum+=hist[i]*i
    if(!n||n===count)continue
    const v=(sum*count-n*total)**2/(n*(count-n))
    if(v>best){best=v;threshold=i}
  }
  return threshold
}

// Convex hull of the left and right ends of all connected horizontal runs.
// Remove the smallest corner triangles until four dominant vertices remain.
function quadFromRegion(queue,count,w,h){
  const left=new Int32Array(h).fill(w),right=new Int32Array(h).fill(-1)
  for(let k=0;k<count;k++){
    const i=queue[k],x=i%w,y=(i/w)|0
    if(x<left[y])left[y]=x
    if(x>right[y])right[y]=x
  }
  const points=[]
  for(let y=0;y<h;y++)if(right[y]>=0){
    points.push({x:left[y],y})
    if(right[y]!==left[y])points.push({x:right[y],y})
  }
  const chain=list=>{
    const out=[]
    for(const p of list){
      while(out.length>1&&cross(out[out.length-2],out[out.length-1],p)<=0)out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  const q=chain(points).concat(chain(points.reverse()))
  while(q.length>4){
    let best=Infinity,at=0
    for(let i=0,n=q.length;i<n;i++){
      const area=Math.abs(cross(q[(i+n-1)%n],q[i],q[(i+1)%n]))
      if(area<best){best=area;at=i}
    }
    q.splice(at,1)
  }
  return q
}

function checkQuad(q,w,h){
  if(q.length!==4)return 0
  let area=0
  for(let i=0;i<4;i++){
    const a=q[i],b=q[(i+1)%4],c=q[(i+2)%4]
    if(!(a.x>=1&&a.y>=1&&a.x<w-1&&a.y<h-1))return 0
    const p=length(a,b),r=length(b,c)
    if(p<Math.min(w,h)*.23||cross(a,b,c)<.58*p*r||p/r>4.7)return 0
    area+=a.x*b.y-a.y*b.x
  }
  return area>2*w*h*.14?area/2:0
}

// Fit the nearest sustained luminance step along a candidate paper edge.
// Text strokes can be stronger, so reject outliers before fitting each line.
function fit(a,b,{w,h,gray},outline){
  const len=length(a,b),dx=(b.x-a.x)/len,dy=(b.y-a.y)/len
  const pixel=(x,y)=>gray[clamp(Math.round(y),0,h-1)*w+clamp(Math.round(x),0,w-1)]
  const samples=[],reach=clamp(.045*Math.min(w,h),5,21)
  let contrast=0
  for(let s=0;s<48;s++){
    const t=.05+.9*s/47,x=a.x+t*dx*len,y=a.y+t*dy*len
    let best=11,dist=0
    // A soft shadow sometimes merges with a lower printed rule in the
    // outline mask. Search back toward the desk before rejecting the edge.
    for(let d=outline?-Math.ceil(reach):-7;d<=6;d++){
      const inside=pixel(x-dy*(d+2),y+dx*(d+2))
      const outside=pixel(x-dy*(d-2),y+dx*(d-2))
      const diff=inside-outside
      if((outline?Math.abs(diff):diff)<12||inside<85)continue
      const edge=diff+pixel(x-dy*(d+1),y+dx*(d+1))-pixel(x-dy*(d-1),y+dx*(d-1))
      const score=(outline?Math.abs(edge):edge)-3*Math.abs(d)
      if(score>best){best=score;dist=d}
    }
    if(best>11){
      samples.push({t,dist})
      // A printed frame or a large table can have four sharp edges too.
      // Require sustained contrast *beyond* a thin frame before cropping.
      const at=d=>pixel(x-dy*(dist+d),y+dx*(dist+d))
      const inside=Math.max(at(3),at(reach*.6),at(reach))
      if(inside-Math.max(at(-reach),at(-reach*1.8))>8)contrast++
    }
  }
  if(samples.length<30)return null
  const median=samples.map(s=>s.dist).sort((a,b)=>a-b)[samples.length>>1]
  let n=0,st=0,sd=0,stt=0,std=0
  for(const {t,dist} of samples)if(Math.abs(dist-median)<=3){
    n++;st+=t;sd+=dist;stt+=t*t;std+=t*dist
  }
  if(n<29)return null
  const slope=(n*std-st*sd)/(n*stt-st*st)
  const bias=(sd-slope*st)/n+.55
  return {x:a.x-dy*bias,y:a.y+dx*bias,dx:dx*len-dy*slope,dy:dy*len+dx*slope,contrast}
}
function intersect(a,b){
  const t=((b.x-a.x)*b.dy-(b.y-a.y)*b.dx)/(a.dx*b.dy-a.dy*b.dx)
  return {x:a.x+t*a.dx,y:a.y+t*a.dy}
}
function refine(q,info,outline){
  const edges=q.map((p,i)=>fit(p,q[(i+1)%4],info,outline))
  if(edges.includes(null)||edges.filter(edge=>edge.contrast>=22).length<3)return null
  const result=edges.map((line,i)=>intersect(edges[(i+3)%4],line))
  if(!checkQuad(result,info.w,info.h))return null
  let top=0
  for(let i=1;i<4;i++)if(result[i].y+result[(i+1)%4].y<result[top].y+result[(top+1)%4].y)top=i
  return result.slice(top).concat(result.slice(0,top))
}
async function findPaper(info,signal){
  const {w,h,hist,gray}=info
  const n=w*h,bright=quantile(hist,n*.92)
  if(Math.min(w,h)<70||bright<100||bright-quantile(hist,n*.03)<13)return null
  const queue=new Int32Array(n),mask=new Uint8Array(n)
  // The last pass separates light paper from a light desk by its outline.
  const thresholds=new Set([Math.max(60,split(hist)),Math.max(68,bright-44),-1])
  let bestArea=0,best=null
  for(const level of thresholds){
    await pause(0);check(signal)
    if(level>=0){
      for(let i=0;i<n;i++)mask[i]=gray[i]>level?1:0
    }else{
      mask.fill(0)
      for(let y=2;y<h-2;y++)for(let x=2,i=y*w+2;x<w-2;x++,i++){
        if(gray[i]>Math.max(70,bright-120)&&Math.abs(gray[i+2]-gray[i-2])+Math.abs(gray[i+w*2]-gray[i-w*2])<13)mask[i]=1
      }
      // Close short breaks in a shadowed edge. Borrow the flood queue for
      // the original mask so that a fourth preview buffer isn't needed.
      queue.set(mask)
      for(let y=3;y<h-3;y++)for(let x=3,i=y*w+3;x<w-3;x++,i++){
        mask[i]=queue[i]&&queue[i+3]&&queue[i-3]&&queue[i-3*w]&&queue[i+3*w]&&
          queue[i+2]&&queue[i-2]&&queue[i-2*w]&&queue[i+2*w]
      }
    }
    for(let start=0;start<n;start++){
      if(!mask[start])continue
      let used=1
      queue[0]=start;mask[start]=0
      for(let j=0;j<used;j++){
        const i=queue[j],x=i%w
        if(x&&mask[i-1]){mask[i-1]=0;queue[used++]=i-1}
        if(x<w-1&&mask[i+1]){mask[i+1]=0;queue[used++]=i+1}
        if(i>=w&&mask[i-w]){mask[i-w]=0;queue[used++]=i-w}
        if(i<n-w&&mask[i+w]){mask[i+w]=0;queue[used++]=i+w}
      }
      if(used<n*.065)continue
      const q=quadFromRegion(queue,used,w,h),area=checkQuad(q,w,h)
      if(!area||used<area*(level<0 ? .2 : .4))continue
      const candidate=refine(q,info,level<0)
      if(!candidate)continue
      if(best){
        // Two separate sheets should stay together, never discard one silently.
        const center=pts=>({x:pts.reduce((s,p)=>s+p.x,0)/4,y:pts.reduce((s,p)=>s+p.y,0)/4})
        if(length(center(candidate),center(best))>.55*Math.sqrt(Math.min(area,bestArea)))return null
      }
      if(area>bestArea){bestArea=area;best=candidate}
    }
  }
  return best
}

// Map the unit square back onto the paper with a projective transform.
// A failed transform never modifies the original canvas.
async function rectify(src,info,quad,signal){
  const [a,b,c,d]=quad.map(p=>({x:(p.x+.5)*src.width/info.w-.5,y:(p.y+.5)*src.height/info.h-.5}))
  const dx=b.x-c.x,dy=b.y-c.y,ex=d.x-c.x,ey=d.y-c.y
  const kx=a.x-b.x+c.x-d.x,ky=a.y-b.y+c.y-d.y,det=dx*ey-ex*dy
  const g=(kx*ey-ex*ky)/det,h=(dx*ky-kx*dy)/det
  if(!(Math.min(1+g,1+h,1+g+h)>.16))return null
  const ax=b.x*(1+g)-a.x,bx=d.x*(1+h)-a.x,ay=b.y*(1+g)-a.y,by=d.y*(1+h)-a.y
  const rawW=Math.max(length(a,b),length(d,c)),rawH=Math.max(length(a,d),length(b,c))
  const scale=Math.min(1,Math.sqrt(Math.min(MAX_PIXELS,src.width*src.height)/(rawW*rawH)))
  const w=Math.round(rawW*scale),height=Math.round(rawH*scale)
  const input=src.getContext('2d').getImageData(0,0,src.width,src.height).data
  const out=make(w,height),stride=src.width*4
  try{
    const ctx=out.getContext('2d'),strip=ctx.createImageData(w,32),data=strip.data
    let last=performance.now()
    for(let y0=0;y0<height;y0+=32){
      check(signal)
      for(let y=y0,j=0;y<Math.min(y0+32,height);y++){
        const v=(y+.5)/height
        for(let x=0;x<w;x++,j+=4){
          const u=(x+.5)/w,f=1/(g*u+h*v+1)
          const sx=(ax*u+bx*v+a.x)*f,sy=(ay*u+by*v+a.y)*f
          const ix=sx|0,iy=sy|0,p=iy*stride+4*ix
          const tx=sx-ix,ty=sy-iy,r=(1-tx)*(1-ty),s=tx*(1-ty),t=(1-tx)*ty,z=tx*ty
          for(let k=0;k<3;k++)data[j+k]=input[p+k]*r+input[p+k+4]*s+input[p+k+stride]*t+input[p+k+stride+4]*z
          data[j+3]=255
        }
      }
      ctx.putImageData(strip,0,y0)
      if(performance.now()-last>13){await pause(0);last=performance.now()}
    }
    check(signal)
    return out
  }catch(e){drop(out);throw e}
}

// Estimate the paper's local brightness from the upper percentile in each
// cell, smoothing across text and dark pictures to avoid bleaching the ink.
function background({w,h,gray,hist}){
  const white=quantile(hist,w*h*.94)
  if(white<86)return null
  const cols=Math.ceil(w/14),rows=Math.ceil(h/14)
  const grid=new Float32Array(cols*rows),freq=new Uint16Array(256)
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const l=Math.floor(x*w/cols),r=Math.floor((x+1)*w/cols)
    const top=Math.floor(y*h/rows),bot=Math.floor((y+1)*h/rows)
    freq.fill(0)
    for(let j=top;j<bot;j++)for(let i=l;i<r;i++)freq[gray[j*w+i]]++
    grid[y*cols+x]=Math.max(86,white*.47,quantile(freq,(r-l)*(bot-top)*.83))
  }
  const field=new Float32Array(grid.length)
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    let sum=0,peak=0
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const v=grid[clamp(y+dy,0,rows-1)*cols+clamp(x+dx,0,cols-1)]
      peak=Math.max(peak,v)
      sum+=v*(dx===0?2:1)*(dy===0?2:1)
    }
    field[y*cols+x]=Math.max(sum/16,peak-24)
  }
  return {cols,rows,field}
}
async function enhance(c,{cols,rows,field},signal){
  const ctx=c.getContext('2d'),w=c.width,h=c.height
  const lights=new Float32Array(cols+1)
  let last=performance.now()
  for(let y0=0;y0<h;y0+=48){
    check(signal)
    const strip=ctx.getImageData(0,y0,w,Math.min(h-y0,48)),data=strip.data
    for(let y=y0,i=0;y<y0+strip.height;y++){
      const gy=clamp((y+.5)*rows/h-.5,0,rows-1),j=gy|0,v=gy-j
      for(let k=0;k<cols;k++)lights[k]=field[j*cols+k]*(1-v)+field[Math.min(rows-1,j+1)*cols+k]*v
      lights[cols]=lights[cols-1]
      for(let x=0;x<w;x++,i+=4){
        const gx=Math.max(0,(x+.5)*cols/w-.5),k=gx|0
        const gain=278/(lights[k]+(gx-k)*(lights[k+1]-lights[k]))
        const r=data[i],g=data[i+1],b=data[i+2]
        const saturation=clamp((Math.max(r,g,b)-Math.min(r,g,b)-12)/24,0,1)
        const lift=(r*.299+g*.587+b*.114)*(1-saturation)*gain-14
        data[i]=r*saturation*gain+lift
        data[i+1]=g*saturation*gain+lift
        data[i+2]=b*saturation*gain+lift
      }
    }
    ctx.putImageData(strip,0,y0)
    if(performance.now()-last>13){await pause(0);last=performance.now()}
  }
  check(signal)
}

export async function processScan(canvas,opt={},signal){
  check(signal)
  const unchanged={canvas,cropped:false,enhanced:false}
  if(!opt.scanCrop&&!opt.scanClean)return unchanged
  if(canvas.width*canvas.height>MAX_PIXELS)return {...unchanged,notice:'照片过大，已保留原图。'}
  let out=null,cropped=false,enhanced=false
  const notes=[]
  try{
    const sample=preview(canvas)
    if(opt.scanCrop){
      const q=await findPaper(sample,signal)
      if(q)out=await rectify(canvas,sample,q,signal)
      cropped=!!out
      if(!cropped)notes.push('未识别出完整纸张，已保留全幅。')
    }
    if(opt.scanClean){
      const bg=background(out?preview(out):sample)
      if(bg){
        if(!out){
          out=make(canvas.width,canvas.height)
          out.getContext('2d').drawImage(canvas,0,0)
        }
        await enhance(out,bg,signal)
        enhanced=true
      }else notes.push('画面较暗，未增强文字。')
    }
    check(signal)
    return {canvas:out||canvas,cropped,enhanced,notice:notes.join('')}
  }catch(e){
    drop(out)
    check(signal)
    if(e?.name==='AbortError')throw e
    return {...unchanged,notice:'无法处理此页的扫描效果，已保留原图。'}
  }
}
