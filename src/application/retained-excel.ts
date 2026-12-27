import { rowEntity, type FieldTarget, type ImportedWorkbook, type SourceWorkbook, type WorkbookView } from "../contracts.js";
import { a1ColumnIndex } from "../ui/a1-formula.js";
import { findingCount, isKeptFormulaValue, keptFormulaSource, omittedFindingsTotal } from "../ui/interop-copy.js";
import { fieldForColumn } from "../ui/projection-access.js";
import { rowSource } from "../ui/row-source.js";

type Mark = FieldTarget & { schema: string; formula: string | null };
type Marks = readonly Mark[];

export interface RetainedExcel {
  historical?: boolean;
  imported: number;
  unavailable: number;
  cells: Marks;
  undo: readonly Marks[];
  redo: readonly Marks[];
}

/** Saved findings describe the import, even if every value has since been replaced. */
export function retainedFromLedger(ledger: ImportedWorkbook["ledger"]): RetainedExcel | undefined {
  const imported = findingCount(ledger.filter(isKeptFormulaValue));
  if (imported) return { historical: true, imported, unavailable: imported, cells: [], undo: [], redo: [] };
}

/** Resolve source coordinates only once, while the confirmed import and its layout agree. */
export function retainedAtImport({ metadata, ledger, view }: ImportedWorkbook, source: SourceWorkbook): RetainedExcel | undefined {
  const findings = ledger.filter(isKeptFormulaValue);
  if (!findings.length) return;
  const imported = findingCount(findings);
  const cells: Mark[] = [];
  if (metadata.version === 1) {
    for (const finding of findings) {
      if (omittedFindingsTotal(finding) !== null) continue;
      const match = /^(.+)!([A-Z]+)([1-9]\d*)$/s.exec(finding.location);
      if (!match) continue;
      const index = source.sheets.findIndex(sheet => sheet.name === match[1]);
      const original = source.sheets[index];
      const sheet: (typeof metadata.sheets)[number] = metadata.sheets[index];
      if (!original || !sheet || sheet.name !== original.name || sheet.has_header !== original.has_header ||
          !view.collections.some(collection => collection.id === sheet.schema_id)) continue;
      const row = Number(match[3]) - (original.layout?.rows_above_header ?? 0) - Number(sheet.has_header) - 1;
      const column = a1ColumnIndex(match[2]!);
      const entity = sheet.rows[row]?.entity_id, field = sheet.columns[column]?.field_id;
      if (!entity || !field || !original.rows[row] || !original.columns[column]) continue;
      cells.push({ schema: sheet.schema_id, entity, field, formula: keptFormulaSource(finding.message) });
    }
  }
  return { imported, unavailable: imported - cells.length, cells, undo: [], redo: [] };
}

function indexRows(view: WorkbookView) {
  return new Map(rowSource(view.table).allRowsForNow().map(row => [rowEntity(row), row]));
}

/** Compare the same Work targets across a confirmed publication. Even a large
 * paste with no field list has a complete projection. Never infer identity or
 * restore a removed warning from a matching value. */
export function survivingMarks(cells: Marks, before: WorkbookView | null, after: WorkbookView): Marks {
  const schemas = new Set(after.collections.map(collection => collection.id));
  const schema = after.table.collection.id;
  const previous = before?.table.collection.id === schema ? indexRows(before) : null;
  const current = indexRows(after);
  return cells.filter(mark => {
    if (mark.schema !== schema) return schemas.has(mark.schema);
    const row = current.get(mark.entity);
    const next = row && fieldForColumn(row, mark.field);
    if (!next?.stored || next.formula) return false;
    const oldRow = previous?.get(mark.entity);
    if (!oldRow) return true;
    const old = fieldForColumn(oldRow, mark.field)?.stored;
    return old && old.kind === next.stored.kind && "value" in old && "value" in next.stored && old.value === next.stored.value;
  });
}
