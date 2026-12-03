import csv
import json
import argparse
import shutil
import subprocess
import zipfile
import xml.etree.ElementTree as ET
from urllib.request import urlopen
from datetime import date, time
from pathlib import Path

import xlsxwriter
from openpyxl import Workbook, load_workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.comments import Comment
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table, TableStyleInfo

OUT = Path(__file__).resolve().parent / 'out'
REPO = Path(__file__).resolve().parents[2]
CORPUS = OUT / 'corpus'
for name in ('corpus', 'saved'):
    shutil.rmtree(OUT / name, ignore_errors=True)
for name in ('corpus.json', 'corpus.md', 'roundtrip.ndjson', 'results.json', 'results.md', 'scoreboard.md', 'formula-probes.json'):
    (OUT / name).unlink(missing_ok=True)
CORPUS.mkdir(parents=True)
parser = argparse.ArgumentParser()
parser.add_argument('--only', help='comma-separated corpus file ids')
parser.add_argument('--skip-large', action='store_true')
args = parser.parse_args()
selected = set(args.only.split(',')) if args.only else None
PIN = 'd59b62380432080f833e2a87068c33b2255452d9'
items = []


def record(name, content, origin='Generated', **extra):
    items.append(dict(file=name, content=content, origin=origin, **extra))
    return CORPUS / name


def book(name, title, headers, rows, content):
    wb = Workbook()
    ws = wb.active
    ws.title = title
    ws.append(headers)
    for row in rows:
        ws.append(row)
    return wb, ws, record(name + '.xlsx', content)


def formulas(name, title, headers, rows, content):
    """Each formula tuple carries a realistic stored Excel calculation result."""
    with xlsxwriter.Workbook(record(name + '.xlsx', content)) as wb:
        ws = wb.add_worksheet(title)
        ws.write_row(0, 0, headers)
        date_fmt = wb.add_format({'num_format': 'yyyy-mm-dd'})
        time_fmt = wb.add_format({'num_format': 'hh:mm'})
        duration_fmt = wb.add_format({'num_format': '[h]:mm'})
        formats = {'date': date_fmt, 'clock': time_fmt, 'duration': duration_fmt}
        for r, row in enumerate(rows, 1):
            for c, value in enumerate(row):
                if isinstance(value, tuple):
                    expr, cache, *style = value
                    ws.write_formula(r, c, expr, formats[style[0]] if style else None, cache)
                elif isinstance(value, (date, time)):
                    ws.write_datetime(r, c, value, date_fmt if isinstance(value, date) else time_fmt)
                elif value is not None:
                    ws.write(r, c, value)


