# 공유용 압축 파일을 만든다: python tools/pack.py
import pathlib
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
files = [p for d in ('extension', 'helper', 'docs') for p in sorted((root / d).rglob('*')) if p.is_file()]
files += [root / n for n in ('start.bat', 'autostart-on.bat', 'autostart-off.bat', 'update.bat', 'README.md')]
out = root / 'dist' / 'taobao-translator.zip'
out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for p in files:
        z.write(p, p.relative_to(root).as_posix())
        print(p.relative_to(root).as_posix())
