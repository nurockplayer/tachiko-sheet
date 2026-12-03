import csv
import json
import sys
from collections import Counter
from datetime import date, datetime, time, timedelta
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

OUT = Path(__file__).resolve().parent / 'out'


def atom(value):
    if type(value).__name__ == 'ArrayFormula':
        return value.text, tuple(sorted((key, atom(item)) for key, item in vars(value).items() if key != 'text'))
    if isinstance(value, datetime):
        return value.date().isoformat() if value.time() == time() else value.isoformat()
    if isinstance(value, (date, time)):
        return value.isoformat()
    if isinstance(value, timedelta):
        return str(value)
    return value


def inventory(file):
    data = {key: {} for key in (
        'cells', 'formulas', 'formats', 'style', 'merges', 'widths', 'row heights', 'hidden rows', 'hidden columns',
        'validation', 'conditional formatting', 'charts', 'tables', 'freeze panes', 'filters', 'names', 'notes',
        'hyperlinks', 'print area', 'print layout', 'sheet visibility', 'cell errors',
    )}
    wb = load_workbook(file)
    data['sheets'] = list(wb.sheetnames)
    for name, definition in wb.defined_names.items():
        data['names'][name] = definition.attr_text
    for ws in wb:
        title = ws.title

        def at(key):
            return f'{title}!{key}'

        for name, definition in ws.defined_names.items():
            data['names'][at(name)] = definition.attr_text
        for row in ws.iter_rows():
            for cell in row:
                key = at(cell.coordinate)
                value = atom(cell.value)
                if value is not None:
                    data['cells'][key] = value
                if cell.data_type == 'f':
                    data['formulas'][key] = value
                if cell.data_type == 'e':
                    data['cell errors'][key] = value
                if cell.number_format != 'General':
                    data['formats'][key] = cell.number_format
                style = {}
                color = cell.font.color
                if cell.font.bold:
                    style['bold'] = True
                if cell.font.italic:
                    style['italic'] = True
                if cell.font.sz and cell.font.sz != 11:
                    style['font size'] = cell.font.sz
                if color and color.type == 'rgb':
                    style['font color'] = color.rgb[-6:]
                if cell.fill.patternType:
                    style['fill'] = (cell.fill.patternType, str(cell.fill.fgColor.value)[-6:])
                if cell.alignment.horizontal or cell.alignment.vertical or cell.alignment.wrap_text:
                    style['alignment'] = (cell.alignment.horizontal, cell.alignment.vertical, cell.alignment.wrap_text)
                sides = {side: attr.style for side in ('left', 'right', 'top', 'bottom') if (attr := getattr(cell.border, side)) and attr.style}
                if sides:
                    style['borders'] = sides
                if style:
                    data['style'][key] = style
                if cell.comment:
                    data['notes'][key] = (cell.comment.text, cell.comment.author)
                if cell.hyperlink:
                    data['hyperlinks'][key] = (cell.hyperlink.target, cell.hyperlink.location, cell.hyperlink.tooltip)
        for merged in ws.merged_cells.ranges:
            data['merges'][at(str(merged))] = str(merged)
        for col, dim in ws.column_dimensions.items():
            if dim.width is not None:
                data['widths'][at(col)] = dim.width
            if dim.hidden:
                data['hidden columns'][at(col)] = (dim.min, dim.max)
        for row, dim in ws.row_dimensions.items():
            if dim.height is not None:
                data['row heights'][at(row)] = dim.height
            if dim.hidden:
                data['hidden rows'][at(row)] = True
        for i, rule in enumerate(ws.data_validations.dataValidation):
            data['validation'][at(f'{rule.sqref} ({i+1})')] = (rule.type, rule.formula1, rule.formula2, rule.error, rule.prompt, rule.showErrorMessage)
        for definition in ws.conditional_formatting:
            data['conditional formatting'][at(str(definition.sqref))] = [
                (rule.type, rule.operator, rule.formula, rule.dxfId) for rule in ws.conditional_formatting[definition]
            ]
        for i, chart in enumerate(ws._charts):
            anchor = getattr(chart.anchor, '_from', None)
            series = [series.val.numRef.f if getattr(getattr(series, 'val', None), 'numRef', None) else None for series in chart.series]
            data['charts'][at(i + 1)] = (type(chart).__name__, (anchor.row, anchor.col) if anchor else str(chart.anchor), series)
        for table in ws.tables.values():
            data['tables'][at(table.name)] = (table.ref, table.tableStyleInfo.name if table.tableStyleInfo else None, table.autoFilter.ref if table.autoFilter else None)
        if ws.freeze_panes:
            data['freeze panes'][title] = ws.freeze_panes
        if ws.auto_filter.ref:
            data['filters'][title] = ws.auto_filter.ref
        if ws.print_area:
            data['print area'][title] = str(ws.print_area)
        if ws.print_options.horizontalCentered or ws.print_options.verticalCentered or ws.page_setup.orientation:
            data['print layout'][title] = (ws.print_options.horizontalCentered, ws.print_options.verticalCentered, ws.page_setup.orientation)
        if ws.sheet_state != 'visible':
            data['sheet visibility'][title] = ws.sheet_state
    wb.close()
    return data


