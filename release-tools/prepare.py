"""Prepare local release archives. Source and review tree share one explicit allowlist."""
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED,ZIP_STORED
from pathlib import Path
import os,sys,hashlib,stat,subprocess,json
if not __debug__:
    raise SystemExit('Release checks require Python without -O.')
root=Path(__file__).resolve().parents[1]
version='1.4.1'
dist=root/('release-v'+version)
assets=root/'build'/'assets'
mac=root/'build'/'darwin'/'PaperBoat.app'/'Contents'
tools=root/'release-tools'
office_files=['engine.html','coop.js','LICENSE','SOURCES.txt',
              'licenses/LibreOffice-LICENSE.txt','licenses/LibreOffice-NOTICE.txt']
scan_sample=root/'build'/'scan-qa'/'shadow-input.png'
samples={
    '01-中文演示.pptx':Path('build/blink/edit-pptx.pptx'),
    '02-文字文档.docx':Path('build/blink/scan-docx.docx'),
    '03-中文表格.xlsx':Path('test/fixtures/中文表格.xlsx'),
    '04-两页原稿.pdf':Path('test/fixtures/中文.pdf'),
    '05-扫描件.pdf':Path('test/fixtures/扫描件.pdf'),
    '06-文字截图.png':Path('test/fixtures/scan.png'),
    '07-相机格式.heic':Path('test/fixtures/photo.heic'),
    '08-倾斜纸张.png':scan_sample,
    '09-照片与文字.pdf':Path('build/compression-qa/photo-text.pdf'),
    '10-自动编号.pptx':Path('build/office-qa/layout/自动编号.pptx'),
    '11-字符缩进.docx':Path('build/office-qa/layout/字符缩进.docx'),
    '12-日期时间.xlsx':Path('build/office-qa/layout/日期时间.xlsx'),
    '13-混合页面.pdf':Path('build/blink/merge.pdf'),
    '14-手册书签.pdf':Path('build/v14-samples/bookmarks.pdf'),
    '15-采购表格.pdf':Path('build/v14-samples/table.pdf'),
    '真机测试.txt':tools/'真机测试.txt'
}
apk=dist/'纸舟-安卓.apk'
web=dist/'纸舟-免安装版.html'
guide=tools/'先看这里.txt'
outfiles=[]
def generate_scan_sample():
    # Always generate a synthetic page. Never use a photograph from device QA.
    script="""
        import {createCanvas} from '@napi-rs/canvas'
        import {sheet} from './test/scan-sample.mjs'
        process.stdout.write(sheet(createCanvas).toBuffer('image/png'))
    """
    png=subprocess.check_output(['node','--input-type=module','--eval',script],cwd=root)
    assert png.startswith(b'\x89PNG\r\n\x1a\n') and len(png)>2048
    scan_sample.parent.mkdir(parents=True,exist_ok=True)
    scan_sample.write_bytes(png)
    subprocess.run(['node','test/pdf-compress-sample.mjs'],check=True)
    subprocess.run(['node','test/office-layout.mjs','--fixtures'],check=True)
    subprocess.run([sys.executable,'test/samples14.py'],check=True)

def send(name,files,source=False):
    output=dist/name
    with ZipFile(output,'w') as z:
        for target,local in files.items():
            assert not any(s in target for s in ('..','.private','\\','adbkey','.keystore','.p12','signing.txt','node_modules','build/','tools/zig/'))
            assert not target.startswith('/')
            assert local.resolve().is_relative_to(root) and local.is_file()
            data=local.read_bytes()
            if not source and target.endswith('.txt'):
                data=('\ufeff'+data.decode('utf-8-sig').replace('\r\n','\n').replace('\n','\r\n')).encode('utf8')
            # Fixed ZIP timestamps keep a repeat build of the same inputs stable.
            info=ZipInfo(target)
            info.create_system=3
            mode=0o755 if target.endswith(('/MacOS/PaperBoat','.sh')) else 0o644
            info.external_attr=(stat.S_IFREG|mode)<<16
            method=ZIP_STORED if target.endswith(('.zip','.png','.icns','.heic','.ttf','.pptx','.xlsx','.docx')) else ZIP_DEFLATED
            z.writestr(info,data,compress_type=method,compresslevel=6)
    with ZipFile(output) as z:
        assert not z.testzip() and set(z.namelist())==set(files)
        for item in z.infolist():
            if item.filename.endswith('/MacOS/PaperBoat'):
                assert (item.external_attr>>16)&0o111==0o111 and item.create_system==3
            if source or item.filename.endswith(('.apk','.html','/MacOS/PaperBoat','.icns','/Info.plist','/CodeResources')):
                assert z.read(item.filename)==files[item.filename].read_bytes()
    print('Verified',name,len(files),'files',output.stat().st_size,'bytes')
    outfiles.append(output)

