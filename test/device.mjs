import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {writeFileSync, mkdirSync} from 'node:fs'
const adb=resolve('tools/platform-tools_r37/platform-tools/adb.exe')
const env={...process.env,ANDROID_USER_HOME:resolve('build/device'),ANDROID_ADB_SERVER_PORT:'5047',ADB_VENDOR_KEYS:resolve('build/device/adbkey')}
const remote=(...parts)=>execFileSync(adb,['-P','5047','-s','emulator-5590',...parts],{maxBuffer:10485760,windowsHide:true,env,timeout:45000})
const shell=(...args)=>remote('shell',...args).toString('utf8').trim()
const delay=t=>new Promise(r=>setTimeout(r,t))
mkdirSync('build/phone',{recursive:true})
if(shell('getprop','ro.kernel.qemu')!=='1'&&shell('getprop','ro.boot.qemu')!=='1')throw new Error('Only the local AVD can be tested')
for (const action of process.argv.slice(2)){
  const [op,...p]=action.split(':')
  if(op==='tap')shell('input','tap',...p)
  if(op==='swipe')shell('input','swipe',...p)
  if(op==='wait')await delay(Number(p[0]))
  if(op==='back')shell('input','keyevent','BACK')
  if(op==='enter') shell('input','keyevent','ENTER')
  if(op==='find'){
    shell('uiautomator','dump','/sdcard/boat-test.xml')
    const xml=shell('cat','/sdcard/boat-test.xml')
    const nodes=[...xml.matchAll(/ text="([^"]*)"[^>]+?content-desc="([^"]*)"[^>]+?bounds="([^"]+)"/g)]
    const node=nodes.find(n=>n[1]===p[0]||n[2]===p[0])
    if(!node)throw Error('Could not find '+p[0]+': '+nodes.map(n=>n[1]||n[2]).filter(Boolean).join(' ').slice(0,540))
    const [l,t,r,b]=node[3].match(/\d+/g).map(Number)
    if(t>=1584||b<=48)throw Error('Scroll the picker to show '+p[0]+' above the navigation bar first')
    shell('input','tap',Math.round((l+r)/2),Math.round((t+b)/2))
  }
  if(op==='open')console.log(shell('am','start','-W','-n','app.paperboat.converter/.MainActivity'))
  if(op==='fresh'){
    shell('am','force-stop','app.paperboat.converter')
    console.log(shell('am','start','-W','-n','app.paperboat.converter/.MainActivity'))
  }
  if(op==='install')console.log(remote('install','-r','release-v1.4.1/纸舟-安卓.apk').toString())
  if(op==='plus')console.log(remote('install','-r','build/android-plus/纸舟-增强实验版.apk').toString())
  if(op==='v12'){
    const dir='build/office-qa/layout/'
    for(const [src,dst] of [[dir+'日期时间.xlsx','Date12.xlsx'],[dir+'字符缩进.docx','Word12.docx'],[dir+'自动编号.pptx','PPT12.pptx'],['build/compression-qa/photo-text.pdf','Lake12.pdf']]){
      console.log(remote('push',src,'/sdcard/Download/'+dst).toString())
      shell('touch','/sdcard/Download/'+dst)
    }
  }
  if(op==='compressed12')console.log(remote('pull','/sdcard/Download/Lake12-压缩.pdf','build/phone/Compressed12.pdf').toString())
  if(op==='ledger'){
    console.log(remote('push','build/v12/stress/Ledger12.pdf','/sdcard/Download/Ledger12.pdf').toString())
    shell('touch','/sdcard/Download/Ledger12.pdf')
  }
  if(op==='anr')console.log(shell('dumpsys','activity','lastanr').split('\n').slice(0,3).join('\n'))
  if(op==='extra'){
    for(const [src,dst] of [['test/fixtures/sample.pptx','Demo11.pptx'],['build/scan-qa/shadow-input.png','Scan11.png'],['test/fixtures/中文.pdf','PDF11.pdf']]){
      console.log(remote('push',src,'/sdcard/Download/'+dst).toString())
    }
  }
  if(op==='shot'){
    await delay(350)
    const data=remote('exec-out','screencap','-p')
    writeFileSync('build/phone/'+p[0]+'.png',data)
    if(p[1]==='small'){
      const {createCanvas,loadImage}=await import('@napi-rs/canvas')
      const im=await loadImage(data),c=createCanvas(312,672)
      c.getContext('2d').drawImage(im,0,0,c.width,c.height)
      writeFileSync('build/phone/'+p[0]+'-sm.png',c.toBuffer('image/png'))
    }
    console.log(p[0]+'.png')
  }
  if(op==='tree'){
    try{
      shell('uiautomator','dump','/sdcard/boat-test.xml')
      const xml=shell('cat','/sdcard/boat-test.xml')
      writeFileSync('build/phone/'+p[0]+'.xml',xml)
      console.log([...xml.matchAll(/ text="([^"]*)"[^>]+?content-desc="([^"]*)"[^>]+?bounds="([^"]+)"/g)].filter(m=>m[1]||m[2]).map(m=>[m[1]||m[2],m[3]].join(' ')).join('\n').slice(0,1550))
    }catch(e){console.log('No visible accessibility tree.')}
  }
  if(op==='list')console.log(shell('ls','-l','/sdcard/Download/'))
  if(op==='pullzip')console.log(remote('pull','/sdcard/Download/纸舟-转换结果.zip','build/phone/Batch.zip').toString())
  if(op==='pullpages')console.log(remote('pull','/sdcard/Download/纸舟-转换结果 (1).zip','build/phone/Pages11.zip').toString())
  if(op==='ocrtext')console.log(remote('pull','/sdcard/Download/Read-文字.txt','build/phone/Read.txt').toString())
  if(op==='deckout')console.log(remote('pull','/sdcard/Download/Paper-文字版.pptx','build/phone/Back.pptx').toString())
  if(op==='photoout')console.log(remote('pull','/sdcard/Download/Input-转换.jpg','build/phone/HEIC.jpg').toString())
  if(op==='returnpdf')console.log(remote('pull','/sdcard/Download/Paper-文字版.pdf','build/phone/Shared.pdf').toString())
  if(op==='downloads')console.log(shell('am','start','-W','-a','android.intent.action.VIEW_DOWNLOADS'))
  if(op==='fixtures'){
    const pairs={'Deck.pptx':'build/blink/edit-pptx.pptx','Paper.pdf':'test/fixtures/中文.pdf','Sheet.xlsx':'test/fixtures/中文表格.xlsx','Read.png':'test/fixtures/scan.png','Word.docx':'build/blink/scan-docx.docx','Old.ppt':'test/fixtures/basic_test_ppt_file.ppt','Input.heic':'test/fixtures/photo.heic','Check.pptx':'build/ui/deck.pptx'}
    for(const [name,path] of Object.entries(pairs))remote('push',path,'/sdcard/Download/'+name)
  }
  if(op==='pull'&&/^[\w-]+\.[a-z0-9]+$/.test(p[0]))console.log(remote('pull','/sdcard/Download/'+p[0],'build/phone/'+p[0]).toString())
  if(op==='log')console.log(remote('logcat','-d','-t','1500').toString('utf8').split('\n').filter(line=>/CONSOLE|AndroidRuntime: FATAL|WebViewFactory| E chromium/.test(line)).slice(-14).map(l=>l.slice(0,280)).join('\n'))
  if(op==='apps')console.log(shell('pm','list','packages').split('\n').filter(line=>/pdf|view|document|files|photo|camera|email/.test(line)).join(' '))
  if(op==='online')console.log(shell('settings','get','global','wifi_on'),shell('settings','get','global','mobile_data'))
}
