"""Optional independent fixture checks. Requires PyMuPDF, pypdf, Pillow and Poppler."""
import hashlib
import io
import json
from pathlib import Path
import subprocess

import fitz
import PIL
from PIL import Image
import pypdf

base = Path(__file__).resolve().parents[1]
records = json.loads((base / 'corpus/truth.json').read_text())
checks = []
assert len(records) == 30
for item in records:
    rel = item['file']
    path = base / 'corpus' / rel
    data = path.read_bytes()
    assert hashlib.sha256(data).hexdigest() == item['sha256']
    group = rel.split('/')[0]
    row = {'file': rel}
    if path.suffix == '.pdf':
        doc = pypdf.PdfReader(io.BytesIO(data), strict=True)
        assert len(doc.pages) == 1
        rendered = subprocess.run(['pdftoppm', '-r', '72', '-singlefile', '-png', str(path)],
                                  check=True, capture_output=True)
        assert not rendered.stderr, (rel, rendered.stderr)
        page = Image.open(io.BytesIO(rendered.stdout)).convert('RGB')
        assert page.size == (432, 360)
        text = subprocess.check_output(['pdftotext', str(path), '-'])
        assert b'Release copy' in text
        row.update(render='Poppler', singlePage=True)
        if group == 'overlay':
            assert b'FICTIONAL' in text
            with fitz.open(stream=data, filetype='pdf') as f:
                words = [w for w in f[0].get_text('words') if 'FICTIONAL' in w[4]]
                assert len(words) == 1
                x, y, right, bottom = words[0][:4]
                area = page.crop((int(x)+2, int(y)+2, int(right)-2, int(bottom)-2))
                peak = max(area.convert('L').getdata())
                assert peak <= 15, (rel, peak)
                row.update(textExtractable=True, maxCoveredLuma=peak)
        else:
            assert b'FICTIONAL' not in text
        if group == 'annotation':
            notes = [a.get_object() for a in doc.pages[0]['/Annots']]
            assert notes[0]['/F'] & 34 and 'FICTIONAL' in notes[0]['/Contents']
            if len(notes) > 1:
                assert notes[1]['/Subtype'] == '/Popup' and notes[1]['/Parent'] == notes[0]
            row.update(hiddenComment=True, popup=len(notes) > 1)
        if group == 'revision':
            assert data.count(b'%%EOF') == 2 and b'/Prev' in data
            prior = pypdf.PdfReader(io.BytesIO(data[:data.index(b'%%EOF')+6]), strict=True)
            assert 'FICTIONAL' in prior.pages[0].extract_text()
            assert 'FICTIONAL' not in doc.pages[0].extract_text()
            row.update(priorTextOnly=True)
        if group == 'form':
            fields = list(doc.get_fields().values())
            assert len(fields) == 1 and 'FICTIONAL' in (fields[0].get('/V') or fields[0].get('/DV'))
            widget = doc.pages[0]['/Annots'][0].get_object()
            assert widget['/Subtype'] == '/Widget' and widget['/F'] & 2
            row.update(hiddenWidget=True, defaultValue='/DV' in fields[0])
        if group == 'clean':
            assert not doc.get_fields() and '/Annots' not in doc.pages[0]
    else:
        im = Image.open(io.BytesIO(data))
        im.load()
        assert im.size == (96, 64)
        row.update(decoder='Pillow', size=im.size)
        if group == 'metadata':
            if path.stem == 'coordinates':
                gps = im.getexif().get_ifd(34853)
                assert len(gps[2]) == len(gps[4]) == 3
                row.update(gps=True)
            elif path.stem in ('packet', 'creator'):
                assert b'Fictional Desk' in im.info['xmp']
                row.update(xmp=True)
            else:
                assert im.info[path.stem.title()]
                row.update(text=True)
        else:
            assert not im.getexif() and not any(k in im.info for k in ('xmp','Author','Software'))
    checks.append(row)
print(json.dumps({'passed':len(checks), 'versions':{'pypdf':pypdf.__version__, 'Pillow':PIL.__version__,
      'PyMuPDF':fitz.VersionBind, 'Poppler':subprocess.run(['pdftoppm','-v'],capture_output=True,text=True).stderr.splitlines()[0]},
      'cases':checks}, indent=2))