def csv_inventory(path, entry):
    with path.open(encoding=entry['encoding'], newline='') as file:
        return list(csv.reader(file, delimiter=entry['delimiter']))


def display(value):
    return json.dumps(value, ensure_ascii=False, default=str).replace('\\n', '⏎')


def differences(before, after):
    changes = [(key, before[key], after.get(key)) for key in before if key not in after or before[key] != after[key]]
    additions = [(key, None, after[key]) for key in after if key not in before]
    return {'removed': sum(key not in after for key in before), 'modified': sum(key in after for key, _, _ in changes),
            'added': len(additions), 'examples': [f'{key}: {display(old)} → {display(new)}' for key, old, new in [*changes, *additions][:5]]}


def lost_on_write(diff):
    return bool(diff.get('removed') or diff.get('modified'))


def self_check():
    ArrayFormula = type('ArrayFormula', (), {})
    formula = ArrayFormula()
    formula.text = '=A1'
    formula.ref = 'A1:B2'
    formula.t = 'array'
    normalized = atom(formula)
    assert normalized == ('=A1', (('ref', 'A1:B2'), ('t', 'array')))
    hash(normalized)
    assert not lost_on_write({'removed': 0, 'modified': 0, 'added': 1})
    assert lost_on_write({'removed': 1, 'modified': 0, 'added': 0})
    assert lost_on_write({'removed': 0, 'modified': 1, 'added': 1})


self_check()


def current_csv_probe(row, expected):
    source = row.get('inspection', {}).get('sheets', [{}])[0]
    if not source:
        return {}
    keys = [col['name'] for col in source['columns']]
    samples = [[c.get('value') for c in line] for line in source['sample']]
    diffs = []
    if keys != expected[0]:
        diffs.append(f'Header: {display(expected[0])} → {display(keys)}')
    for idx, (old, actual) in enumerate(zip(expected[1:], samples), 2):
        if old != actual:
            diffs.append(f'Row {idx}: {display(old)} → {display(actual)}')
    if source['rowCount'] != len(expected) - 1:
        diffs.append(f'Data rows: {len(expected) - 1} → {source["rowCount"]}')
    return {'actualHeader': keys, 'actualSample': samples, 'differences': diffs}


def source_edit_key(values, edit):
    if not edit or 'confirmedValue' not in edit:
        return None
    old = edit['before']['value']
    # The source can contain a title or summary row excluded from the grid.
    # Ignore the audited edit in cell-drift comparisons only for an unambiguous match.
    candidates = [key for key, value in values.items() if value == old]
    return candidates[0] if len(candidates) == 1 else None


def edit_key(values, row):
    before = row['edit']['before']['value']
    return next((key for key in row['editInXlsx'] if values.get(key) == before), None) or source_edit_key(values, row['edit'])


