import {check,imageSize} from './core.mjs'

const invalid=()=>{throw Error('PDF 内含不完整的图片，请检查原文件。')}
export function ordinaryJPEG(bytes,w,h){
  // PDF DCT dimensions and orientation come from the object dictionary.
  // Avoid decoder-specific EXIF transforms and alternate color profiles.
  if(bytes[0]!==255||bytes[1]!==216)invalid()
  let end=bytes.length
  while(end>2&&bytes[end-1]<=32)end--
  if(bytes[end-2]!==255||bytes[end-1]!==217)invalid()
  let frame=false
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  for(let i=2;i+3<end;){
    if(bytes[i++]!==255)invalid()
    while(bytes[i]===255)i++
    const code=bytes[i++]
    if(code===0xda)return frame
    if(code===0xe1||code===0xe2||code===0xee)return false
    const length=v.getUint16(i)
    if(length<2||i+length>end)invalid()
    if(code===0xc0||code===0xc1||code===0xc2){
      if(length<8||v.getUint16(i+3)!==h||v.getUint16(i+5)!==w)invalid()
      if(bytes[i+2]!==8||bytes[i+7]!==3)return false
      frame=true
    }
    i+=length
  }
  invalid()
}

async function drawJPEG(ctx,bytes,w,h,signal){
  const blob=new Blob([bytes],{type:'image/jpeg'})
  let img,url
  try{
    if(typeof createImageBitmap==='function'){
      try{img=await createImageBitmap(blob,{resizeWidth:w,resizeHeight:h,resizeQuality:'high'})}
      catch{/* System JPEG decoder on older browsers. */}
    }
    check(signal)
    if(!img){
      if(typeof Image==='undefined')invalid()
      img=new Image()
      img.src=url=URL.createObjectURL(blob)
      try{await img.decode()}catch{invalid()}
      check(signal)
    }
    ctx.drawImage(img,0,0,w,h)
  }finally{
    img?.close?.()
    if(url)URL.revokeObjectURL(url)
  }
}

// Convert RGB rows in bounded strips. Even a 16 MP RGB input does not need
// a full-size 48 MB decoded buffer plus a 64 MB canvas.
function drawFlate(ctx,bytes,width,height,w,h,inflate){
  const rows=Math.min(96,height)
  const surface=makeCanvas(width,rows)
  try{
    const strip=surface.getContext('2d',{alpha:false})
    if(!strip)return false
    const buffer=strip.createImageData(width,rows)
    const rgba=buffer.data
    let i=0,y=0
    const colors=new Set()
    const flush=lines=>{
      strip.putImageData(buffer,0,0)
      const start=Math.round(y*h/height),end=Math.round((y+lines)*h/height)
      if(end>start)ctx.drawImage(surface,0,0,width,lines,0,start,w,end-start)
      y+=lines;i=0
    }
    const expected=width*height*3
    const n=inflate(bytes,expected,block=>{
      for(let j=0;j<block.length;j++){
        const c=block[j]
        rgba[i++]=c
        if((i&3)===3){
          if(colors.size<256&&(i&31)===3)colors.add((rgba[i-3]>>3)*1024+(rgba[i-2]>>3)*32+(c>>3))
          rgba[i++]=255
          if(i===rgba.length)flush(rows)
        }
      }
    })
    if(n!==expected)invalid()
    if(i)flush(height-y)
    // Flat-color diagrams, text and masks are poor JPEG candidates.
    return colors.size>=128
  }finally{surface.width=surface.height=1}
}

function makeCanvas(w,h){
  if(typeof document==='undefined')return new OffscreenCanvas(w,h)
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  return c
}

export async function recompress(input,format,width,height,mode,signal,inflate){
  const jpeg=format==='DCTDecode'
  const small=mode==='small',quality=small ? .63 : .82
  const [w,h]=imageSize(width,height,small?1280:2048)
  const canvas=makeCanvas(w,h)
  try{
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
    if(!ctx)return {unavailable:true}
    ctx.fillStyle='#05ae3a';ctx.fillRect(0,0,1,1)
    if(Math.abs(ctx.getImageData(0,0,1,1).data[1]-174)>5)return {unavailable:true}
    ctx.imageSmoothingEnabled=true
    ctx.imageSmoothingQuality='high'
    if(jpeg)await drawJPEG(ctx,input,w,h,signal)
    else if(!drawFlate(ctx,input,width,height,w,h,inflate))return
    check(signal)
    const blob=canvas.convertToBlob?
      await canvas.convertToBlob({type:'image/jpeg',quality}):
      await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality))
    check(signal)
    if(!blob||blob.type!=='image/jpeg'||!blob.size)return {unavailable:true}
    if(blob.size>=input.length)return
    const bytes=new Uint8Array(await blob.arrayBuffer())
    if(bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return {unavailable:true}
    return {bytes,w,h}
  }finally{canvas.width=canvas.height=1}
}
