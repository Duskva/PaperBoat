"""Independent cross-platform container / ad-hoc digest checks. Not an Apple trust check."""
from pathlib import Path
from hashlib import sha256, sha1
import sys,struct,plistlib

base=Path(__file__).resolve().parents[1]
def verify(contents):
    info=(contents/'Info.plist').read_bytes()
    props=plistlib.loads(info)
    resources=(contents/'_CodeSignature'/'CodeResources').read_bytes()
    sealed=plistlib.loads(resources)
    exe=(contents/'MacOS'/props['CFBundleExecutable']).read_bytes()
    assert props['CFBundleIdentifier']=='app.paperboat.converter'
    names={'Resources/PaperBoat.html','Resources/PaperBoat.icns'}
    assert set(sealed['files2'])==names
    for name in names:
        content=(contents/name).read_bytes()
        assert sealed['files'][name]==sha1(content).digest()
        assert sealed['files2'][name]['hash2']==sha256(content).digest()
    assert (contents/'Resources/PaperBoat.html').read_bytes()==(base/'build/web/PaperBoat.html').read_bytes()
    icon=(contents/'Resources/PaperBoat.icns').read_bytes()
    assert icon[:4]==b'icns' and len(icon)==int.from_bytes(icon[4:8],'big')
    ip=8
    seen=set()
    while ip<len(icon):
        k,size=struct.unpack_from('>4sI',icon,ip)
        assert size>8 and icon[ip+8:ip+16]==b'\x89PNG\r\n\x1a\n'
        seen.add(k)
        ip+=size
    assert ip==len(icon) and len(seen)==11
    def be(b,o):
        return struct.unpack_from('>I',b,o)[0]
    assert be(exe,0)==0xcafebabe and be(exe,4)==2
    cpus={0x1000007:'Intel x86_64',0x100000c:'Apple Silicon arm64'}
    for i in range(2):
        typ,sub,start,size,align=struct.unpack_from('>IIIII',exe,8+i*20)
        arch=cpus.pop(typ)
        assert start%(1<<align)==0 and start+size<=len(exe)
        b=exe[start:start+size]
        magic,cpu,_,kind,ncmd,cmdsz,flags,_=struct.unpack_from('<8I',b)
        assert magic==0xfeedfacf and cpu==typ and kind==2 and flags&0x200000
        off=32
        libs=[]
        sigstart=sigsize=entry=0
        target=None
        for _ in range(ncmd):
            cmd,n=struct.unpack_from('<II',b,off)
            if cmd==0xc:
                k=struct.unpack_from('<I',b,off+8)[0]
                libs.append(b[off+k:off+n].split(b'\0',1)[0].decode())
            if cmd==0x1d:
                sigstart,sigsize=struct.unpack_from('<II',b,off+8)
            if cmd==0x80000028:
                entry=struct.unpack_from('<Q',b,off+8)[0]
            if cmd==0x32:
                platform,target,sdk=struct.unpack_from('<III',b,off+8)
                assert platform==1 and target==0x000d0000 and sdk>=target
            assert n>=8 and n%4==0
            off+=n
        assert off==32+cmdsz and entry and entry<sigstart and target
        assert all(path.startswith(('/usr/lib/','/System/Library/Frameworks/')) for path in libs)
        assert all(any(x in lib for lib in libs) for x in ['libSystem','libobjc','WebKit','AppKit','Foundation'])
        assert sigstart+sigsize==len(b)
        sig=b[sigstart:sigstart+sigsize]
        assert be(sig,0)==0xfade0cc0 and be(sig,4)<=len(sig)
        slots={}
        for j in range(be(sig,8)):
            k,pos=struct.unpack_from('>II',sig,12+j*8)
            slots[k]=sig[pos:pos+be(sig,pos+4)]
        cd=slots[0]
        assert be(cd,0)==0xfade0c02 and be(cd,12)&2
        hashpos,identpos,special,pages,limit=struct.unpack_from('>IIIII',cd,16)
        assert cd[identpos:].split(b'\0',1)[0].decode()==props['CFBundleIdentifier']
        hsize,htype,_,power=struct.unpack_from('4B',cd,36)
        assert htype==2 and hsize==32 and special>=3 and limit==sigstart
        block=1<<power
        assert pages==(limit+block-1)//block
        for j in range(pages):
            piece=b[j*block:min((j+1)*block,limit)]
            assert sha256(piece).digest()==cd[hashpos+j*hsize:hashpos+(j+1)*hsize]
        for slot,raw in [(1,info),(2,slots[2]),(3,resources)]:
            assert sha256(raw).digest()==cd[hashpos-slot*hsize:hashpos-(slot-1)*hsize]
        print(f'{arch}: {len(libs)} system libraries, {pages} code page digests, Info.plist, requirements and CodeResources OK')
    assert not cpus
    print('Universal bundle, embedded HTML, icon and ad-hoc code hashes OK. Native launch still requires macOS.')

if __name__=='__main__':
    verify(Path(sys.argv[1]) if len(sys.argv)>1 else base/'build/darwin/PaperBoat.app/Contents')