def compare(row, entry):
    inp = OUT / 'corpus' / row['file']
    edit = row.get('edit', {})
    expected = None
    if row['file'].startswith('25-') and 'saved' not in row:
        row['sourceFeatures'] = {}
        return
    if row['format'] == 'csv':
        expected = csv_inventory(inp, entry)
        before = {'sheets': [], 'cells': {}}
        row['csvProbe'] = current_csv_probe(row, expected)
    else:
        before = inventory(inp)
    row['sourceFeatures'] = {'sheets': before['sheets'], **{
        k: len(v) for k, v in before.items() if k != 'sheets' and v
    }}
    if 'saved' not in row:
        return
    after = inventory(OUT / 'saved' / row['saved']['file'])
    row['savedFeatures'] = {'sheets': after['sheets'], **{
        k: len(v) for k, v in after.items() if k != 'sheets' and v
    }}
    row['editInXlsx'] = [key for key, val in after['cells'].items() if val == edit['after']][:5]
    if expected is not None:
        # Prefer the independently decoded original so mojibake remains visible.
        sheet = after['sheets'][0]
        original = {f'{sheet}!{get_column_letter(c)}{r}': v for r, line in enumerate(expected, 1) for c, v in enumerate(line, 1)}
        actual = {key: str(value) for key, value in after['cells'].items()}
        key = edit_key(original, row)
        if key and key in row['editInXlsx']:
            original[key] = actual[key]
        changes = differences(original, actual)
        row['diff'] = {'CSV cell values at original coordinates': changes} if any(changes[i] for i in ('removed', 'modified', 'added')) else {}
        row['kept'] = ['CSV headers and values at original coordinates'] if not row['diff'] else []
        return
    if before['sheets'] != after['sheets']:
        row['sheetDiff'] = f'{display(before["sheets"])} → {display(after["sheets"])}'
    key = edit_key(before['cells'], row)
    if key and key in row['editInXlsx']:
        before['cells'][key] = after['cells'][key]
    if row['file'].startswith(('11-', '12-', '24-')):
        row['layoutValues'] = {f: {k: v for k, v in cells.items() if v is not None} for f, cells in
                               [('input', before['cells']), ('saved', after['cells'])]}
    row['exactFormulas'] = sum(after['formulas'].get(key) == formula for key, formula in before['formulas'].items())
    row['diff'] = {}
    row['kept'] = []
    for label in before.keys() - {'sheets'}:
        if not before[label] and not after[label]:
            continue
        diff = differences(before[label], after[label])
        if any(diff[key] for key in ('removed', 'modified', 'added')):
            row['diff'][label] = diff
        else:
            row['kept'].append(label)
    # A coordinate comparison also sees shifts. Check which scalar values are
    # truly absent anywhere after excluding the deliberate edit.
    original = Counter(val for val in before['cells'].values() if val is not None)
    surviving = Counter(val for val in after['cells'].values() if val is not None)
    if not key or key not in row['editInXlsx']:
        if original[edit['before']['value']]:
            original[edit['before']['value']] -= 1
    original -= Counter(val for val in before['formulas'].values())
    row['textNumberConversions'] = []
    for address, value in before['cells'].items():
        new = after['cells'].get(address)
        if isinstance(value, str) and type(new) in (int, float) and str(new) == value:
            row['textNumberConversions'].append(f'{address}: {display(value)} → {display(new)}')
            original[value] -= 1
    missing = original - surviving
    row['missingScalars'] = [{'value': value, 'count': count} for value, count in missing.items()][:12]


def md(value):
    return str(value).replace('|', r'\|').replace('\n', '<br>')


def severity(row):
    if (not row['opened'] or 'saved' not in row or row.get('saveRefusal')
            or not row.get('reopened', {}).get('editFound')
            or row.get('refusal', {}).get('stage') == 'blank-cell round trip'):
        return 5
    diff = row.get('diff', {})
    if row.get('csvProbe', {}).get('differences') or row.get('missingScalars') or row.get('sheetDiff'):
        return 4
    if any(label in diff for label in ('formulas', 'merges', 'validation', 'names', 'charts', 'cell errors')):
        return 4
    if any(label != 'cells' for label in diff):
        return 3
    if any(f['category'] in ('unsupported_safe_disabled', 'lossy_on_export') and f['code'] not in {
        'style_profile', 'workbook_layout_rules', 'worksheet_layout_rules', 'source_metadata_not_exported'
    } for f in row.get('import', {}).get('ledger', [])):
        return 2
    return 0


