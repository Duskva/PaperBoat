import {tableWorkbook} from './table-xlsx.mjs'

// Keep XML serialization and ZIP compression cancellable on small devices.
self.onmessage=({data:{sheets,numbers}})=>{
  try{postMessage({out:{blob:tableWorkbook(sheets,{numbers})}})}
  catch(e){postMessage({error:e.message||'写入 Excel 失败，请减少导出的页数。'})}
}
