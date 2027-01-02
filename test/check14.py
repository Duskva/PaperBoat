"""Independently verify the real PDF and Excel downloads from test/version14.mjs."""
import argparse
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from openpyxl import load_workbook
from pypdf import PdfReader


BUILD = Path(__file__).resolve().parents[1] / "build"


def page_signature(page):
    return (tuple(page.mediabox), tuple(page.cropbox), page.rotation,
            page.extract_text(), page.get_contents().get_data())


def check_chapters(path, source, titles, lengths):
    expected = [f"{i:02d}-{title}.pdf" for i, title in enumerate(titles, 1)]
    cursor = 0
    with ZipFile(path) as archive:
        assert archive.testzip() is None, path
        assert archive.namelist() == expected, (path, archive.namelist())
        for name, count in zip(expected, lengths, strict=True):
            part = PdfReader(BytesIO(archive.read(name)), strict=True)
            assert len(part.pages) == count, (path, name, len(part.pages))
            for page in part.pages:
                assert page_signature(page) == source[cursor], (path, name, cursor + 1)
                cursor += 1
    assert cursor == len(source), (path, cursor)
    print(path.name, lengths, "names, page order, geometry, text and drawing streams OK")


def expected_table(page, numbers):
    # Fixed independent expectations from the two stationery orders in table.pdf.
    yield ("编号", "品名", "数量", "金额（元）", "折扣")
    for i, (item, count, amount, discount) in enumerate([
        ("素描本", 10, "1,280.50", "10%"),
        ("铅笔", 48, "96.00", None),
        ("水彩颜料", 8, "256.80", "5%"),
        ("橡皮", 16, "32.00", "0%"),
    ], 1):
        qty = count * page
        if numbers:
            amount = float(amount.replace(",", ""))
            if discount is not None:
                discount = int(discount[:-1]) / 100
        else:
            qty = str(qty)
        yield (f"00{page}{i}", item, qty, amount, discount)


def check_tables(path, pages, numbers):
    with ZipFile(path) as archive:
        assert archive.testzip() is None, path
    book = load_workbook(path, data_only=False)
    try:
        assert book.sheetnames == [f"第 {n} 页" for n in pages], (path, book.sheetnames)
        for sheet, page in zip(book.worksheets, pages, strict=True):
            label = (path, sheet.title)
            assert sheet.calculate_dimension() == "A1:E5", label
            assert sheet.auto_filter.ref == "A1:E5" and sheet.freeze_panes == "A2", label
            for row, expected in zip(sheet.rows, expected_table(page, numbers), strict=True):
                for cell, value in zip(row, expected, strict=True):
                    where = (*label, cell.coordinate)
                    assert cell.value == value, (*where, cell.value, value)
                    if value is not None:
                        kind = "s" if isinstance(value, str) else "n"
                        assert cell.data_type == kind, (*where, cell.data_type, kind)
            if numbers:
                assert sheet["D2"].number_format == "#,##0.00", label
                for ref in ("E2", "E4", "E5"):
                    assert sheet[ref].number_format == "0%", (*label, ref)
    finally:
        book.close()
    print(path.name, pages, "sheet order, cells, number formats, blank vs zero and filters OK")


if __name__ == "__main__":
    flags = argparse.ArgumentParser()
    flags.add_argument("--release", action="store_true", help="Check downloads from the shipped HTML")
    args = flags.parse_args()
    original = PdfReader(BUILD / "v14-samples" / "bookmarks.pdf", strict=True)
    source = [page_signature(page) for page in original.pages]
    assert len(source) == 5 and len({p[3] for p in source}) == 5
    for browser in ("chrome", "webkit"):
        folder = BUILD / "v14" / (browser + ("-release" if args.release else ""))
        print(folder)
        check_chapters(folder / "chapters.zip", source,
                       ["前言", "01 纸张尺寸", "02 纸张克重", "03 折页定位", "04 检查成品"],
                       [1, 1, 1, 1, 1])
        check_chapters(folder / "level1.zip", source,
                       ["前言", "第一章 选纸", "第二章 装订"], [1, 2, 2])
        check_tables(folder / "tables.xlsx", [2, 1], numbers=True)
        check_tables(folder / "strings.xlsx", [1], numbers=False)
