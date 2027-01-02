/* A generated document on a desk. No private photographs or network access. */
export function sheet(create,opts={}){
  const {w=960,h=1200,light=false,noise=true,shadow=true}=opts
  const c=create(w,h),ctx=c.getContext('2d')
  const corner=opts.corners||[[.18,.09],[.88,.18],[.74,.92],[.076,.76]]
  const p=corner.map(([x,y])=>[x*w,y*h])
  const g=ctx.createLinearGradient(0,h*.6,w,h*.3)
  g.addColorStop(0,light?'#b6b3af':'#4a3c32')
  g.addColorStop(1,light?'#d4d2ce':'#795942')
  ctx.fillStyle=g;ctx.fillRect(0,0,w,h)
  if(noise){
    ctx.strokeStyle='rgba(35,19,5,.18)'
    for(let i=0;i<h;i+=Math.max(3,h/180)){
      ctx.beginPath();ctx.moveTo(0,i);ctx.lineTo(w,i+Math.cos(i/40)*h*.075);ctx.stroke()
    }
  }
  // Place deterministic marks between the known corners.
  function lineAt(u,v){
    const m=p.map(([x,y])=>({x,y}))
    const mix=(a,b,k)=>({x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k})
    return mix(mix(m[0],m[1],u),mix(m[3],m[2],u),v)
  }
  function rect(x,y,width,height,color){
    ctx.fillStyle=color
    const a=[lineAt(x,y),lineAt(x+width,y),lineAt(x+width,y+height),lineAt(x,y+height)]
    ctx.beginPath()
    for(const {x,y} of a)ctx.lineTo(x,y)
    ctx.closePath();ctx.fill()
  }
  const paper=ctx.createLinearGradient(0,h*.26,w,h*.47)
  if(shadow){
    paper.addColorStop(0,'#b4b0a9')
    paper.addColorStop(.25,'#f4f1ec')
    paper.addColorStop(.54,'#f7f4f2')
    paper.addColorStop(.85,'#9f9c94')
    paper.addColorStop(1,'#bdbbad')
  }else{
    paper.addColorStop(0,'#f5f4f2');paper.addColorStop(1,'#f1eeeb')
  }
  ctx.save()
  ctx.shadowColor='rgba(45,22,0,.34)';ctx.shadowBlur=Math.max(w,h)*.016
  ctx.shadowOffsetX=w*.007;ctx.shadowOffsetY=h*.01
  rect(0,0,1,1,paper)
  ctx.restore()
  rect(.08,.085,.82,.032,'#184f9e')
  rect(.08,.18,.55,.013,'#212225')
  for(let i=0;i<19;i++){
    const r=.26+i*.029
    rect(.08,r,.012,.009,'#343141')
    for(let a=.12;a<.86-(i%5)*.028;a+=.092)rect(a,r,.080,.007,'#292523')
  }
  rect(.08,.87,.82,.012,'#214332')
  rect(.75,.81,.135,.06,'#ba2621')
  return c
}
