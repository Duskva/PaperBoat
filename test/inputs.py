"""Small fixed, non-sensitive regression fixtures. No user documents are read."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
from io import BytesIO
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from pypdf import PdfWriter
import shutil
import subprocess
import struct
import datetime
import sys
root=Path(__file__).resolve().parents[1]
samples=root/'test'/'fixtures'
samples.mkdir(exist_ok=True)
fonts=ZipFile(root/'vendor'/'paper-fonts.zip')
for name,weight in [('NotoSC',400),('NotoBold',700)]:
    pdfmetrics.registerFont(TTFont(name,BytesIO(fonts.read(str(weight)+'.ttf'))))
c=canvas.Canvas(str(samples/'中文.pdf'),pagesize=(720,405),invariant=1)
c.setTitle('文件转换测试')
for i,(title,para) in enumerate([('中文转换测试','纸舟文件转换'),('第二页的表格','文件保存在设备中')]):
    c.setFillColorRGB(.02,.31,.28)
    c.rect(0,340,720,65,fill=1,stroke=0)
    c.setFillColorRGB(1,1,1)
    c.setFont('NotoBold',22)
    c.drawString(40,365,'PAPER BOAT   /   0'+str(i+1))
    c.setFillColorRGB(.04,.14,.13)
    c.setFont('NotoBold',37)
    c.drawString(42,245,title)
    c.setFont('NotoSC',25)
    c.drawString(44,181,para)
    c.setFillColorRGB(.1,.35,.76)
    c.setFont('Helvetica-Bold',20)
    c.drawString(44,126,'Office  /  PDF  /  2026')
    c.setFillColorRGB(.95,.49,.30)
    c.circle(600,187,51,stroke=0,fill=1)
    if i==1:
        c.setFillColorRGB(.09,.57,.45)
        c.rect(538,166,127,50,fill=1,stroke=0)
    c.showPage()
c.save()
c=canvas.Canvas(str(samples/'ocr-source.pdf'),pagesize=(540,195),invariant=1)
c.setFont('NotoBold',28)
c.drawString(31,127,'中文文件转换测试')
c.setFont('NotoSC',23)
c.drawString(31,76,'纸舟可以离线处理文件。')
c.setFont('Helvetica',22)
c.drawString(31,26,'Paper Boat 2026')
c.showPage()
c.save()
exe=shutil.which('pdftoppm')
if exe:
    for opt,file in [('-png','scan'),('-jpeg','photo')]:
        subprocess.run([exe,'-r','180','-singlefile',opt,str(samples/'ocr-source.pdf'),str(samples/file)],check=True)
    c=canvas.Canvas(str(samples/'扫描件.pdf'),pagesize=(540,195),invariant=1)
    c.drawImage(str(samples/'photo.jpg'),0,0,540,195)
    c.showPage()
    c.save()
    sys.path.insert(0,str(root/'tools'/'photocheck'))
    import pillow_heif
    from PIL import Image
    pillow_heif.register_heif_opener()
    with Image.open(samples/'photo.jpg') as photo:
        photo.save(samples/'photo.heic',quality=80)
w=PdfWriter(clone_from=samples/'中文.pdf')
w.encrypt('fixture-only')
w.write(samples/'password.pdf')
(samples/'坏文件.pdf').write_bytes(b'not a valid document')
(samples/'坏文件.pptx').write_bytes(b'PK\x03\x04bad archive')
(samples/'empty.ppt').write_bytes(b'')
# Minimal OOXML spreadsheet to exercise CJK, merged cells, landscape and fit width.
ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
off='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
rel='http://schemas.openxmlformats.org/package/2006/relationships'
with ZipFile(samples/'中文表格.xlsx','w',compression=ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
    z.writestr('_rels/.rels',f'<Relationships xmlns="{rel}"><Relationship Id="rId1" Type="{off}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
    z.writestr('xl/workbook.xml',f'<workbook xmlns="{ns}" xmlns:r="{off}"><sheets><sheet name="采购清单" sheetId="1" r:id="rId1"/></sheets></workbook>')
    z.writestr('xl/_rels/workbook.xml.rels',f'<Relationships xmlns="{rel}"><Relationship Id="rId1" Type="{off}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
    cells=[['月份','文件转换','第一组','第二组','第三组','第四组','合计'],['十月','演示文稿','2','3','4','5','14'],['十一月','文字文档','8','10','12','14','44']]
    table=''
    for i,row in enumerate(cells,1):
        table+=f'<row r="{i}">'+''.join(f'<c r="{chr(65+j)}{i}" t="inlineStr"><is><t>{val}</t></is></c>' for j,val in enumerate(row))+'</row>'
    z.writestr('xl/worksheets/sheet1.xml',f'<worksheet xmlns="{ns}"><dimension ref="A1:G3"/><cols><col min="1" max="7" width="25" customWidth="1"/></cols><sheetData>{table}</sheetData></worksheet>')
print('Fixtures:',len(list(samples.iterdir())))
