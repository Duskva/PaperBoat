"""Prepare a local GitHub review tree and downloadable files. No Git or network operations."""
import argparse
import re
from base64 import b64encode
from gzip import decompress
from hashlib import sha256
from shutil import copyfile
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

from prepare import dist, office_files, root, source_files, tools, version

PUBLIC = tools / 'public'
STAGE = root / 'build' / ('github-v' + version.replace('.', ''))
REPO = STAGE / 'repo'
BIN = STAGE / 'downloads'
PREFIX = f'PaperBoat-{version}-'
SHIPPING = {'Android.apk': '纸舟-安卓.apk', 'Mac.zip': '纸舟-Mac.zip',
            'Offline.html': '纸舟-免安装版.html', 'Samples.zip': '纸舟-真机测试样例.zip',
            'Source.zip': '纸舟-源码.zip'}
VENDOR = ['GPL-3.0.txt', 'libheif-LGPL.txt', 'libwebp-COPYING.txt', 'NotoSansSC-OFL.txt',
          'bundled-licenses.txt', 'libde265-1.0.15-source.zip', 'libheif-1.23.7-source.zip',
          'libheif-emscripten-1.23.7-source.zip', 'libheif-js-1.23.7-source.zip']


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def check_directory(folder, expected):
    """Refuse to mix release files with a checkout, symlinks, or stale local files."""
    assert folder.resolve() == folder, folder
    allowed_dirs = {parent for path in expected for parent in path.parents if parent.is_relative_to(folder)}
    for path in folder.rglob('*'):
        assert path.resolve() == path and not path.is_symlink(), path
        if path.is_dir():
            assert path in allowed_dirs, f'Unexpected directory: {path}'
        else:
            assert path in expected and path.is_file() and path.stat().st_nlink == 1, path


def stage_sources(files, verify):
    copies = {REPO / name: original for name, original in files.items()}
    check_directory(REPO, copies)
    for target, original in copies.items():
        if not verify:
            target.parent.mkdir(parents=True, exist_ok=True)
            copyfile(original, target)
        assert digest(target) == digest(original), target
    print('Verified source tree:', len(copies), 'files')


def stage_enhanced(target, verify):
    with ZipFile(dist / '纸舟-安卓增强实验版.zip') as archive:
        data = archive.read('纸舟-增强实验版.apk')
        if not verify:
            target.write_bytes(data)
        assert target.read_bytes() == data
    engine = set(office_files)
    engine.update('bin/soffice.' + ext + '.gz' for ext in ('data', 'data.js.metadata', 'js', 'wasm'))
    with ZipFile(target) as extra, ZipFile(BIN / (PREFIX + 'Android.apk')) as base:
        expected = set(base.namelist()) | {'assets/engine/' + name for name in engine}
        assert set(extra.namelist()) == expected and len(extra.namelist()) == len(expected)
        for name in base.namelist():
            if not name.startswith('META-INF/'):
                assert extra.read(name) == base.read(name), name
        for name in office_files:
            assert extra.read('assets/engine/' + name) == (root / 'android/office-kit' / name).read_bytes()


def stage_licenses(target, verify):
    materials = {'LICENSE': root / 'LICENSE', 'NOTICES.txt': root / 'NOTICES.txt',
                 'LICENSES.txt': root / 'build/开源许可.txt', 'HEIF.txt': PUBLIC / 'HEIF.txt',
                 'libheif-bundle.js': root / 'node_modules/libheif-js/libheif-wasm/libheif-bundle.js',
                 'replace-heif.py': PUBLIC / 'replace-heif.py'}
    materials.update({name: root / 'vendor' / name for name in VENDOR})
    with ZipFile(BIN / (PREFIX + 'Android.apk')) as apk:
        compressed = apk.read('assets/pkg/notices.bin')
    notices = decompress(compressed)
    assert notices == materials['LICENSES.txt'].read_bytes()
    assert b64encode(compressed) in (BIN / (PREFIX + 'Offline.html')).read_bytes()
    for name in ('LICENSE', 'bundled-licenses.txt'):
        assert materials[name].read_bytes().replace(b'\r\n', b'\n').strip() in notices, name
    if not verify:
        with ZipFile(target, 'w') as package:
            for name, source in materials.items():
                package.writestr(ZipInfo(name), source.read_bytes(), compress_type=ZIP_DEFLATED)
    check_zip(target, materials)


def check_zip(path, contents):
    with ZipFile(path) as archive:
        assert sorted(archive.namelist()) == sorted(contents), path
        for name, source in contents.items():
            assert archive.read(name) == source.read_bytes(), name


def stage_release(files, verify):
    assert dist.resolve() == dist
    notes = STAGE / 'RELEASE.md'
    assert notes.resolve() == notes and (not notes.exists() or notes.stat().st_nlink == 1)
    output = [BIN / (PREFIX + short) for short in [*SHIPPING, 'Android-Enhanced.apk', 'ThirdParty.zip']]
    manifest = BIN / 'SHA256SUMS.txt'
    check_directory(BIN, [*output, manifest])
    local = {name: checksum for checksum, name in (line.split('  ', 1)
             for line in (dist / 'SHA256.txt').read_text('utf8').splitlines())}
    for name in [*SHIPPING.values(), '纸舟-安卓增强实验版.zip']:
        assert digest(dist / name) == local[name], name
    check_zip(dist / SHIPPING['Source.zip'], {'PaperBoat/' + name: p for name, p in files.items()})
    if not verify:
        BIN.mkdir(parents=True, exist_ok=True)
        copyfile(PUBLIC / 'RELEASE.md', notes)
    assert digest(PUBLIC / 'RELEASE.md') == digest(notes)
    for short, name in SHIPPING.items():
        target = BIN / (PREFIX + short)
        if not verify:
            copyfile(dist / name, target)
        assert digest(target) == local[name], target
    stage_enhanced(BIN / (PREFIX + 'Android-Enhanced.apk'), verify)
    stage_licenses(BIN / (PREFIX + 'ThirdParty.zip'), verify)
    for file in output:
        if file.suffix in ('.zip', '.apk'):
            with ZipFile(file) as package:
                assert package.testzip() is None and len(set(package.namelist())) == len(package.namelist())
                for item in package.namelist():
                    assert file.name.endswith('-Enhanced.apk') or not item.lower().startswith('assets/engine/'), item
                    assert not re.search(r'(?i)(^/|\.\./|\\|\.private|\.jks|\.key$|\.p12|\.keystore|signing\.txt|adbkey)', item), item
    sums = ''.join(f'{digest(p)}  {p.name}\n' for p in sorted(output))
    if not verify:
        manifest.write_text(sums, encoding='ascii', newline='\n')
    assert manifest.read_bytes() == sums.encode('ascii')
    output.append(manifest)
    assert set(BIN.iterdir()) == set(output)
    pattern = rf'/releases/download/v{re.escape(version)}/([^)]+)\)'
    for doc in (REPO / 'README.md', notes):
        linked = {BIN / name for name in re.findall(pattern, doc.read_text('utf8'))}
        assert linked.issubset(output), linked.difference(output)
        if doc == notes:
            assert linked == set(output), set(output).difference(linked)
    for path in output:
        print(digest(path), path.stat().st_size, path.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify', action='store_true', help='Check existing files without updating the review area.')
    parser.add_argument('--source-only', action='store_true', help='Prepare or check just the source tree.')
    args = parser.parse_args()
    files = source_files()
    stage_sources(files, args.verify)
    if not args.source_only:
        stage_release(files, args.verify)


if __name__ == '__main__':
    main()
