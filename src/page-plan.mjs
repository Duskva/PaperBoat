// Immutable page entries keep undo snapshots cheap even for long documents.
export class PagePlan {
  constructor(count){
    if(!Number.isInteger(count)||count<1||count>500)throw Error('请先提取需要的页，每次最多整理 500 页。')
    this.original=Array.from({length:count},(_,i)=>({page:i+1,turn:0}))
    this.pages=this.original
    this.chosen=new Set([0])
    this.past=[]
    this.future=[]
  }
  get changed(){
    return this.pages.length!==this.original.length||this.pages.some((p,i)=>p.page!==i+1||p.turn)
  }
  snapshot(){return {pages:this.pages,chosen:this.chosen}}
  select(i,add=false){
    if(!Number.isInteger(i)||!this.pages[i])return
    const set=new Set(add?this.chosen:[])
    if(set.has(i))set.delete(i)
    else set.add(i)
    this.chosen=set
  }
  can(action){
    const n=this.pages.length,k=this.chosen.size
    if(action==='undo')return !!this.past.length
    if(action==='redo')return !!this.future.length
    if(action==='reset')return this.changed
    if(action==='reverse')return n>1
    if(!k)return false
    if(action==='remove')return k<n
    if(action==='duplicate')return n+k<=500
    if(action==='before'||action==='after'){
      const d=action==='before'?-1:1
      return [...this.chosen].some(i=>this.pages[i+d]&&!this.chosen.has(i+d))
    }
    return true
  }
  edit(action,from,to){
    if(action==='undo'||action==='redo'){
      const [src,dst]=action==='undo'?[this.past,this.future]:[this.future,this.past]
      if(src.length){dst.push(this.snapshot());Object.assign(this,src.pop())}
      return
    }
    if(action!=='move'&&!this.can(action))return
    const {pages,chosen}=this
    let next=[...pages],pick=new Set(chosen)
    const selected=pages.filter((_,i)=>chosen.has(i))
    if(action==='move'){
      if(!Number.isInteger(from)||!Number.isInteger(to)||!pages[from]||!pages[to]||from===to)return
      next.splice(to,0,...next.splice(from,1))
      pick=new Set([to])
    }else if(action==='before'||action==='after'){
      const d=action==='before'?-1:1
      for(const i of [...chosen].sort((a,b)=>d*(b-a))){
        const j=i+d
        if(next[j]&&!pick.has(j)){
          ;[next[i],next[j]]=[next[j],next[i]]
          pick.delete(i);pick.add(j)
        }
      }
    }else if(action==='left'||action==='right'){
      for(const i of chosen)next[i]={page:next[i].page,turn:(next[i].turn+(action==='left'?270:90))%360}
    }else if(action==='duplicate'){
      const at=Math.max(...chosen)+1
      next.splice(at,0,...selected.map(p=>({...p})))
      pick=new Set(selected.map((_,i)=>at+i))
    }else if(action==='remove'){
      next=pages.filter((_,i)=>!chosen.has(i))
      pick=new Set([Math.min(Math.min(...chosen),next.length-1)])
    }else if(action==='reset'){
      next=this.original;pick=new Set([0])
    }else if(action==='reverse'){
      next.reverse();pick=new Set([...chosen].map(i=>next.length-1-i))
    }else return
    this.past.push(this.snapshot())
    if(this.past.length>50)this.past.shift()
    this.future.length=0
    this.pages=next
    this.chosen=pick
  }
}