def result_row(row):
    file = row['file']
    refusal = [row[key] for key in ('saveRefusal', 'refusal') if key in row]
    failure = '\n'.join(f"{e['stage']}: {e['shown']}" for e in refusal) if refusal else '—'
    diff = row.get('diff', {})
    details = []
    if row.get('sheetDiff'):
        details.append('sheets ' + row['sheetDiff'])
    if row.get('missingScalars'):
        details.append(f"scalar values absent from saved file: {', '.join(display(x['value']) for x in row['missingScalars'][:4])}")
    if row.get('textNumberConversions'):
        details.append(f"numeric text → Number in {len(row['textNumberConversions'])} cells")
    if row.get('csvProbe', {}).get('differences'):
        details.append('CSV decoded different from source')
    details.extend(f"{name} −{d['removed']}/~{d['modified']}/+{d['added']}" for name, d in sorted(diff.items()))
    loss = '; '.join(details) or ('No difference detected in compared features' if row.get('saved') else 'No XLSX written')
    reopened = row.get('reopened')
    close = 'Y, edit present' if reopened and reopened['editFound'] else 'Y, edit missing' if reopened else '—'
    found = [len(row.get(phase, {}).get('ledger', [])) for phase in ('inspection', 'import', 'saved')]
    save = ('Prepare XLSX' if row['savePath'] == 'prepare XLSX' else 'Save') if row.get('saved') else '—'
    return '| ' + ' | '.join(map(md, (f'[`{file}`](#file-{file[:2]})', 'Y' if row['opened'] else 'N', failure, save, close, blank_edit_result(row), loss, '/'.join(map(str, found)), row['severity']))) + ' |\n'


def blank_edit_result(row):
    blank = row.get('blankEdit', {})
    if blank.get('found'):
        return f"Save and reopen: {blank['address']} found"
    if blank.get('refusal'):
        reason = blank['refusal']
        code = reason['failure'].get('diagnostics', [{}])[0].get('code', reason['failure']['code'])
        return f"{blank['address']}: {reason['shown']} (`{code}`)"
    if blank.get('noBlank'):
        return 'n/a (no in-range blank)'
    if row.get('refusal', {}).get('stage') == 'blank-cell round trip':
        return 'Failed: ' + row['refusal']['shown']
    return '—'


def detail(row):
    lines = [f"<a id=\"file-{row['file'][:2]}\"></a>", f"### {row['file']}", '']
    for key in ('saveRefusal', 'refusal'):
        if e := row.get(key):
            lines.extend([f"- {e['stage']} refusal: {e['shown']}", f"- Exact runtime error: {e['message']}"])
            for diagnostic in (e.get('failure') or {}).get('diagnostics', []):
                lines.append(f"  - `{diagnostic.get('path', '')}` · {diagnostic.get('message', '')}")
    for label in ('inspection', 'import', 'saved'):
        facts = row.get(label, {})
        for finding in facts.get('ledger', []):
            lines.append(f"- {label} · `{finding['category']}/{finding['code']}`{' · blocking' if finding['blocking'] else ''} · {finding['shown']}")
            if finding['shown'] != f"{finding['location']}: {finding['message']}":
                lines.append(f"  - Exact Work wording: {finding['location']}: {finding['message']}")
    for label, changes in sorted(row.get('diff', {}).items()):
        for example in changes['examples']:
            lines.append(f'- {label} · `{example.replace(chr(96), chr(39))}`')
    if row['format'] == 'xlsx' and row.get('savedFeatures'):
        source, output = row['sourceFeatures'], row['savedFeatures']
        lines.append(f"- XLSX sheets: `{display(source['sheets'])}` → `{display(output['sheets'])}`. Formula cells: {source.get('formulas', 0)} → {output.get('formulas', 0)}.")
    if row['file'].startswith('24-') and 'layoutValues' in row:
        saved = row['layoutValues']['saved']
        lines.append(f"- Saved title at Travel!A1: {display(saved.get('Travel!A1'))}. Saved total at Travel!A6: {display(saved.get('Travel!A6'))}.")
    if row.get('kept'):
        lines.append('- Unchanged in compared XLSX features: ' + ', '.join(sorted(row['kept'])))
    if row.get('csv'):
        lines.append(f"- CSV read as `{row['csv']['encoding']}` with separator `{row.get('options', {}).get('delimiter', '?')}`.")
    for diff in row.get('csvProbe', {}).get('differences', []):
        lines.append(f'- CSV source versus inspection · `{diff}`')
    for table in row.get('import', {}).get('tables', []):
        lines.append(f"- Sheet table `{table['key']}`: {table['rowCount']} data rows, {table['formulaCount']} live formulas.")
    edit = row.get('edit')
    if edit and 'confirmedValue' in edit:
        lines.append(f"- Confirmed edit at `{edit['address']}`: `{display(edit['before']['value'])}` → `{display(edit['after'])}`. Saved cell(s): {', '.join(row.get('editInXlsx', [])) or 'none observed'}.")
    return '\n'.join(lines) + '\n\n'


entries = {entry['file']: entry for entry in json.loads((OUT / 'corpus.json').read_text())}
rows = [json.loads(line) for line in (OUT / 'roundtrip.ndjson').read_text().splitlines()]
if [r['file'] for r in rows] != list(entries):
    raise SystemExit(f"Roundtrip incomplete: {len(rows)}/{len(entries)} rows")
