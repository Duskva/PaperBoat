"""Fetch the five optional Apache POI regression test inputs for the browser suite."""
from pathlib import Path
from urllib.request import urlopen
from hashlib import sha256
base='https://raw.githubusercontent.com/apache/poi/trunk/test-data/'
inputs={
    'slideshow/basic_test_ppt_file.ppt':'E8FD4C38AD72CE3735ACBCA0B60DD5870FB60F819C169E3947D166F4F1BCC79D',
    'slideshow/sample.pptx':'108D7219130A8460298896F45FF777DFE52B8B5527A4B4628B10731ED01D6A8E',
    'document/simple.doc':'4876E828E62D490FA188C7C4E47013E2E0DFDF02F5903DFD374BC0D2B2049CA1',
    'spreadsheet/Simple.xls':'2B5EC8298BACFFDCA61C50F6F7607DA0A4E63CF76FA011C62F203E6A66BC072A',
    'spreadsheet/SampleSS.xlsx':'44F1B6EF310C370D4902EE3452E6174DA25A67BDB09F47850D51B3287CB3DB71',
}
out=Path(__file__).resolve().parent/'fixtures'
out.mkdir(exist_ok=True)
for rel,digest in inputs.items():
    dest=out/Path(rel).name
    if dest.exists() and sha256(dest.read_bytes()).hexdigest().upper()==digest:
        print('verified',dest.name)
        continue
    with urlopen(base+rel,timeout=35) as src:
        data=src.read(1024*1024)
    if sha256(data).hexdigest().upper()!=digest:
        raise ValueError('Upstream fixture changed. Review it before updating digest for '+dest.name)
    dest.write_bytes(data)
    print('verified',dest.name)
