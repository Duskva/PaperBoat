"""Independent readback of generated PDF downloads with pypdf."""
import argparse
import hashlib
from pathlib import Path
from pypdf import PdfReader

def signature(doc):
    info=[]
    for page in doc.pages:
        links=[]
        for annotation in page.get('/Annots',[]):
            data=annotation.get_object()
            if data.get('/Subtype')!='/Link':continue
            dest=data.get('/Dest') or data['/A']['/D']
            links.append((doc.get_page_number(dest[0].get_object()),str(dest[1]),tuple(data['/Rect'])))
        info.append((tuple(page.mediabox),page.extract_text(),links))
    return info

def first_image(page):
    images=page['/Resources']['/XObject']
    return next(ref.get_object() for ref in images.values() if ref.get_object()['/Subtype']=='/Image')

def verify(sample,output,mode):
    target=PdfReader(output)
    assert signature(sample)==signature(target),output
    assert len(target.pages)==2 and 'Alpine Lake' in target.pages[0].extract_text()
    assert len(signature(target)[0][2])==len(signature(target)[1][2])==1
    assert sample.pages[1].get_contents().get_data()==target.pages[1].get_contents().get_data()
    initial=first_image(sample.pages[0])
    result=first_image(target.pages[0])
    if mode=='lossless':
        assert initial.get_data()==result.get_data()
    else:
        assert result['/Width']<=initial['/Width'] and len(result.get_data())<len(initial.get_data())
    print(output.name,output.stat().st_size,'bytes',result['/Width'],result['/Height'],'text, links, geometry, vector chart OK')

if __name__=='__main__':
    flags=argparse.ArgumentParser()
    flags.add_argument('--android',action='store_true')
    flags.add_argument('--release',action='store_true')
    flags.add_argument('--stress',action='store_true')
    flags.add_argument('--chrome-only',action='store_true')
    args=flags.parse_args()
    root=Path('build/v12')
    sample=PdfReader('build/compression-qa/photo-text.pdf')
    for browser in (['chrome'] if args.chrome_only else ['chrome','webkit']):
        directory=root/(browser+('-release' if args.release else ''))
        print(directory)
        for mode in ['lossless','balanced','small']:
            verify(sample,directory/(mode+'.pdf'),mode)
    if args.android:verify(sample,Path('build/phone/Compressed12.pdf'),'android')
    if args.stress:
        doc=PdfReader(root/'stress/output.pdf')
        assert len(doc.pages)==72
        for i,page in enumerate(doc.pages,1):
            assert 'Ledger page '+str(i)+' of 72' in page.extract_text()
            obj=first_image(page)
            assert obj['/Width']>0 and obj['/Height']>0
        print('72-page post-cancel retry, page order, image references and text verified')
    if args.release:
        for line in Path('release-v1.4.1/SHA256.txt').read_text(encoding='utf8').splitlines():
            digest,filename=line.split('  ',1)
            with (Path('release-v1.4.1')/filename).open('rb') as f:
                h=hashlib.sha256()
                for block in iter(lambda:f.read(1<<20),b''):h.update(block)
            assert digest==h.hexdigest(),filename
            print('OK',filename)