for row in rows:
    compare(row, entries[row['file']])
    row['severity'] = severity(row)
(OUT / 'results.json').write_text(json.dumps(rows, ensure_ascii=False, indent=2) + '\n')
(OUT / 'results.md').write_text(
    '# Workbook open, edit, XLSX write and reopen\n\n'
    f'Sheet `{sys.argv[1]}`, Work `{sys.argv[2]}`, native desktop runtime channel. Default import suggestions accepted. '
    'XLSX attempts existing-file Save first. A Save refusal leaves the original untouched. Those files and CSV use Prepare XLSX to measure the separate Excel copy workflow. The headless runner writes returned bytes into the audit folder and reopens the resulting file through Sheet. '
    'Findings columns count inspection, import and write ledgers. Exact messages are in the per-file evidence below. '
    'Differences report openpyxl properties by workbook coordinate (removed/modified/added), so shifted cells can appear as both removed and added. '
    'Severity: 5 blocked open/write/reopen, 4 data or substantive feature loss, 3 presentation or round-trip changes, 2 preview degradation, 0 no detected gap.\n\n'
    f"Exact formula cells retained: {sum(row.get('exactFormulas', 0) for row in rows)}.\n\n"
    '| File | Opens | Refusal (verbatim) | XLSX action | Reopens | Blank data cell | What changes on Save/Prepare XLSX | Findings I/I/W | Severity |\n'
    '|---|---|---|---|---|---|---|---|---:|\n' + ''.join(result_row(row) for row in rows) +
    '\n## Per-file evidence\n\n' + ''.join(detail(row) for row in rows)
)
xlsx = [row for row in rows if row['format'] == 'xlsx']
opened_xlsx = [row for row in xlsx if row['opened']]
written_xlsx = [row for row in xlsx if row.get('saved')]
refused_open = [row['file'] for row in rows if not row['opened']]
csv_rows = [row for row in rows if row['format'] == 'csv']
formula_cells = sum(row.get('sourceFeatures', {}).get('formulas', 0) for row in written_xlsx)
kept_formula_cells = sum(max(0, row.get('sourceFeatures', {}).get('formulas', 0)
    - row.get('diff', {}).get('formulas', {}).get('removed', 0)
    - row.get('diff', {}).get('formulas', {}).get('modified', 0)) for row in written_xlsx)
save_in_place = sum(bool(row.get('saved')) and row.get('savePath') != 'prepare XLSX' for row in opened_xlsx)
lines = [
    '# Excel corpus scoreboard', '',
    f"- Files open: {sum(row['opened'] for row in rows)}/{len(rows)}",
    f"- Refused at open: {len(refused_open)} ({', '.join(refused_open) or 'none'})",
    f"- Opened XLSX saved in place: {save_in_place}/{len(opened_xlsx)}",
    f"- Formula cells kept on written XLSX: {kept_formula_cells}/{formula_cells}",
]
for label, source_key in [('Merges', 'merges'), ('Column widths', 'widths'), ('Number formats', 'formats')]:
    eligible = [row for row in xlsx if row.get('sourceFeatures', {}).get(source_key, 0)]
    kept = sum(bool(row.get('saved')) and not lost_on_write(row.get('diff', {}).get(source_key, {})) for row in eligible)
    not_opened = sum(not row['opened'] for row in eligible)
    lost = sum(bool(row.get('saved')) and lost_on_write(row.get('diff', {}).get(source_key, {})) for row in eligible)
    lines.append(f"- {label} kept: {kept}/{len(eligible)}; not opened: {not_opened}; lost on write: {lost}")
lines.append(f"- CSVs open: {sum(row['opened'] for row in csv_rows)}/{len(csv_rows)}")
lines.extend(['', '| XLSX file | Blank data cell |', '|---|---|'])
lines.extend(f"| `{row['file']}` | {md(blank_edit_result(row))} |" for row in xlsx)
lines.extend(['', 'Per-file refusal text and round-trip evidence: [results.md](results.md).'])
(OUT / 'scoreboard.md').write_text('\n'.join(lines) + '\n')
print('\n'.join(lines))
if any(row.get('refusal', {}).get('stage') == 'blank-cell round trip' for row in rows):
    raise SystemExit('Blank-cell round trip failed; see results.md')
