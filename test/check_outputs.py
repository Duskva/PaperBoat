"""Open each exported artifact independently of the rendering engine."""
from pathlib import Path
from pypdf import PdfReader
from io import BytesIO
from PIL import Image,ImageChops,ImageStat
from zipfile import ZipFile
import xml.etree.ElementTree as ET
import hashlib,json,sys

root=Path(__file__).resolve().parents[1]
build=root/'build'
def pdf(item,count):
    pdf=PdfReader(item if isinstance(item,Path) else BytesIO(item),strict=True)
    assert len(pdf.pages)==count,(item if isinstance(item,Path) else 'bytes',count,len(pdf.pages))
    return [page.extract_text() or '' for page in pdf.pages]

def check_deck(archive,editable):
    with ZipFile(archive) as z:
        assert not z.testzip()
        slides=[n for n in z.namelist() if n.startswith('ppt/slides/slide') and n.endswith('.xml')]
        assert len(slides)==2 and 'ppt/presentation.xml' in z.namelist()
        text=[''.join(ET.fromstring(z.read(n)).itertext()) for n in sorted(slides)]
        if editable:
            assert '中文转换测试' in text[0] and '第二页的表格' in text[1]
            for name,title,body in zip(sorted(slides),['中文转换测试','第二页的表格'],['纸舟文件转换','文件保存在设备中'],strict=True):
                runs=ET.fromstring(z.read(name)).findall('.//{*}r')
                bold={run.findtext('{*}t'):run.find('{*}rPr').get('b') in ('1','true')
                      for run in runs if run.find('{*}rPr') is not None}
                assert bold.get(title) is True and bold.get(body) is False,(name,bold)
        else: assert not ''.join(text).strip()
        photos=[n for n in z.namelist() if n.startswith('ppt/media/') and n.endswith(('.jpeg','.jpg','.png'))]
        assert len(photos)==2
        for n in photos:
            with Image.open(BytesIO(z.read(n))) as im:
                assert im.width>=1000
                assert max(ImageStat.Stat(im).stddev)>18
def doc_text(path):
    with ZipFile(path) as z:
        assert not z.testzip()
        doc=ET.fromstring(z.read('word/document.xml'))
        return ''.join(n.text or '' for n in doc.findall('.//{*}t'))
def engine(kind):
    base=build/kind
    results=json.loads((base/'tests.json').read_text(encoding='utf8'))
    assert not results['failures'] and len(results['passed'])>=43
    expected={'oldppt':2,'newppt':2,'word':1,'xls':1,'xlsx':2,'cjk-xls':1,'office-join':3,
        'hidden':1,'showhidden':2,'reveal':2,'badjoin':2,'badjoin-1':1,'page-select':1,
        'photo-pdf':2,'merge':3,'extract':2,'split':1,'split-1':1,'roundtrip':2,
        'roundtrip-image':2,'roundtrip-doc':1,'roundtrip-editdoc':2,'badbatch':2}
    p={k:pdf(base/(k+'.pdf'),v) for k,v in expected.items()}
    for key,needle in [('oldppt','test title'),('word','Word 97'),('xls','replaceMe'),('xlsx','Test spreadsheet'),
                       ('cjk-xls','十一月'),('roundtrip','纸舟文件转换'),('roundtrip-doc','中文文件转换'),
                       ('roundtrip-editdoc','中文转换测试'),('extract','第二页的表格'),('showhidden','Nunc at risus')]:
        assert needle in p[key][0],(key,p[key])
    assert p['newppt'][1]==p['hidden'][0]==p['page-select'][0]
    assert p['extract']==[p['split-1'][0],p['split'][0]]
    for name in ['pdf-pptx','edit-pptx']:
        check_deck(base/(name+'.pptx'),name.startswith('edit'))
    doc=doc_text(base/'pdf-docx.docx')
    assert '中文转换测试' in doc and '第二页的表格' in doc
    page=doc_text(base/'pdf-range.docx')
    assert '第二页的表格' in page and '中文转换测试' not in page
    assert '纸舟可以离线处理文件' in doc_text(base/'scan-docx.docx')
    assert not doc_text(base/'img-docx.docx')
    with ZipFile(base/'img-docx.docx') as z:
        assert len([n for n in z.namelist() if n.startswith('word/media/')])==2
    text=(base/'ocr.txt').read_text(encoding='utf-8-sig')
    assert '中文文件转换测试' in text and 'Paper Boat 2026' in text
    images={'pdf-img.png':(1440,810),'pdf-jpg.jpg':(1800,1013),'png.png':None,'compress.jpg':None,
        'webp.webp':None,'heic.jpg':None,'same-name.png':None,'same-name-1.png':None}
    for name,dimensions in images.items():
        with Image.open(base/name) as im:
            if dimensions:
                assert all(abs(a-b)<=1 for a,b in zip(dimensions,im.size)),(name,im.size)
            if name.startswith('compress'):assert max(im.size)==600
            assert max(ImageStat.Stat(im.convert('RGB')).stddev)>10,(kind,name)
    with Image.open(root/'test/fixtures/photo.jpg') as ref,Image.open(base/'heic.jpg') as converted:
        diff=ImageChops.difference(ref.convert('RGB'),converted.convert('RGB'))
        assert max(ImageStat.Stat(diff).mean)<6
    ui=build/('ui-wk' if kind=='wk' else 'ui')
    check_deck(ui/'deck.pptx',True)
    with ZipFile(ui/'archive.zip') as z:
        assert not z.testzip() and z.namelist()==['basic_test_ppt_file.pdf','sample.pdf']
        for n in z.namelist():pdf(z.read(n),2)
    print(kind,len(results['passed']),'engine tests;',len(expected),'PDFs, 2 decks, 4 Word files, OCR,',len(images),'images and UI downloads verified')
def android():
    d=build/'phone'
    pages=pdf(d/('Check.pdf' if (d/'Check.pdf').exists() else 'Deck.pdf'),2)
    assert '中文转换测试' in pages[0] and '文件保存在设备中' in pages[1]
    with ZipFile(d/'Batch.zip') as z:
        assert not z.testzip() and z.namelist()==['Old.pdf','Sheet.pdf','Word.pdf']
        assert 'This is the title on page 2' in pdf(z.read('Old.pdf'),2)[1]
        assert '8 10 12 14 44' in pdf(z.read('Sheet.pdf'),1)[0]
        assert 'Paper Boat 2026' in pdf(z.read('Word.pdf'),1)[0]
    print('Android: two-page deck, ZIP integrity, order, page counts and three documents OK')
    if (d/'Read.txt').exists():
        assert '纸舟可以离线处理文件' in (d/'Read.txt').read_text(encoding='utf-8-sig')
        print('Android: OCR text OK')
    if (d/'Back.pptx').exists():
        check_deck(d/'Back.pptx',True)
        print('Android: PDF to two editable PowerPoint slides OK')
    if (d/'HEIC.jpg').exists():
        with Image.open(d/'HEIC.jpg') as photo:
            assert photo.size==(1350,488)
            assert max(ImageStat.Stat(photo.convert('RGB')).stddev)>10
        print('Android: HEIC to JPEG image contents and dimensions OK')
    if (d/'Shared.pdf').exists():
        assert pdf(d/'Shared.pdf',2)==pages
        print('Android: input from Files share sheet, PPTX back to PDF text and page order OK')
if __name__=='__main__':
    for k in sys.argv[1:] or ['blink','wk','phone']:
        android() if k=='phone' else engine(k)
