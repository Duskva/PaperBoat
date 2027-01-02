"""Public, deterministic test documents for PDF chapters and tables."""
from pathlib import Path
from zipfile import ZipFile
from io import BytesIO
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor as color

root=Path(__file__).resolve().parents[1]
out=root/'build/v14-samples'
out.mkdir(parents=True,exist_ok=True)
with ZipFile(root/'vendor/paper-fonts.zip') as fonts:
    for w in (400,700):
        pdfmetrics.registerFont(TTFont('SC'+str(w),BytesIO(fonts.read(str(w)+'.ttf'))))
ink='#153939'
green='#00775F'
pale='#E6F5F0'
muted='#496663'
def label(x,y,text,size=13,fill=ink,bold=False,right=False):
    c.setFillColor(color(fill))
    c.setFont('SC700' if bold else 'SC400',size)
    (c.drawRightString if right else c.drawString)(x,y,text)

def header(title,num):
    label(34,383,'纸舟    /    PAPERBOAT',12,green,True)
    label(606,383,f'示例文档    /    0{num}',11,muted,right=True)
    c.setStrokeColor(color('#C1D9D3'))
    c.line(34,367,606,367)
    label(34,325,title,24,ink,True)
def canvas(name):
    pdf=Canvas(str(out/name),pagesize=(640,430),invariant=1)
    pdf.setTitle('纸舟 1.4 · 离线转换样例')
    pdf.setAuthor('PaperBoat')
    return pdf

c=canvas('bookmarks.pdf')
chapters=[
 ('前言','本手册介绍纸张选择和装订方法。','第 1 页在书签之前，分章时保留为前言。'),
 ('第一章  选纸','01    纸张尺寸','先确定成品的长宽，再留出裁切和装订余量。'),
 ('第一章  选纸','02    纸张克重','克重表示每平方米纸张的质量，单位为克。'),
 ('第二章  装订','03    折页定位','将纸张对齐，沿中线轻压，检查页码顺序。'),
 ('第二章  装订','04    检查成品','摊开书页，检查装订位置、页边距和完整性。')]
for i,(title,part,body) in enumerate(chapters,1):
    if i>1:
        c.bookmarkPage(f'p{i}')
        if i in (2,4):
            c.bookmarkPage(f'chapter{i}')
            c.addOutlineEntry(title,f'chapter{i}',level=0)
        c.addOutlineEntry(part,f'p{i}',level=1)
    header(title,i)
    label(34,234,part,20,green,True)
    label(34,193,body,16)
    label(34,43,'手工书制作指南    /    书签分章练习',12,muted)
    c.showPage()
c.save()

c=canvas('table.pdf')
for i in (1,2):
    header(['一月文具采购明细','二月文具采购明细'][i-1],i)
    rows=[['编号','品名','数量','金额（元）','折扣'],
          [f'00{i}1','素描本',str(10*i),'1,280.50','10%'],
          [f'00{i}2','铅笔',str(48*i),'96.00',''],
          [f'00{i}3','水彩颜料',str(8*i),'256.80','5%'],
          [f'00{i}4','橡皮',str(16*i),'32.00','0%']]
    edges=[34,127,281,377,512,606]
    for j,row in enumerate(rows):
        y=260-40*j
        c.setFillColor(color(green if not j else pale if j%2==0 else '#FFFFFF'))
        c.rect(34,y,572,40,stroke=0,fill=1)
        for k,cell in enumerate(row):
            if cell:
                right=k>=2
                label(edges[k+1]-16 if right else edges[k]+16,y+14,cell,14,'#FFFFFF' if not j else ink,not j,right)
    if i==1:
        c.setLineWidth(.55)
        c.setStrokeColor(color('#A8CAC1'))
        for x in edges:c.line(x,100,x,300)
        for y in range(100,301,40):c.line(34,y,606,y)
    label(34,49,'示例数据仅供测试。编号需保留前导零，空白表示未提供折扣。',11,muted)
    c.showPage()
c.save()
print('Built bookmarks.pdf and table.pdf')