def set_formula_cache(path, cell, value):
    sheet_path = 'xl/worksheets/sheet1.xml'
    ns = {'main': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    ET.register_namespace('', ns['main'])
    temp = path.with_suffix('.cached.xlsx')
    with zipfile.ZipFile(path) as source, zipfile.ZipFile(temp, 'w') as target:
        for item in source.infolist():
            data = source.read(item.filename)
            if item.filename == sheet_path:
                root = ET.fromstring(data)
                formula_cell = root.find(f".//main:c[@r='{cell}']", ns)
                formula_cell.find('main:v', ns).text = str(value)
                data = ET.tostring(root, encoding='utf-8', xml_declaration=True)
            target.writestr(item, data)


for name, source, desc in [
    ('01-sheet-invoice.xlsx', 'tests/fixtures/excel/invoice.xlsx', 'Merged invoice title, five calculated amounts, US dollar format and SUM total. The identical Work fixture was counted once.'),
    ('02-sheet-save.xlsx', 'tests/fixtures/excel/n24-original.xlsx', 'Existing-file Save fixture with a locale-specific Japanese date number format.'),
    ('03-sheet-messy.xlsx', 'acceptance/j3-interop/fixtures/messy.xlsx', 'Existing J3 irregular worksheet fixture.'),
    ('04-sheet-merged-note.xlsx', 'acceptance/j3-interop/fixtures/merged-note.xlsx', 'Existing J3 merged-cell fixture.'),
]:
    shutil.copyfile(REPO / source, record(name, desc, f'Sheet 30b4d65 `{source}`'))

for name, source, desc in [
    ('05-work-household.xlsx', 'runtime/tests/excel_samples/household.xlsx', 'Household expense workbook.'),
    ('07-work-contacts.xlsx', 'runtime/tests/excel_samples/contacts.xlsx', 'Contacts workbook.'),
    ('08-work-two-sheets.xlsx', 'tests/fixtures/interop/ordinary-two-sheet.xlsx', 'Ordinary two-sheet import fixture.'),
    ('09-work-cross-sheet.xlsx', 'tests/fixtures/interop/reference-two-sheet.xlsx', 'Cross-sheet fixture with simple formulas.'),
]:
    full = 'packages/browser-client/' + source
    if selected and name[:2] not in selected:
        continue
    target = record(name, desc, f'Work d59b6238 `{full}`')
    url = f'https://raw.githubusercontent.com/nurockplayer/tachiko-work/{PIN}/{full}'
    with urlopen(url) as response, target.open('wb') as output:
        shutil.copyfileobj(response, output)

formulas('06-travel-expenses', 'Expenses', ['Receipt', 'Date', 'Expense', 'Claimed', 'Paid', 'Outstanding'], [
    ['R-202', date(2026, 11, 18), 'Train', 91.5, 42.0, ('=D2-E2', 49.5)],
    ['R-207', date(2026, 11, 20), 'Hotel', 173.8, 173.8, ('=D3-E3', 0)],
    ['R-224', date(2026, 11, 23), 'Taxi', 24.3, 0, ('=D4-E4', 24.3)],
], 'Travel expense reimbursement ledger with a fill-down arithmetic formula and date column.')

wb, ws, dst = book('10-department-budget', 'Budget', ['Cost centre', 'Budget', 'Spent', 'Used', 'Review'], [
    ['Facilities', 200000, 143294, .71647, date(2026, 6, 30)],
    ['IT', 540000, 485912, .899837, date(2026, 7, 31)],
    ['Training', 80000, -1550, -.019375, None],
], 'Department budget with accounting, percent, custom date, widths, and a styled heading.')
for c in ws[1]:
    c.font = Font(bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor='123E63')
for row in ws.iter_rows(min_row=2):
    for cell in row[1:3]:
        cell.number_format = '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)'
    row[3].number_format = '0.0%'
    row[4].number_format = 'ddd, d mmm yyyy'
ws.column_dimensions['A'].width = 25
ws.column_dimensions['E'].width = 24
wb.save(dst)

for number, kind in [(11, '見積書'), (12, '請求書')]:
    wb = Workbook()
    ws = wb.active
    ws.title = kind
    ws.merge_cells('A1:E1')
    ws['A1'] = kind
    ws['A1'].font = Font(bold=True, size=22)
    ws['A1'].alignment = Alignment(horizontal='center')
    ws.merge_cells('A2:C2')
    ws['A2'], ws['E2'] = '株式会社さくら 御中', date(2026, 11, 30)
    ws.append([])
    ws.append(['品目', '数量', '単価', '税率', '金額'])
    ws.append(['保守サービス', 2, 15000, .1, 30000])
    ws.append(['資料印刷', 5, 1200, .1, 6000])
    ws.append(['合計', None, None, None, '=SUM(E5:E6)'])
    for row in ws.iter_rows(min_row=5, max_row=7):
        for c in [row[2], row[4]]:
            c.number_format = '"¥"#,##0;[Red]"¥"-#,##0'
        row[3].number_format = '0%'
    for c in ws[4]:
        c.font = Font(bold=True)
        c.border = Border(bottom=Side(style='thin'))
    ws.column_dimensions['A'].width = 25
    ws.print_area = 'A1:E7'
    ws.print_options.horizontalCentered = True
    dst = record(f'{number}-{kind}.xlsx', 'Japanese customer document, merged title and address, print area, ¥, tax percent and cached SUM total.')
    wb.save(dst)
    set_formula_cache(dst, 'E7', 36000)

formulas('13-sales-formulas', 'Sales', ['Item', 'Qty', 'Price', 'Region', 'Month', 'Total East', 'Legacy lookup', 'Modern lookup', 'Band', 'Net', 'Period', 'Month start'], [
    ['Paper', 4, 35.7, 'East', 'Nov', ('=SUMIFS(C2:C4,D2:D4,"East",E2:E4,"Nov")', 78.2),
     ('=VLOOKUP(A2,A$2:C$4,3,FALSE)', 35.7), ('=_xlfn.XLOOKUP(A2,A$2:A$4,C$2:C$4)', 35.7),
     ('=IF(B2>=4,"Bulk","Retail")', 'Bulk'), ('=ROUND(B2*C2,0)', 143),
     ('=TEXT(L2,"mmm yyyy")', 'Nov 2026'), ('=DATE(2026,11,1)', 46327, 'date')],
    ['Pens', 3, 42.5, 'East', 'Nov'], ['Folders', 2, 50.5, 'West', 'Nov'],
], 'Sales report with cached SUMIFS, VLOOKUP, XLOOKUP, IF, ROUND, TEXT and DATE results.')

formulas('14-timesheet', 'Timesheet', ['Employee', 'Date', 'Start', 'Finish', 'Break', 'Hours', 'Decimal hours'], [
    ['Sato', date(2026, 11, 16), time(9), time(17, 30), time(1), ('=D2-C2-E2', .3125, 'duration'), ('=F2*24', 7.5)],
    ['Lin', date(2026, 11, 17), time(8, 30), time(18), time(0, 45), ('=D3-C3-E3', 8.75/24, 'duration'), ('=F3*24', 8.75)],
], 'Timesheet with real Excel time serials, [h]:mm elapsed time and arithmetic with cached results.')

for number, feature in [(15, 'validation'), (16, 'conditional-format'), (17, 'table'), (18, 'frozen'), (19, 'hidden'), (20, 'notes-links'), (21, 'chart')]:
    wb, ws, dst = book(f'{number}-{feature}', 'Inventory', ['SKU', 'Warehouse', 'Available', 'Reorder'], [
        ['SKU-004', 'Tokyo', 11, 5], ['SKU-021', 'Osaka', 3, 10], ['SKU-035', 'Tokyo', 19, 4],
    ], {
        'validation': 'Warehouse drop-down with a Stop error and input prompt.',
        'conditional-format': 'Conditional red fill when stock is below a row-relative reorder point.',
        'table': 'Named Excel ListObject, banded rows and header filter.',
        'frozen': 'Frozen first column and header row, plus a worksheet filter.',
        'hidden': 'Hidden row and column with retained inventory data.',
        'notes-links': 'A cell note and an HTTPS hyperlink with a tooltip.',
        'chart': 'Embedded stock bar chart referencing the inventory range.',
    }[feature])
    if feature == 'validation':
        rule = DataValidation(type='list', formula1='"Tokyo,Osaka,Nagoya"', showErrorMessage=True, showInputMessage=True)
        rule.errorTitle, rule.error, rule.errorStyle = 'Warehouse', 'Choose a listed warehouse.', 'stop'
        rule.promptTitle, rule.prompt = 'Warehouse', 'Pick the storage site.'
        rule.add('B2:B4')
        ws.add_data_validation(rule)
    elif feature == 'conditional-format':
        ws.conditional_formatting.add('C2:C4', CellIsRule(operator='lessThan', formula=['D2'], fill=PatternFill('solid', fgColor='FFC7CE')))
    elif feature == 'table':
        table = Table(displayName='WarehouseStock', ref='A1:D4')
        table.tableStyleInfo = TableStyleInfo(name='TableStyleMedium2', showRowStripes=True)
        ws.add_table(table)
    elif feature == 'frozen':
        ws.freeze_panes = 'B2'
        ws.auto_filter.ref = 'A1:D4'
    elif feature == 'hidden':
        ws['B4'] = None
        ws.row_dimensions[3].hidden = True
        ws.column_dimensions['D'].hidden = True
    elif feature == 'notes-links':
        ws['C3'].comment = Comment('Stock is held for a customer order.', 'Warehouse Desk')
        ws['B2'].hyperlink = 'https://example.org/stock/Tokyo'
        ws['B2'].hyperlink.tooltip = 'Warehouse stock record'
    elif feature == 'chart':
        chart = BarChart()
        chart.title = 'Units on hand'
        chart.add_data(Reference(ws, min_col=3, min_row=1, max_row=4), titles_from_data=True)
        chart.set_categories(Reference(ws, min_col=1, min_row=2, max_row=4))
        ws.add_chart(chart, 'F2')
    wb.save(dst)

with xlsxwriter.Workbook(record('22-pivot-like.xlsx', 'Source transactions and a manually built SUMIFS sales-by-region summary, with cached totals.')) as wb:
    tx = wb.add_worksheet('Transactions')
    summary = wb.add_worksheet('By region')
    for r, row in enumerate([['Region', 'Rep', 'Amount'], ['East', 'Lee', 125], ['West', 'Mori', 25], ['East', 'Chen', 70]]):
        tx.write_row(r, 0, row)
    summary.write_row(0, 0, ['Region', 'Revenue'])
    for r, region, cache in [(2, 'East', 195), (3, 'West', 25)]:
        summary.write(r-1, 0, region)
        summary.write_formula(r-1, 1, f'=SUMIFS(Transactions!$C$2:$C$4,Transactions!$A$2:$A$4,A{r})', None, cache)

with xlsxwriter.Workbook(record('23-named-ranges.xlsx', 'Named tax-rate cell and rate list, a formula that uses the named cell and a second sheet.')) as wb:
    quote = wb.add_worksheet('Quote')
    rates = wb.add_worksheet('Rates')
    rates.write_row(0, 0, ['Rate plan', 'Value'])
    rates.write_row(1, 0, ['Standard', .10])
    rates.write_row(2, 0, ['Reduced', .08])
    wb.define_name('TaxRate', '=Rates!$B$2')
    wb.define_name('RatePlans', '=Rates!$A$2:$A$3')
    quote.write_row(0, 0, ['Service', 'Subtotal', 'Tax'])
    quote.write_row(1, 0, ['Support', 15000])
    quote.write_formula('C2', '=B2*TaxRate', None, 1500)

with xlsxwriter.Workbook(record('24-title-and-total.xlsx', 'Department title above the header, blank spacer, two data rows and a cached Total row.')) as wb:
    ws = wb.add_worksheet('Travel')
    ws.write('A1', 'November travel approvals')
    ws.write_row('A3', ['Trip', 'Amount', 'Approver'])
    ws.write_row('A4', ['Kyoto meeting', 35000, 'L. Chen'])
    ws.write_row('A5', ['Sendai visit', 27000])
    ws.write('A6', 'Total')
    ws.write_formula('B6', '=SUM(B4:B5)', None, 62000)

if not args.skip_large:
    wb, ws, dst = book('25-warehouse-20000', 'Transactions', ['Record ID', 'Units', 'Zone'], (
        (f'STK-{i:05d}', i % 401, ['East', 'West', 'North'][i % 3]) for i in range(1, 20001)
    ), '20,000 data rows, three plain scalar columns, no styles or formulas.')
    wb.save(dst)

for name, encoding, delimiter, rows, desc in [
    ('26-shift-jis', 'shift_jis', ',', [['取引先', '数量', '担当'], ['株式会社青空', 12, '佐藤'], ['東京倉庫', 9, '山田']], 'Japanese stock orders in Shift_JIS.'),
    ('27-big5', 'big5', ',', [['客戶', '數量', '備註'], ['台北商行', 20, '請先確認'], ['新竹門市', 11, '本月交貨']], 'Taiwanese stock orders in Big5.'),
    ('28-utf8-bom', 'utf-8-sig', ',', [['Staff ID', 'Name', 'Date'], ['00019', 'María', '2026-11-22'], ['00024', '鈴木', '2026-11-23']], 'UTF-8 BOM export with leading-zero IDs, Unicode names and ISO dates.'),
    ('29-semicolon', 'utf-8', ';', [['Item', 'Price', 'City'], ['Coffee', '12,50', 'Lyon'], ['Filters', '8,95', 'Metz']], 'Semicolon CSV with decimal commas.'),
    ('30-quoted-newlines', 'utf-8', ',', [['Customer', 'Note', 'Count'], ['Northside', 'Call first\nUse side door, please', 2], ['West End', 'Leave with "Reception"', 3]], 'Quoted multiline note, embedded comma and escaped quote.'),
]:
    target = record(name + '.csv', desc, encoding=encoding, delimiter=delimiter)
    with target.open('w', encoding=encoding, newline='') as output:
        csv.writer(output, delimiter=delimiter).writerows(rows)

def provenance(entry):
    if not entry['file'].endswith('.xlsx') or entry['origin'] == 'Generated':
        return ''
    wb = load_workbook(CORPUS / entry['file'])
    details = ', '.join(f'{ws.title} {ws.max_row}×{ws.max_column}, '
                        f'{sum(cell.data_type == "f" for row in ws.iter_rows() for cell in row)} formulas' for ws in wb)
    wb.close()
    return f' Worksheets and used dimensions: {details}.'


if selected:
    items = [item for item in items if item['file'][:2] in selected]
    for path in CORPUS.iterdir():
        if path.name[:2] not in selected:
            path.unlink()
items.sort(key=lambda item: item['file'])
(OUT / 'corpus.json').write_text(json.dumps(items, ensure_ascii=False, indent=2) + '\n')
(OUT / 'corpus.md').write_text(
    '# Workbook corpus\n\n25 XLSX and 5 CSV files. Eight XLSX files are reused verbatim from the pinned repositories. '
    'Work #579’s pinned `crates/storage/tests/fixtures/format-freeze/` fixtures exercise `.ro` storage and are outside the Excel file corpus.\n\n'
    '| File | What it contains | Origin |\n|---|---|---|\n' + ''.join(
        f"| `{item['file']}` | {item['content']}{provenance(item)} | {item['origin']} |\n" for item in items
    )
)
