// Deterministic photo-like JPEG, independent of the network, fonts and user files.
import {mkdirSync,writeFileSync as write} from 'node:fs'
import {createCanvas} from '@napi-rs/canvas'
import {PDFDocument,PDFName,rgb,StandardFonts} from 'pdf-lib'

export function mountainJPEG(){
  const w=2400,h=1600,lake=1030
  const c=createCanvas(w,h),ctx=c.getContext('2d')
  let seed=32041
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const grid=Float32Array.from({length:65536},rand)
  function noise(x,y){
    const i=Math.floor(x),j=Math.floor(y),p=(j*256+i)&65535
    let a=x-i,b=y-j
    a=a*a*(3-2*a);b=b*b*(3-2*b)
    return (grid[p]*(1-a)+grid[(p+1)&65535]*a)*(1-b)
      +(grid[(p+256)&65535]*(1-a)+grid[(p+257)&65535]*a)*b
  }
  const waves=(x,y)=>noise(x,y)*.48+noise(x*2.1,y*2.1)*.27+noise(x*4.2,y*4.2)*.15+noise(x*9,y*9)*.10
  const surface=ctx.createImageData(w,h),data=surface.data
  const colors=[[109,158,188],[255,198,141],[144,120,132],[83,96,114],[36,69,79],[14,45,53]]
  for(let x=0;x<w;x++){
    let top=0
    for(let n=0;n<5;n++){
      const ridge=waves(x/(160+n*44),12*n)
      const dip=Math.sin(x/426+n*.82)
      const bottom=n===4?lake:Math.floor(545+146*n-(ridge-.5)*(700-110*n)+dip*(150-15*n))
      const left=colors[n],right=colors[n+1]
      for(let y=top;y<bottom;y++){
        const z=(y*w+x)*4
        const t=n?(y-top)/(bottom-top)*.25+.48:y/850
        const light=Math.exp(-((x-1700)**2+(y-396)**2)/128000)
        const f=n?waves(x/30+y*.015,y/130):waves(x/390,y/66)
        const glow=n?light*55:light*160+(f-.5)*62+Math.max(0,55-Math.hypot(x-1700,y-396))*11
        const grain=(rand()-.5)*4+(n?(f-.5)*(36-4*n):0)
        for(let k=0;k<3;k++)data[z+k]=left[k]*(1-t)+right[k]*t+grain+glow*(1-k*.19)
        data[z+3]=255
      }
      top=Math.max(top,bottom)
    }
  }
  for(let y=lake;y<h;y++){
    const t=(y-lake)/(h-lake)
    for(let x=0;x<w;x++){
      const n=waves(x/106,y/(1.7+2*t))
      const dy=Math.round((n-.5)*(82+190*t))
      const j=Math.max(0,Math.min(lake-1,lake-(y-lake)+dy))
      const z=(y*w+x)*4,src=(j*w+x)*4
      for(let k=0;k<3;k++)data[z+k]=data[src+k]*.69+(n-.25)*29+6+k*9
      data[z+3]=255
    }
  }
  ctx.putImageData(surface,0,0)
  ctx.fillStyle='#192f39'
  for(let i=0;i<1650;i++){
    const x=rand()**1.6*640
    const y=1500-x*.12+rand()*120
    const height=(690-x)*(rand()*.86+.14)
    ctx.fillRect(x-2,y-height,4,height+200)
    for(let j=0;j<20;j++){
      const b=y-height+j*.049*height,r=(j+3)*.008*height*(.7+rand()*.6)
      ctx.beginPath();ctx.moveTo(x,b);ctx.lineTo(x-r,b+height*.12)
      ctx.lineTo(x,b+height*.085);ctx.lineTo(x+r,b+height*.12);ctx.fill()
    }
  }
  // The synthetic RGB raster is already sRGB. Omit the encoder's optional
  // profile in this fixture to exercise ordinary PDF DeviceRGB images.
  const jpeg=c.toBuffer('image/jpeg',94)
  let pos=2
  while(jpeg[pos]===255&&jpeg[pos+1]>=0xe0&&jpeg[pos+1]<=0xef){
    const next=pos+2+jpeg.readUInt16BE(pos+2)
    if(jpeg[pos+1]===0xe2&&jpeg.toString('ascii',pos+4,pos+15)==='ICC_PROFILE'){
      return Buffer.concat([jpeg.subarray(0,pos),jpeg.subarray(next)])
    }
    pos=next
  }
  return jpeg
}

export async function photoSample(){
  const doc=await PDFDocument.create()
  doc.setTitle('PaperBoat / Alpine Lake')
  doc.setCreator('PaperBoat')
  const date=new Date('2026-01-01T00:00:00Z')
  doc.setCreationDate(date);doc.setModificationDate(date)
  const font=await doc.embedFont(StandardFonts.Helvetica)
  const bold=await doc.embedFont(StandardFonts.HelveticaBold)
  const scene=await doc.embedJpg(mountainJPEG())
  const page=doc.addPage([600,720]),detail=doc.addPage([720,480])
  const ink=rgb(.07,.19,.22),green=rgb(.02,.44,.37)
  const label=(p,text,x,y,size=13,color=ink,face=font)=>p.drawText(text,{x,y,size,color,font:face})
  const link=(p,destination,x,y,w)=>{
    const annotation=doc.context.obj({Type:'Annot',Subtype:'Link',Rect:[x,y-5,x+w,y+16],Border:[0,0,0],Dest:[destination.ref,'Fit']})
    p.node.set(PDFName.of('Annots'),doc.context.obj([doc.context.register(annotation)]))
  }
  label(page,'PAPERBOAT     /     LOCAL PDF TEST                                      01    /    02',40,670,12,green,bold)
  label(page,'Alpine Lake',40,594,44,ink,bold)
  page.drawImage(scene,{x:40,y:218,width:520,height:520*2/3})
  label(page,'Sunset over the water',40,178,20,ink,bold)
  label(page,'Synthetic landscape   /   JPEG   /   2400 x 1600 pixels',40,146,14)
  label(page,'Search for Alpine Lake after compression to check that text remains selectable.',40,108,12)
  label(page,'View the elevation profile  >',40,50,15,green,bold)
  link(page,detail,40,50,205)
  label(detail,'PAPERBOAT     /     LOCAL PDF TEST                                                                   02    /    02',40,432,12,green,bold)
  label(detail,'Elevation profile',40,365,36,ink,bold)
  const values=[.12,.22,.29,.48,.37,.52,.85,.68,.64,.5,.28,.3,.22]
  const point=i=>({x:43+52*i,y:128+230*values[i]})
  for(let i=0;i<5;i++)detail.drawLine({start:{x:43,y:128+46*i},end:{x:667,y:128+46*i},thickness:.6,color:rgb(.8,.85,.88)})
  values.forEach((_,i)=>{
    if(i)detail.drawLine({start:point(i-1),end:point(i),thickness:3,color:green})
    detail.drawCircle({...point(i),size:4.5,color:ink})
  })
  label(detail,'The chart uses vector lines and circles. Zoom in to check the edges.',40,89)
  label(detail,'<  Return to Alpine Lake',40,40,15,green,bold)
  link(detail,page,40,40,185)
  return doc.save({useObjectStreams:false})
}

if(process.argv[1]?.endsWith('pdf-compress-sample.mjs')){
  const dir='build/compression-qa'
  mkdirSync(dir,{recursive:true})
  const sample=await photoSample()
  write(dir+'/photo-text.pdf',sample)
  console.log('photo-text.pdf',sample.byteLength,'bytes')
}
