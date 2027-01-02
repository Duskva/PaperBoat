"""Replace only the independent HEIF library in an offline HTML or heif.bin."""
import argparse
from base64 import b64decode, b64encode
from gzip import compress, decompress
from pathlib import Path

def replace(source, replacement):
    original = Path(__file__).with_name("libheif-bundle.js").read_bytes()
    content = decompress(source)
    if not content.startswith(original + b"\n;\n") or not replacement:
        raise ValueError("Expected the bundled HEIF module and a nonempty replacement")
    return compress(replacement + content[len(original):], mtime=0)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("replacement", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = args.input.read_bytes()
    module = args.replacement.read_bytes()
    if args.input.suffix.lower() == ".html":
        marker = b'<script type="application/octet-stream" id="data-heif">'
        if data.count(marker) != 1:
            raise ValueError("Expected one data-heif block")
        start = data.index(marker) + len(marker)
        end = data.index(b"</script>", start)
        data = data[:start] + b64encode(replace(b64decode(data[start:end], validate=True), module)) + data[end:]
    else:
        data = replace(data, module)
    with args.output.open("xb") as f:
        f.write(data)

if __name__ == "__main__":
    main()
