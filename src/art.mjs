import { BookOpen, Scan, Columns3, LayoutGrid, TextSearch, RotateCw, Undo2, Redo2, ArrowLeftRight, FileImage, Images, ArrowRightLeft, ArrowUpRight, ShieldCheck, Sun, Moon, CircleHelp, ChevronRight, Plus, Upload, X, ArrowUp, ArrowDown, Check, LoaderCircle, CircleCheck, XCircle, FolderOpen, ArrowLeft, CloudOff, Trash2, Archive, Copy, Download, Share2, Search, Eye, ScanText, Combine, Files, Minimize2, Image, ChevronLeft, Info, ArrowRight, Settings2, FileText, ListRestart, AlertCircle, FileStack, LockKeyhole, Maximize, SlidersHorizontal, ChevronDown, ZoomIn, ZoomOut, RotateCcw, ChevronsUpDown, RefreshCw, Camera, GripVertical, History, Columns2, ScanLine, HardDrive, FileArchive } from 'lucide'
const icons={BookOpen, Scan, Columns3, LayoutGrid, TextSearch, RotateCw, Undo2, Redo2, ArrowLeftRight, FileImage, Images, ArrowRightLeft, ArrowUpRight, ShieldCheck, Sun, Moon, CircleHelp, ChevronRight, Plus, Upload, X, ArrowUp, ArrowDown, Check, LoaderCircle, CircleCheck, XCircle, FolderOpen, ArrowLeft, CloudOff, Trash2, Archive, Copy, Download, Share2, Search, Eye, ScanText, Combine, Files, Minimize2, Image, ChevronLeft, Info, ArrowRight, Settings2, FileText, ListRestart, AlertCircle, FileStack, LockKeyhole, Maximize, SlidersHorizontal, ChevronDown, ZoomIn, ZoomOut, RotateCcw, ChevronsUpDown, RefreshCw, Camera, GripVertical, History, Columns2, ScanLine, HardDrive, FileArchive}
export const icon=(name,size=20,stroke=1.85)=>{
  const nodes=icons[name]||FileText
  const paths=nodes.map(([tag,attrs])=>`<${tag} ${Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(' ')}/>`).join('')
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" class="ico i-${name}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`
}
const palette={
  ppt:['#fa9056','#ef5729','#ffbf92','P'],
  word:['#68a9ff','#2564e3','#b8dcff','W'],
  excel:['#55c18d','#118452','#a6ebc8','X'],
  pdf:['#ff7472','#ed3d48','#ffbeb7','PDF'],
  image:['#af89fa','#7954dc','#d8c8ff',''],
  zip:['#efab43','#bb6d12','#ffda89','ZIP'],
  doc:['#8da4bd','#547089','#c6d2df','TXT']
}
let counter=0
function sheet(kind,id){
  const [start,end,corner,letter]=palette[kind]||palette.doc
  const txt=kind==='image'?'<g fill="#fff"><circle cx="13" cy="16" r="3.6"/><path d="M6 31l6-7 4 3 7-9 8 12q0 3-3 3H8q-2 0-2-2"/></g>':
    `<text x="18" y="30.5" font-size="${letter.length>1?12:21}" fill="#fff" font-weight="800" letter-spacing="-.6" font-family="Arial, sans-serif" text-anchor="middle">${letter}</text>`
  return `<defs><linearGradient id="sheet${id}" x1=".2" x2=".62" y1="0" y2="1"><stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient></defs>
  <path d="M6 0h17.3Q24 0 25 1l10 10q1 1 1 2v25q0 6-6 6H6q-6 0-6-6V6q0-6 6-6" fill="url(#sheet${id})"/>
  <path d="M24 .5V8q0 4 4 4h7.8" fill="${corner}"/>${txt}`
}
export function fileArt(kind){
  const key=({pptx:'ppt',xlsx:'excel',docx:'word',doc:'word',xls:'excel',png:'image',jpg:'image',jpeg:'image',webp:'image',heic:'image',heif:'image',avif:'image',gif:'image',bmp:'image'})[kind]||kind
  return `<svg class="file-art" viewBox="0 0 36 44" aria-hidden="true">${sheet(key,++counter)}</svg>`
}
export function toolArt(tool){
  const {id,from,to}=tool
  if(to&&id!=='imgfmt')return `<span class="tool-art" aria-hidden="true">${fileArt(from)}<span class="art-overlay">${fileArt(to)}</span></span>`
  return `<span class="tool-art simple simple-${id}">${icon(id==='imgfmt'?'Images':tool.type,28,1.95)}</span>`
}

export const mark=`<svg viewBox="0 0 56 48" class="brand-mark" aria-hidden="true">
<path fill="#16b594" d="m27 2 15 24-31-1z"/>
<path fill="#00644f" d="m27 2 1 24 14 .1z"/>
<path fill="#0b967a" d="M2.5 17 27 25.4 54 14.2 41 41H14z"/>
<path fill="#19c8a4" d="M2.5 17 27 25.4 14 41z"/>
<path fill="#006853" d="M14 41 54 14.2 41 41z"/>
<path fill="#2dd4b2" d="M27 25.4 54 14.2 14 41z"/>
</svg>`

export const art=`<svg viewBox="0 0 580 270" preserveAspectRatio="xMaxYMax meet" class="scene" aria-hidden="true" fill="none">
<defs>
<linearGradient id="wave" x2=".95" y2="1"><stop stop-color="#83dac7" stop-opacity="0"/><stop offset="1" stop-color="#63c6b2" stop-opacity=".63"/></linearGradient>
<linearGradient id="far" x2="1" y2=".3"><stop stop-color="#9ce1cf" stop-opacity=".18"/><stop offset="1" stop-color="#82cdbf" stop-opacity=".52"/></linearGradient>
<linearGradient id="hull" x2=".48" y2="1"><stop stop-color="#2bd6b1"/><stop offset="1" stop-color="#009577"/></linearGradient>
<linearGradient id="right" x1=".55" y1="0" x2=".5" y2="1"><stop stop-color="#058f75"/><stop offset="1" stop-color="#005e52"/></linearGradient>
<linearGradient id="sailWhite" x1=".35" x2="1" y2=".8"><stop stop-color="#fff"/><stop offset="1" stop-color="#d4ede5"/></linearGradient>
<linearGradient id="pale" x1=".45" y1=".12" x2=".8" y2="1"><stop stop-color="#fdfffc"/><stop offset=".92" stop-color="#d7eee5"/></linearGradient>
<linearGradient id="sun" x1="0" x2=".08" y2="1"><stop stop-color="#ffd99e"/><stop offset="1" stop-color="#ffb86a"/></linearGradient>
<filter id="shadow" x="-.4" width="1.8" y="-.5" height="2.2" color-interpolation-filters="sRGB"><feDropShadow dx="1" dy="5" stdDeviation="5" flood-color="#11544b" flood-opacity=".12"/></filter>
<filter id="smudge" x="-.5" y="-3" width="2" height="7"><feGaussianBlur stdDeviation="6"/></filter>
</defs>
<circle cx="460" cy="77" r="42" fill="url(#sun)"/>
<g fill="#fff" opacity=".78">
<path d="M420 84q4-11 16-10 6-15 20-12 12 1 15 13 13-2 17 9z"/>
<path d="M135 72q2-6 9-6 5-12 17-9 8 1 10 9 11-1 14 6z"/>
<path d="M486 36q2-6 9-7 4-10 16-9 8 2 10 10 9-2 12 6z"/>
</g>
<path d="M335 176q73-99 146-54 50-63 130-41v158H325Z" fill="url(#far)"/>
<path d="M0 201q87-9 148-39t145-11q151 47 329-12v167H0Z" fill="url(#wave)" opacity=".69"/>
<path d="M0 223q95-51 205-10 121 37 260-5 95-28 160-25v101H0Z" fill="url(#wave)"/>
<path d="M0 255q109-6 211-33t210-3q121 23 201-19v96H0Z" fill="url(#wave)" opacity=".85"/>
<path d="M76 243c119-41 166 13 272-1s149-32 237-23" stroke="#f0fffa" stroke-width="1.5" opacity=".7"/>
<path d="M83 98c40 23 87-8 64-23-19-11-27 40 38 39 48-2 74-38 98-42" stroke="#4eac92" stroke-width="1.6" stroke-dasharray="4 6" stroke-linecap="round"/>
<g transform="translate(60 81) rotate(-18)"><path fill="#29b998" d="M-11 4 40-1 5 15Z"/><path fill="#07856d" d="M5 15 40-1 10 26Z"/><path fill="#fff" d="m40-1-31 18 20 9z"/></g>
<g stroke="#3f9383" stroke-width="2.3" stroke-linecap="round"><path d="M340 40q7-2 11 6 5-10 15-10M378 69q5-2 8 4 3-7 10-6"/></g>
<g stroke="#fff" stroke-width="2.2" stroke-linecap="round"><path d="M127 197h42m-35 9h13m330-14h33m-5 12h22m-92 34h28m-216 3h29m-101-13h18"/></g>
<ellipse cx="325" cy="220" rx="118" ry="8" fill="#007057" opacity=".28" filter="url(#smudge)"/>
<g class="boat" filter="url(#shadow)">
<path d="m179 129 146 14 145-29-63 80-148 6z" fill="#076958"/>
<path d="m180 129 145 14-26 56-40 1z" fill="#008b71"/>
<path d="m214 164 98-124 100 127-93 32z" fill="url(#sailWhite)"/>
<path d="m312 40 9 136 91-9z" fill="#b4e1d5"/>
<path d="m312 40 9 136-37-11z" fill="#fff" opacity=".9"/>
<path d="m312 40-98 124 12 3z" fill="#fff" opacity=".74"/>
<path d="m179 129 144 45 147-60-65 91-148 11z" fill="url(#hull)"/>
<path d="m257 216 66-42-144-45z" fill="url(#hull)"/>
<path d="m257 216 213-102-65 91z" fill="url(#right)"/>
<path d="m257 216 66-42 147-60z" fill="#5be8c5"/>
<path d="m179 129 144 45 147-60" stroke="#b5f2dd" stroke-width="1.3" stroke-linejoin="round"/>
<path d="m257 216 66-42" stroke="#04745e" stroke-opacity=".32"/>
</g>
<g fill="#fff" opacity=".91"><path d="M178 219h215l-75 3-94 1zM374 209h63l-16 2h-49zM266 227h59l-43 2z"/></g>
</svg>`