def app_files():
    subprocess.run([sys.executable,'macos/check.py'],check=True)
    assert apk.stat().st_size>20000000
    with ZipFile(apk) as z:
        assert not z.testzip()
        names=z.namelist()
        assert 'classes.dex' in names and all('\\' not in n for n in names)
        assert all(not n.endswith(('.p12','.key','.jks')) for n in names)
        assert not any(n.lower().startswith('assets/engine/') or 'office-kit/' in n.lower() for n in names)
        for f in assets.rglob('*'):
            if f.is_file():assert z.read('assets/'+f.relative_to(assets).as_posix())==f.read_bytes()
        assert b'globalThis.testKit' not in z.read('assets/index.html')
    webpage=(root/'build/web/PaperBoat.html').read_bytes()
    assert b'globalThis.testKit' not in webpage and b'__SCRIPT__' not in webpage
    web.write_bytes(webpage)
    bundle={'纸舟.app/Contents/'+k:mac/k for k in ['Info.plist','MacOS/PaperBoat','Resources/PaperBoat.html','Resources/PaperBoat.icns','_CodeSignature/CodeResources']}
    common={'先看这里.txt':guide,web.name:web,'LICENSE':root/'LICENSE'}
    common.update({'真机样例/'+k:v for k,v in samples.items()})
    common.update(bundle)
    send('纸舟-Mac.zip',common)
    send('纸舟-发给朋友.zip',{**common,apk.name:apk})
    outfiles.extend([apk,web])

def enhanced():
    kit=root/'android/office-kit'
    extra=root/'build/android-plus/纸舟-增强实验版.apk'
    payload={'assets/engine/'+name:kit/name for name in office_files}
    for ext in ('data','data.js.metadata','js','wasm'):
        name='soffice.'+ext+'.gz'
        payload['assets/engine/bin/'+name]=root/'tools/lo/libreoffice-wasm-main/bin'/name
    with ZipFile(extra) as z,ZipFile(apk) as standard:
        assert not z.testzip()
        assert {n for n in z.namelist() if n.startswith('assets/engine/') and not n.endswith('/')}==set(payload)
        for n,p in payload.items():assert z.read(n)==p.read_bytes()
        for n in standard.namelist():
            if n.startswith('assets/') or n in ['AndroidManifest.xml','classes.dex']:assert z.read(n)==standard.read(n)
    supplement='增强版补充源码/'
    files={extra.name:extra,'增强版说明.txt':tools/'增强版说明.txt','LICENSE':root/'LICENSE',
           '试转样例/中文图表.pptx':root/'build/office-qa/extra/chart.pptx',
           '试转样例/参考结果.pdf':root/'build/office-qa/extra/chart.pdf',
           supplement+'test/extra-probe.mjs':root/'test/extra-probe.mjs'}
    files.update({supplement+'android/office-kit/'+n:kit/n for n in office_files})
    send('纸舟-安卓增强实验版.zip',files)

def source_files():
    """Only reviewed paths may enter the source ZIP and the GitHub review tree."""
    names=(tools/'source-files.txt').read_text('utf8').splitlines()
    assert len(names)==len(set(n.casefold() for n in names)), 'Duplicate source path'
    required={'LICENSE','.gitignore','.gitattributes','README.md','package.json','package-lock.json',
              'release-tools/source-files.txt','test/extra-probe.mjs','vendor/bundled-licenses.txt',
              'images/chapters.png','images/table.png'}
    required.update('android/office-kit/'+n for n in office_files)
    assert required.issubset(names), sorted(required.difference(names))
    for metadata in (root/'package.json', root/'package-lock.json'):
        pkg=json.loads(metadata.read_text('utf8'))
        entry=pkg['packages'][''] if 'packages' in pkg else pkg
        assert entry['version']==pkg['version']==version and entry['license']=='MIT', metadata.name
    assert 'MIT License' in (root/'LICENSE').read_text('utf8')
    files={}
    for name in names:
        local=root/name
        parts=name.lower().split('/')
        assert not any(c in name for c in (':','\\','\0')), name
        assert not set(parts)&{'','..','.','.git','.private','build','node_modules','fixtures','__pycache__'}, name
        assert not parts[0].startswith('release-v') and (parts[0]!='tools' or name=='tools/prepare_fonts.py'), name
        assert not any(p.startswith(('.env','.npmrc','adbkey')) for p in parts), name
        assert not name.lower().endswith(('.jks','.key','.p12','.keystore','.pfx','.pem','.apk','signing.txt')), name
        assert local.is_file() and local.resolve()==local and local.is_relative_to(root), name
        files[name]=local
    return files

def source():
    send('纸舟-源码.zip',{'PaperBoat/'+n:p for n,p in source_files().items()},source=True)

if __name__=='__main__':
    os.chdir(root)
    assert json.loads((root/'package.json').read_text(encoding='utf8'))['version']==version
    assert dist.resolve()==dist
    dist.mkdir(exist_ok=True)
    if '--source-only' in sys.argv:
        source()
        manifest=dist/'SHA256.txt'
        lines=manifest.read_text(encoding='utf8').splitlines() if manifest.exists() else []
        rows=[line for line in lines if not line.endswith('  纸舟-源码.zip')]
        rows.append(hashlib.sha256((dist/'纸舟-源码.zip').read_bytes()).hexdigest()+'  纸舟-源码.zip')
        manifest.write_text('\n'.join(rows)+'\n',encoding='utf8')
    else:
        if '--enhanced' in sys.argv and not all((root/'build/office-qa/extra'/('chart.'+ext)).is_file() for ext in ('pptx','pdf')):
            raise SystemExit('Run the standard package, test/share-package.mjs, then test/extra-probe.mjs --packed --chart first.')
        generate_scan_sample()
        send('纸舟-真机测试样例.zip',samples)
        if '--samples' not in sys.argv:
            app_files()
            if '--enhanced' in sys.argv:enhanced()
            if '--with-source' in sys.argv:source()
            hashes=[hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.name for p in sorted(outfiles)]
            (dist/'SHA256.txt').write_text('\n'.join(hashes)+'\n',encoding='utf8')
            print(*hashes,sep='\n')
