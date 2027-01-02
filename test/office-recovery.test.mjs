/** Exercise faults deterministically without starting a real hung engine. */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {createOfficeSession} from '../src/office-session.mjs'

const script=gzipSync('/* stub worker */').toString('base64')
const fontPack=Buffer.from('fonts').toString('base64')
function setup(t,actions) {
  const posts=[],starts=[],ends=[],reads=[]
  const ctrl=new AbortController()
  const originalWorker=globalThis.Worker, originalDocument=globalThis.document
  globalThis.document={getElementById:id=>({textContent:id==='data-office'?script:fontPack})}
  globalThis.Worker=class {
    constructor() {starts.push(1);this.id=starts.length}
    terminate(){ends.push(this.id)}
    postMessage(data,transfer){
      const copy=structuredClone(data,{transfer})
      const {name,fontsZip,bytes}=copy
      posts.push({worker:this.id,name,fonts:fontsZip?.length||0,body:bytes[0]})
      const action=actions.shift()
      queueMicrotask(()=>{
        if(action==='hang')return
        if(action==='crash')return this.onerror?.({preventDefault(){}})
        if(action==='badmessage')return this.onmessageerror?.({})
        if(action==='badfile')return this.onmessage?.({data:{error:'文档异常'}})
        if(action==='abort')return ctrl.abort()
        this.onmessage?.({data:{out:{pages:1,bytes}}})
      })
    }
  }
  t.after(()=>{
    if(originalWorker===undefined)delete globalThis.Worker
    else globalThis.Worker=originalWorker
    if(originalDocument===undefined)delete globalThis.document
    else globalThis.document=originalDocument
  })
  const file=n=>({name:n+'.pptx',size:1,arrayBuffer:async()=>{
    reads.push(n)
    return new Uint8Array([n]).buffer
  }})
  const session=createOfficeSession(ctrl.signal)
  t.after(()=>session.close())
  const run=n=>session.convert(file(n),{})
  return {session,ctrl,starts,posts,ends,reads,file,run}
}

test('同一批首次坏文件不重试，后续正常文件共用 worker 和字体包',async t=>{
  const {session,starts,posts,ends,run}=setup(t,['badfile','good','good'])
  assert.equal(starts.length,0)
  const result=await Promise.allSettled([run(1),run(2),run(3)])
  assert.match(result[0].reason.message,/文档异常/)
  assert.deepEqual(result.slice(1).map(p=>p.value.bytes[0]),[2,3])
  assert.deepEqual(posts.map(p=>p.fonts),[5,0,0])
  assert.equal(starts.length,1)
  session.close()
  session.close()
  assert.deepEqual(ends,[1])
  await assert.rejects(run(4),{name:'AbortError'})
})

test('崩溃后重读已转移的数据，只重试当前文件，后续任务继续复用',async t=>{
  const {session,posts,ends,run,reads}=setup(t,['good','crash','good','good'])
  const result=await Promise.all([run(1),run(2),run(3)])
  assert.deepEqual(result.map(p=>p.bytes[0]),[1,2,3])
  assert.deepEqual(reads,[1,2,2,3])
  assert.deepEqual(posts.map(p=>[p.worker,p.body,p.fonts]),[[1,1,5],[1,2,0],[2,2,5],[2,3,0]])
  session.close()
  assert.deepEqual(ends,[1,2])
})

test('连续通信故障最多重试一次，新文件可以恢复',async t=>{
  const {posts,ends,run}=setup(t,['badmessage','crash','good'])
  await assert.rejects(run(4),/意外停止/)
  assert.equal(posts.length,2)
  assert.deepEqual(ends,[1,2])
  assert.equal((await run(5)).bytes[0],5)
  assert.equal(posts[2].fonts,5)
})

test('转换超时销毁 worker，最多重新启动一次',async t=>{
  const realTimeout=globalThis.setTimeout
  t.after(()=>{globalThis.setTimeout=realTimeout})
  globalThis.setTimeout=(cb,time,...args)=>realTimeout(cb,time===150000?4:time,...args)
  const {starts,posts,ends,run}=setup(t,['hang','hang'])
  await assert.rejects(run(1),/转换用时过长/)
  assert.equal(starts.length,2)
  assert.equal(posts.length,2)
  assert.deepEqual(ends,[1,2])
})

test('中断正在执行的转换和排队任务，无重试和残留 worker',async t=>{
  const {posts,ends,run}=setup(t,['abort','good'])
  const result=await Promise.allSettled([run(1),run(2)])
  assert.deepEqual(result.map(r=>r.reason.name),['AbortError','AbortError'])
  assert.equal(posts.length,1)
  assert.deepEqual(ends,[1])
})

test('转换前取消，不打开输入文件也不创建 worker',async t=>{
  const {ctrl,starts,reads,run}=setup(t,[])
  ctrl.abort()
  await assert.rejects(run(2),{name:'AbortError'})
  assert.equal(starts.length,0)
  assert.equal(reads.length,0)
})
