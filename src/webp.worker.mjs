import factory from '@jsquash/webp/codec/enc/webp_enc.js'
import { defaultOptions } from '@jsquash/webp/meta.js'
self.onmessage=async ({data:{img,wasm,quality}})=>{
  try {
    const m=await factory({wasmBinary:wasm})
    const b=m.encode(img.data,img.width,img.height,{...defaultOptions,quality})
    if(!b?.length) throw Error()
    self.postMessage({out:{bytes:b}},[b.buffer])
  } catch { self.postMessage({error:'无法生成 WebP，请切换到 JPG 或 PNG。'}) }
}
