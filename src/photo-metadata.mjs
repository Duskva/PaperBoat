// Read only enough of common image headers to request a smaller bitmap before
// creating any canvas. A missing/unknown header is left to the system decoder.
export const MAX_SOURCE_PIXELS=80000000

function rotatedExif(view, tiff, end) {
  if (tiff + 8 > end) return false
  const little = view.getUint16(tiff) === 0x4949
  if (!little && view.getUint16(tiff) !== 0x4d4d) return false
  if (view.getUint16(tiff + 2, little) !== 42) return false
  const ifd = tiff + view.getUint32(tiff + 4, little)
  if (ifd + 2 > end) return false
  const entries = view.getUint16(ifd, little)
  for (let i=0, at=ifd+2; i<entries && at+12<=end; ++i, at+=12) {
    if (view.getUint16(at,little) !== 0x112 ||
        view.getUint16(at+2,little) !== 3 || view.getUint32(at+4,little) !== 1) continue
    const orientation = view.getUint16(at+8,little)
    return orientation >= 5 && orientation <= 8
  }
  return false
}

function jpegSize(v) {
  let at = 2, swap = false
  while (at+4<=v.byteLength) {
    if (v.getUint8(at++)!==0xff) break
    while (at<v.byteLength && v.getUint8(at)===0xff) ++at
    if (at+3>v.byteLength) break
    const tag=v.getUint8(at++)
    if (tag===0xda || tag===0xd9) break
    if (tag===1 || (tag>=0xd0 && tag<=0xd7)) continue
    const len=v.getUint16(at), end=at+len
    if (len<2 || end>v.byteLength) break
    if (tag===0xe1 && len>=16 && v.getUint32(at+2)===0x45786966 && !v.getUint16(at+6)) {
      swap=rotatedExif(v,at+8,end)
    }
    if (tag>=0xc0 && tag<=0xcf && tag!==0xc4 && tag!==0xc8 && tag!==0xcc && len>=8) {
      const h=v.getUint16(at+3), w=v.getUint16(at+5)
      return swap ? [h,w] : [w,h]
    }
    at=end
  }
}

export async function photoSize(file) {
  const view = new DataView(await file.slice(0,256*1024).arrayBuffer())
  if (view.byteLength<24) return
  if (view.getUint16(0)===0xffd8) return jpegSize(view)
  if(view.getUint32(0)===0x47494638 && [0x3761,0x3961].includes(view.getUint16(4))){
    return [view.getUint16(6,true),view.getUint16(8,true)]
  }
  if(view.getUint16(0)===0x424d && view.byteLength>=26){
    const dib=view.getUint32(14,true)
    if(dib===12)return [view.getUint16(18,true),view.getUint16(20,true)]
    // A negative DIB height denotes a top-down bitmap.
    if(dib>=40)return [view.getInt32(18,true),Math.abs(view.getInt32(22,true))]
  }
  if (view.getUint32(0)===0x89504e47 && view.getUint32(4)===0x0d0a1a0a &&
      view.getUint32(12)===0x49484452) {
    const w=view.getUint32(16), h=view.getUint32(20)
    // A rotation cannot make an oversized image fit the source pixel limit.
    if(w*h>MAX_SOURCE_PIXELS)return [w,h]
    // EXIF in PNG may rotate the image. Let <img> provide its display size
    // when metadata precedes the pixel data.
    for (let at=8; at+8<=view.byteLength; at+=12+view.getUint32(at)) {
      const chunk=view.getUint32(at+4)
      if (chunk===0x65584966) return
      if (chunk===0x49444154) return [w,h]
    }
  }
  if (view.getUint32(0)===0x52494646 && view.getUint32(8)===0x57454250 && view.byteLength>=30) {
    const v=view.getUint32(12)
    if (v===0x56503858) {
      const u24=o=>view.getUint16(o,true)+view.getUint8(o+2)*65536
      const w=1+u24(24),h=1+u24(27)
      if(!(view.getUint8(20)&8)||w*h>MAX_SOURCE_PIXELS)return [w,h]
    }
    if (v===0x56503820) return [view.getUint16(26,true)&0x3fff, view.getUint16(28,true)&0x3fff]
    if (v===0x5650384c) {
      const s=view.getUint32(21,true)
      return [1+(s&0x3fff),1+((s>>>14)&0x3fff)]
    }
  }
}
