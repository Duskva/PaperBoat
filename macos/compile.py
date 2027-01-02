"""Compile a universal macOS application with Zig's Clang and LLVM's ld64.lld.
On a Mac the native SDK build in build-mac.sh is preferred."""
from pathlib import Path
import os, subprocess, struct, plistlib, shutil
base=Path(__file__).resolve().parents[1]
os.chdir(base)
work=base/'build'/'darwin'
work.mkdir(exist_ok=True,parents=True)
zig=Path(os.environ.get('BOAT_ZIG',str(base/'tools/zig/zig.exe'))).resolve()
lld=Path(os.environ.get('BOAT_LLD',str(base/'tools/lld/ld.lld.exe'))).resolve()
os.environ['ZIG_GLOBAL_CACHE_DIR']=str(work/'zig-global')
os.environ['ZIG_LOCAL_CACHE_DIR']=str(work/'zig-local')
# Link against public framework and Objective-C runtime entry points.
# These text stubs contain only public names. macOS provides the implementation.
frameworks={
    'Foundation':['NSArray','NSBundle','NSData','NSDictionary','NSMutableData','NSNumber','NSString'],
    'AppKit':['NSApplication','NSMenu','NSMenuItem','NSOpenPanel','NSSavePanel','NSWindow'],
    'WebKit':['WKWebView','WKWebViewConfiguration','WKWebsiteDataStore'],
    'CoreFoundation':[],
    'objc':['NSObject'],
}
symbols={
    'objc':['__objc_empty_cache','_objc_alloc','_objc_alloc_init','_objc_autoreleasePoolPop','_objc_autoreleasePoolPush','_objc_msgSend','_objc_release','_objc_retain','_objc_retainAutoreleasedReturnValue','_objc_setProperty_nonatomic_copy','_objc_storeStrong','_objc_unsafeClaimAutoreleasedReturnValue','_objc_retainBlock','_objc_autoreleaseReturnValue','_objc_retainAutoreleaseReturnValue','_objc_msgSendSuper2','_objc_storeWeak','_objc_destroyWeak'],
    'CoreFoundation':['___CFConstantStringClassReference']
}
for framework,cls in frameworks.items():
    path=('/usr/lib/libobjc.A.dylib' if framework=='objc' else f'/System/Library/Frameworks/{framework}.framework/Versions/'+('C' if framework in ['Foundation','AppKit'] else 'A')+'/'+framework)
    names=symbols.get(framework,[]).copy()
    names+=['_OBJC_CLASS_$_'+c for c in cls]
    if framework=='objc':names+=['_OBJC_METACLASS_$_NSObject']
    text=f"""--- !tapi-tbd
tbd-version: 4
targets: [ arm64-macos, x86_64-macos ]
install-name: '{path}'
exports:
  - targets: [ arm64-macos, x86_64-macos ]
    symbols: [ {', '.join(names)} ]
...
"""
    (work/('lib'+framework+'.tbd')).write_text(text,encoding='ascii')
parts=[]
for cpu,arch in [('x86_64','x86_64'),('arm64','aarch64')]:
    obj=work/(cpu+'.o')
    binary=work/('PaperBoat-'+cpu)
    args=[str(zig),'clang','-target',cpu+'-apple-macosx13.0','-isystem',str(zig.parent/'lib/include'),'-isystem',str(zig.parent/'lib/libc/include/any-macos-any'),
          '-fobjc-arc','-fblocks','-DPAPER_CROSS','-fno-objc-exceptions','-O2','-c','macos/main.m','-o',str(obj)]
    subprocess.run(args,check=True)
    subprocess.run([str(lld),'-flavor','darwin','-arch',cpu,'-platform_version','macos','13.0','13.0','-no_adhoc_codesign',
        '-o',str(binary),str(obj),'-L'+str(work),'-L'+str(zig.parent/'lib/libc/darwin')]+['-l'+k for k in frameworks]+['-lSystem'],check=True)
    print('built',cpu,binary.stat().st_size,flush=True)
    part=binary.read_bytes()
    magic,typ,sub,kind=struct.unpack_from('<IIII',part)
    assert magic==0xfeedfacf and kind==2
    parts.append((typ,sub,part))

off=16384
fat=bytearray(struct.pack('>II',0xcafebabe,len(parts)))
content=bytearray()
for typ,sub,part in parts:
    fat.extend(struct.pack('>IIIII',typ,sub,off,len(part),14))
    pad=(-len(part))%16384 if part is not parts[-1][2] else 0
    content.extend(part+b'\0'*pad)
    off+=len(part)+pad
fat.extend(b'\0'*(16384-len(fat)))
fat.extend(content)
out=work/'PaperBoat.app'/'Contents'
(out/'MacOS').mkdir(parents=True,exist_ok=True)
(out/'Resources').mkdir(parents=True,exist_ok=True)
(out/'MacOS/PaperBoat').write_bytes(fat)
(out/'Info.plist').write_bytes((base/'macos/Info.plist').read_bytes())
plistlib.loads((out/'Info.plist').read_bytes())
shutil.copyfile(base/'build/web/PaperBoat.html',out/'Resources/PaperBoat.html')
if (base/'build/PaperBoat.icns').exists():shutil.copyfile(base/'build/PaperBoat.icns',out/'Resources/PaperBoat.icns')
print('universal executable',len(fat))
