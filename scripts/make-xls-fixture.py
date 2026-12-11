"""Generate tests/fixtures/legacy.xls (BIFF8) with xlwt.

Contains two sheets, numbers/text/dates, formulas, a merged range, a column width,
and cell styling (bold + colors) that GridMark is documented NOT to import from .xls.
Run: python3 -m venv .venv && .venv/bin/pip install xlwt && .venv/bin/python scripts/make-xls-fixture.py
"""
import datetime
import os
import struct
import xlwt
from xlwt import BIFFRecords

# xlwt always stores formula results as "empty string". Excel-written files carry the
# cached result, so patch the FORMULA record to store a numeric cached value when known.
CACHED = {}  # (sheet_marker, row, col) -> float
_orig_init = BIFFRecords.FormulaRecord.__init__


def _patched_init(self, row, col, xf_index, rpn, calc_flags=0):
    _orig_init(self, row, col, xf_index, rpn, calc_flags)
    key = (CURRENT[0], row, col)
    if key in CACHED:
        data = bytearray(self._rec_data)
        data[6:14] = struct.pack('<d', CACHED[key])
        self._rec_data = bytes(data)


BIFFRecords.FormulaRecord.__init__ = _patched_init
CURRENT = ['']

out = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures', 'legacy.xls')
wb = xlwt.Workbook(encoding='utf-8')

ws = wb.add_sheet('Budget')
bold_red = xlwt.easyxf('font: bold on, color red; pattern: pattern solid, fore_colour yellow')
date_fmt = xlwt.easyxf(num_format_str='YYYY-MM-DD')
ws.write(0, 0, 'Item', bold_red)
ws.write(0, 1, 'Cost', bold_red)
ws.write(0, 2, 'Date', bold_red)
ws.write(1, 0, 'Paper')
ws.write(1, 1, 12.5)
ws.write(1, 2, datetime.date(2024, 1, 15), date_fmt)
ws.write(2, 0, 'Ink, black "XL"')
ws.write(2, 1, 30)
ws.write(3, 0, 'Total')
ws.write(3, 1, xlwt.Formula('SUM(B2:B3)'))
ws.write(4, 0, 'Émoji ✓ ünïcode')
ws.write_merge(6, 6, 0, 2, 'Merged note')
ws.col(0).width = 256 * 24

ws2 = wb.add_sheet('Second Sheet')
ws2.write(0, 0, 'x')
ws2.write(0, 1, 2)
ws2.write(1, 0, xlwt.Formula('Budget!B2*2'))
ws2.write(0, 2, xlwt.Formula('B1+1'))  # no cached result stored
CACHED[('Budget', 3, 1)] = 42.5
CACHED[('Second Sheet', 1, 0)] = 25.0
# Records are serialised on save; route the sheet marker per worksheet.
_orig_get_biff = xlwt.Worksheet.get_biff_data


def _get_biff(self):
    CURRENT[0] = self.name
    return _orig_get_biff(self)


xlwt.Worksheet.get_biff_data = _get_biff
wb.save(out)
print('wrote', os.path.abspath(out))
