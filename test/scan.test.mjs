import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas} from '@napi-rs/canvas'
import {writeFileSync,mkdirSync} from 'node:fs'
import {processScan} from '../src/scan.mjs'
import {sheet} from './scan-sample.mjs'

const create=(w,h)=>createCanvas(w,h)
globalThis.document={createElement:()=>create(1,1)}
const save=(canvas,name)=>{
  if(!process.env.PAPERBOAT_SCAN_QA)return
  mkdirSync('build/scan-qa',{recursive:true})
  writeFileSync('build/scan-qa/'+name+'.png',canvas.toBuffer('image/png'))
}
const sample=(c,x,y)=>c.getContext('2d').getImageData(Math.floor(x*c.width),Math.floor(y*c.height),1,1).data
const pixels=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data
const opts={scanCrop:true,scanClean:true}

test('不启用扫描时不分配新画布',async()=>{
  const c=sheet(create)
  assert.equal((await processScan(c,{})).canvas,c)
})

for(const [label,options] of [
  ['shadow',{}],
  ['light',{light:true,shadow:false}],
  ['light-shadow',{light:true,shadow:true,w:510,h:510}],
  ['tilt',{corners:[[.32,.02],[.935,.24],[.67,.955],[.04,.7]]}],
  ['landscape',{w:1550,h:1070,corners:[[.08,.23],[.85,.08],[.91,.77],[.19,.93]]}],
  ['perspective',{corners:[[.235,.18],[.77,.125],[.91,.86],[.06,.94]]}],
  ['phone',{w:1740,h:2380}]
]){
  test('完整纸张 '+label+' 可纠偏并保留印章',async()=>{
    const c=sheet(create,options)
    const before=pixels(c)
    if(label==='shadow'||label==='tilt')save(c,label+'-input')
    const out=await processScan(c,opts)
    if(label!=='phone')save(out.canvas,label+'-output')
    assert.equal(out.cropped,true,label+': '+out.notice)
    assert.equal(out.enhanced,true)
    assert.notEqual(out.canvas,c)
    assert.equal(Buffer.from(before).compare(Buffer.from(pixels(c))),0)
    assert.ok(out.canvas.width*out.canvas.height<c.width*c.height*.86)
    assert.ok(out.canvas.width>c.width*.45&&out.canvas.height>c.height*.45)
    // The heading is approximately horizontal after perspective correction.
    const offsets=[]
    for(const x of [.18,.5,.79]){
      let j=0
      for(;j<120;j++){
        const [r,g,b]=sample(out.canvas,x,j/500)
        if(b-r>65&&b-g>25)break
      }
      assert.ok(j<120,'blue heading did not survive')
      offsets.push(j)
    }
    assert.ok(Math.max(...offsets)-Math.min(...offsets)<15,'heading slope')
    for(const x of [.1,.35,.58,.85]){
      const [r,g,b]=sample(out.canvas,x,.045)
      assert.ok(Math.min(r,g,b)>225,'paper remains dark')
    }
    const data=pixels(out.canvas)
    let red=0
    for(let i=0;i<data.length;i+=16)if(data[i]>data[i+1]+90&&data[i]>data[i+2]+90)red++
    assert.ok(red>out.canvas.width*out.canvas.height*.0003,'red stamp missing')
  })
}

test('自动裁边与亮度调整可以独立启用',async()=>{
  const src=sheet(create)
  const a=await processScan(src,{scanCrop:true})
  assert.ok(a.cropped&&!a.enhanced)
  const b=await processScan(src,{scanClean:true})
  assert.ok(!b.cropped&&b.enhanced)
  assert.equal(b.canvas.width,src.width)
  assert.equal(b.canvas.height,src.height)
  assert.ok(sample(b.canvas,.72,.21)[1]>sample(src,.72,.21)[1]+30)
})
test('缺角、全幅、空白、文字页不会误切',async()=>{
  const clipped=sheet(create,{corners:[[-.22,.045],[.82,.135],[.93,.79],[.17,.99]]})
  const dark=create(630,420),blank=create(800,1000),text=create(920,1024)
  const ctx=text.getContext('2d')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,text.width,text.height)
  ctx.fillStyle='#222'
  for(let y=70;y<900;y+=36)ctx.fillRect(67,y,Math.round(730-70*Math.sin(y*.135)),13)
  blank.getContext('2d').fillStyle='#f1f1f1'
  blank.getContext('2d').fillRect(0,0,800,1000)
  for(const c of [clipped,dark,blank,text]){
    const out=await processScan(c,{scanCrop:true})
    assert.equal(out.cropped,false)
    assert.equal(out.canvas,c)
    assert.match(out.notice,/保留全幅/)
  }
  const full=await processScan(text,opts)
  assert.equal(full.cropped,false)
  assert.equal(full.enhanced,true)
  assert.notEqual(full.canvas,text)
})
test('边缘不足的小图和超出扫描预算的图片回退',async()=>{
  const tiny=create(15,15),large=create(2280,2350)
  for(const c of [tiny,large]){
    const out=await processScan(c,{scanCrop:true})
    assert.equal(out.canvas,c)
    assert.ok(out.notice.includes('保留'))
  }
})
test('白纸上带文字的矩形表格和边框不是纸边',async()=>{
  const c=create(780,1030),x=c.getContext('2d')
  for(const width of [2,6,20,38]){
    x.fillStyle='#fff';x.fillRect(0,0,780,1030)
    x.fillStyle='#222';x.fillRect(77,45,130,21)
    x.strokeStyle='#252423';x.lineWidth=width;x.strokeRect(55,170,670,713)
    x.fillStyle='#333'
    for(let y=265;y<722;y+=50)x.fillRect(112,y,460,12)
    assert.equal((await processScan(c,{scanCrop:true})).canvas,c)
  }
})
test('同一照片内两张纸都保留',async()=>{
  const c=create(1280,980),x=c.getContext('2d')
  x.fillStyle='#352b22';x.fillRect(0,0,1280,980)
  x.fillStyle='#eeeeea';x.fillRect(50,105,535,760);x.fillRect(651,77,575,825)
  const out=await processScan(c,{scanCrop:true})
  assert.equal(out.cropped,false)
  assert.equal(out.canvas,c)
})
test('启动前和进行中均可取消，不释放原图',async()=>{
  const c=sheet(create,{w:1536,h:2048})
  const first=new AbortController()
  first.abort()
  await assert.rejects(processScan(c,opts,first.signal),{name:'AbortError'})
  const running=new AbortController()
  setTimeout(()=>running.abort(),7)
  await assert.rejects(processScan(c,opts,running.signal),{name:'AbortError'})
  assert.equal(c.width,1536)
  assert.equal(c.height,2048)
})
