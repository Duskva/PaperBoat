import {tools} from './core.mjs'
import {nativeAndroid,nativeMac} from './resources.mjs'

const key='paperboat.history.v1'
const valid=r=>tools.some(t=>t.id===r?.id)&&[r.time,r.size,r.count].every(n=>Number.isSafeInteger(n)&&n>0)
export const historyState={enabled:false,records:[],temporary:nativeMac}
try{
  const data=nativeAndroid?PaperBoat.historyGet?.():nativeMac?null:localStorage.getItem(key)
  if(data){
    const records=JSON.parse(data)
    if(Array.isArray(records)){
      historyState.enabled=true
      historyState.records=records.filter(valid).slice(0,20)
    }
  }
}catch{historyState.temporary=true}
export function storeHistory(enable,records=[]){
  historyState.enabled=enable
  historyState.records=enable?records.slice(0,20):[]
  const data=enable?JSON.stringify(historyState.records):''
  try{
    if(nativeAndroid)PaperBoat.historySet(data)
    else if(!nativeMac){
      if(enable)localStorage.setItem(key,data)
      else localStorage.removeItem(key)
    }
  }catch{historyState.temporary=true}
}
export function recordJob(id,results){
  if(!historyState.enabled||!results.length)return
  const size=results.reduce((s,r)=>s+r.blob.size,0)
  storeHistory(true,[{id,time:Date.now(),size,count:results.length},...historyState.records])
}
