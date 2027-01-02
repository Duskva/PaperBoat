"""Prepare static, compact fonts for the in-memory PDF writer. Requires fonttools."""
from pathlib import Path
import sys
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'tools/python'))
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import Glyph
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.subset import Subsetter, Options
from fontTools import subset
import logging
logging.getLogger('fontTools').setLevel(logging.ERROR)
v = ROOT/'vendor'
with ZipFile(v/'paper-fonts.zip','w',compression=ZIP_DEFLATED, compresslevel=9) as z:
    for wt in (400,700):
        f=TTFont(v/'NotoSansSC.ttf')
        instantiateVariableFont(f,{'wght': wt},inplace=True,overlap=False,updateFontNames=True)
        opt=Options()
        opt.hinting = False
        opt.layout_features = []
        opt.name_IDs = ['*']
        opt.name_languages = ['*']
        # Keep all mapped ideographs, punctuation and Latin glyphs, discard unused variants.
        job=Subsetter(options=opt)
        job.populate(unicodes=set(f.getBestCmap()))
        job.subset(f)
        # The layout engine inserts U+200B between slide objects. A missing
        # zero-width glyph can otherwise appear as a box on empty slides.
        order = f.getGlyphOrder()
        for n in (0x200b,0x200c,0x200d,0x2060,0xfeff):
            if n in f.getBestCmap(): continue
            glyph = 'uni%04X' % n
            f['glyf'][glyph] = Glyph()
            f['hmtx'].metrics[glyph] = (0,0)
            if 'vmtx' in f:
                f['vmtx'].metrics[glyph]=(0,0)
            for t in f['cmap'].tables:
                if t.isUnicode() and t.format in (4,12):
                    t.cmap[n]=glyph
        outfile=BytesIO()
        f.save(outfile)
        z.writestr(str(wt)+'.ttf',outfile.getvalue())
        print(wt, 'glyphs', len(f.getBestCmap()),'bytes',len(outfile.getvalue()), flush=True)
        f.close()
