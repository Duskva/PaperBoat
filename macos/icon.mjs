import {createCanvas} from '@napi-rs/canvas'
import {writeFileSync as write,mkdirSync} from 'node:fs'

mkdirSync('build',{recursive:true})
function draw(px){
  const c=createCanvas(px,px)
  const g=c.getContext('2d')
  g.scale(px/1024,px/1024)
  const grad=(x,y,w,h,colors)=>{
    const ramp=g.createLinearGradient(x,y,w,h)
    colors.forEach((color,i)=>ramp.addColorStop(i/(colors.length-1),color))
    return ramp
  }
  const polygon=(fill,points)=>{
    g.beginPath()
    for(const [i,[x,y]] of points.entries()) i?g.lineTo(x,y):g.moveTo(x,y)
    g.closePath()
    g.fillStyle=fill
    g.fill()
  }
  g.beginPath()
  g.roundRect(84,84,856,856,195)
  g.fillStyle=grad(150,65,840,960,['#1bd4ac','#00ab91','#00685d'])
  g.save()
  g.shadowColor='rgba(0,38,46,.26)'
  g.shadowBlur=px*.031
  g.shadowOffsetY=px*.02
  g.fill()
  g.restore()
  g.clip()
  g.strokeStyle=grad(100,85,840,930,['#ffffff67','#ffffff12','#001e1c33'])
  g.lineWidth=11
  g.stroke()
  const left=[191,440],right=[833,399],fold=[503,552],tip=[502,246],baseL=[338,740],baseR=[672,740]
  g.save()
  g.shadowColor='#00514869'
  g.shadowBlur=px*.043
  g.shadowOffsetY=px*.026
  polygon('#007a63',[left,[336,493],tip,[646,479],right,baseR,baseL])
  g.restore()
  polygon(grad(460,295,440,598,['#fff','#cef9eb','#88efd8']),[tip,[315,526],[679,544]])
  polygon(grad(544,242,591,525,['#d0fff2','#72d7c1']),[tip,fold,[674,529]])
  polygon(grad(236,428,357,719,['#fff','#eefffb']),[left,fold,right,baseR,baseL])
  polygon(grad(551,489,541,718,['#90f0d7','#25c79e']),[fold,right,baseL])
  polygon(grad(525,549,644,788,['#fbfffd','#b4ffe8']),[baseL,right,baseR])
  return c.toBuffer('image/png')
}
const cache=new Map()
const u32=value=>{const b=Buffer.alloc(4);b.writeUInt32BE(value);return b}
const block=(name,body)=>Buffer.concat([Buffer.from(name,'ascii'),u32(8+body.length),body])
const entries=Object.entries({icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,ic10:1024,ic11:32,ic12:64,ic13:256,ic14:512})
  .map(([key,px])=>{
    if(!cache.has(px))cache.set(px,draw(px))
    return block(key,cache.get(px))
  })
write('build/PaperBoat.icns',block('icns',Buffer.concat(entries)))
write('build/icon.png',cache.get(256))
