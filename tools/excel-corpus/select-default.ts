import type { ImportSelection, SourceWorkbook, SpreadsheetFormat } from "../../public/core-kit/runtime/interop-protocol.js";
import { importColumnTypes, largeImport, suggestColumnType } from "../../src/ui/import-suggestions.js";

export function selectDefault(source: SourceWorkbook, format: SpreadsheetFormat): ImportSelection {
  const large = largeImport(source.sheets);
  const suggestions = source.sheets.map(sheet => sheet.columns.map((_, column) => suggestColumnType(sheet.rows, column, large)));
  return {
    column_types: importColumnTypes(format, null, suggestions, source.sheets),
    extra_columns: source.sheets.map(() => []),
  };
}
