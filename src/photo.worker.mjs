/* libheif-js is prepended by the packager and runs only in this worker. */
function readPixels(frame,width,height,alpha) {
  const {width:w,height:h,data,stride}=frame
  const pixels=new Uint8ClampedArray(width*height*4)
  if(w===width && h===height) {
    for(let y=0;y<h;++y)pixels.set(data.subarray(y*stride,y*stride+w*4),y*w*4)
    return pixels
  }
  // A box filter on the decoder's own rows avoids a second full resolution
  // RGBA buffer. Weight translucent pixels by coverage to preserve edges.
  const dx=w/width,dy=h/height
  let out=0
  for(let y=0;y<height;++y) {
    const top=y*dy,bottom=Math.min(h,(y+1)*dy)
    for(let x=0;x<width;++x) {
      const left=x*dx,right=Math.min(w,(x+1)*dx)
      let red=0,green=0,blue=0,a=0
      for(let j=Math.floor(top);j<bottom;++j) {
        const vy=Math.min(j+1,bottom)-Math.max(j,top)
        for(let i=Math.floor(left);i<right;++i) {
          const k=j*stride+i*4
          const weight=vy*(Math.min(i+1,right)-Math.max(i,left))*(alpha?data[k+3]:255)
          a+=weight
          red+=weight*data[k];green+=weight*data[k+1];blue+=weight*data[k+2]
        }
      }
      const div=a||1
      pixels[out++]=red/div;pixels[out++]=green/div;pixels[out++]=blue/div
      pixels[out++]=a/(dx*dy)
    }
  }
  return pixels
}
self.onmessage = async ({data:{bytes,edge=0,pixelLimit=16000000}})=>{
  try{
    const api=typeof libheif==='function'?await libheif():libheif
    const decoder=new api.HeifDecoder()
    const frames=decoder.decode(bytes)
    if(!frames?.length) throw Error()
    const f=frames.find(item=>item.is_primary?.()) || frames[0]
    const w=f.get_width(), h=f.get_height()
    if(!w||!h||w*h>56000000) {self.postMessage({error:'照片分辨率太高，请先缩小照片。'});return}
    const k=Math.min(1,(edge||8192)/Math.max(w,h),Math.sqrt(pixelLimit/(w*h)))
    let width=Math.max(1,Math.round(w*k)),height=Math.max(1,Math.round(h*k))
    if(width*height>pixelLimit){
      if(width>=height)width=Math.max(1,Math.floor(pixelLimit/height))
      else height=Math.max(1,Math.floor(pixelLimit/width))
    }
    const decoded=await api.heif_js_decode_image2(f.handle,api.heif_colorspace.heif_colorspace_RGB,api.heif_chroma.heif_chroma_interleaved_RGBA)
    if(!decoded||decoded.code)throw Error()
    let rgba
    try {
      const plane=decoded.channels.find(item=>item.id===api.heif_channel.heif_channel_interleaved)
      if(!plane || plane.width!==w || plane.height!==h || plane.stride<w*4 || plane.data.length<(h-1)*plane.stride+w*4)throw Error()
      rgba=readPixels(plane,width,height,f.has_alpha_channel())
    } finally {api.heif_image_release(decoded.image)}
    self.postMessage({out:{rgba,w,h,width,height}},[rgba.buffer])
  }catch{ self.postMessage({error:'无法读取此 HEIC 图片，请在相册中另存为 JPG。'}) }
}
