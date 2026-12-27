import type { FidelityFinding } from "../../public/core-kit/runtime/interop-protocol.js";

/** Display copy only. The original finding, category and blocking flag stay
 * unchanged for import/export decisions, saved copies and diagnostic evidence. */
const FINDING_WORDING: Readonly<Record<string, string>> = Object.freeze({
  "Basic bold/italic/RGB solid fill/wrap/border sides/alignment/number format retained; font family, theme colors and other layout details are source-only":
    "Tachiko supports basic bold and italic text, solid RGB fills, wrapping, border sides, alignment and common number formats. Font families, font colors, theme colors and other layout details stay only in the original file.",
  "Stored date formats, alignment, wrap and column widths are exported; other presentation and view sorting/filtering are excluded.":
    "Date formats, text alignment, wrapping and column widths are included. Other formatting, sorting and filters are not included.",
  "Some cell presentation exceeded the import bound; values were retained.":
    "Some cell formatting was too large to import. The cell values were kept.",
  "CSV cannot distinguish an absent optional Text value from present empty Text; both export as an empty field. Retain the Tachiko source to preserve presence.":
    "CSV cannot preserve the difference between blank cells and empty text; both export as empty cells.",
  "CSV exports scalar lexical values only: typing and formatting are lost. Formula-leading Text or headers are refused; use typed XLSX.":
    "CSV includes text values without column types or formatting. Text or headings that could be read as formulas are refused; use XLSX to keep types.",
  "Keyed-grouped-sum definitions are excluded; retain the Tachiko source to preserve bindings.":
    "Summary settings are not included. Save a copy of your work to keep the summary and its table connections.",
  "Keyed-grouped-sum calculated results are excluded; no calculated snapshots are emitted.":
    "Calculated summary values are not included.",
  "Reports and charts are excluded; this export contains native source tables only.":
    "Reports and charts are not included. Only the source tables are exported.",
  "CSV exports scalar lexical values only: typing and formatting are lost, and missing values cannot be distinguished from empty Text. Formula-leading Text or headers are refused; use typed XLSX.":
    "CSV includes text values without column types or formatting. Blank cells and empty text look the same. Text or headings that could be read as formulas are refused; use XLSX to keep types.",
  "CSV values remain Text or missing until explicit type acceptance; no locale-sensitive inference is authoritative":
    "CSV values stay Text or blank until you choose column types. Numbers are not guessed from regional formatting.",
  "All bounded worksheets and scalar cells were inspected; formula sources require authoritative Rust binding":
    "All supported sheets and cell values were checked. Formulas still need to be checked and recalculated before use.",
  "Worksheet coordinates and selected types were accepted as stable semantic identities; formula export uses absolute references to those identities.":
    "The sheet’s cell positions and your column types were accepted. Exported formulas use absolute cell references.",
  "Worksheet coordinates and selected types were accepted as stable semantic identities; same-row references export as relative A1 so a spreadsheet fill-down follows the row, and other references as absolute coordinates to those identities.":
    "The sheet’s cell positions and your column types were accepted. Exported formulas refer to their own row relatively, so filling down in a spreadsheet follows the row; other references use absolute cell addresses.",
  "Export is rebuilt from current stable identities and authoritative values. Same-row references export as relative A1 so a spreadsheet fill-down follows the row; other formula references use current absolute worksheet coordinates. Deleted rows are omitted.":
    "The file uses current values. Formulas refer to their own row relatively, so filling down in a spreadsheet follows the row; other references use current absolute cell addresses. Deleted rows are left out.",
  "Export is rebuilt from current stable identities and authoritative values. Formula references use current absolute worksheet coordinates; deleted rows are omitted.":
    "The file uses current values. Formula references use current absolute cell addresses; deleted rows are left out.",
  "Surviving source columns and rows retain source order and identity-bound presentation. Added columns and rows append in current canonical order with default presentation; removed columns and deleted rows are omitted. Blank optional values are empty cells.":
    "Existing columns and rows keep their original order and formatting. New columns and rows are added at the end with default formatting. Removed columns and rows are left out. Blank cells stay empty.",
  "Unknown package part has no declared semantic mapping":
    "This file contains a part that Tachiko cannot read.",
  "Shared, empty, array or dynamic formula is safe-disabled; cached value is not semantic truth":
    "Shared, empty, array or dynamic formulas are disabled. Stored formula results are not confirmed calculation results.",
  "Only numeric arithmetic and binary MIN/MAX are admitted; Rust still validates binding":
    "Only numeric arithmetic and MIN/MAX with two inputs are supported. Formulas still need to be checked before use.",
  "Date mapped to Gregorian YYYY-MM-DD; source serial identity is adapter-only":
    "Dates use Gregorian YYYY-MM-DD rather than spreadsheet date numbers. Keep the source file for its original date numbers.",
  "Source scalar converted using the explicitly selected column type; original source remains available.":
    "The cell value was converted using the column type you chose. The original source is still available.",
  "CSV exports selected-sheet scalar values only. Formula definitions, presentation formatting, and other sheets are not preserved; retain the source project.":
    "CSV includes only cell values from the selected sheet. Formulas, formatting, and other sheets are not kept; keep the source work.",
  "Native scalar output: at most 32 collections, 32 columns, 128 rows per collection, 1,024 total rows, 8 MiB encoded bytes and 24 MiB expanded XLSX. The general incoming profile remains separate (4 sheets, 16 columns, 64 rows); its restricted Text-capacity exception is unchanged. Larger output is not promised reimportable.":
    "A download holds up to 32 tables, each with up to 32 columns and 128 rows (1,024 rows in all). Tachiko opens spreadsheets of up to 4 sheets, 16 columns and 64 rows (some larger text-only tables too), so a larger download may not open here again. Use Save a copy to save the whole work as a Tachiko work file (.ro).",
  "Native scalar output: at most 32 collections, 32 columns, 128 rows per collection, 1,024 total rows, 8 MiB encoded bytes and 24 MiB expanded XLSX. The shared incoming geometry is 32 sheets, 32 columns, 128 rows per sheet and 1,024 total rows, with separate 2 MiB source/8 MiB expanded bounds; its restricted Text-capacity exception is unchanged. Larger output is not promised reimportable.":
    "Downloads hold up to 32 tables, 32 columns and 128 rows per table (1,024 rows in all). A download within these limits opens here again if the file is no larger than 2 MB (8 MB unpacked); a larger file may not open here again. Use Save a copy to save the whole work as a Tachiko work file (.ro).",
  "Native scalar output uses the working-size geometry, with 8 MiB encoded and 24 MiB expanded XLSX bounds.":
    "Downloads can contain up to 10,000 rows, with an 8 MB file size limit and a 24 MB unpacked limit for Excel files. A larger download may not open here again. Use Save a copy to save the whole work as a Tachiko work file (.ro).",
  "Formula cells export their current computed Number values; formula definitions are not written to the spreadsheet. Retain the Tachiko source to keep the formulas.":
    "Formula cells download as their current values, not as formulas. Save a copy or download the work file (.ro) to keep the formulas.",
  "Session Undo/Redo history is excluded.":
    "Undo history is not included.",
  "Sheet presentation, view sorting/filtering and per-cell formatting are excluded; Dates use yyyy-mm-dd.":
    "Sheet layout, sorting, filters and cell formatting are not included. Dates are written as YYYY-MM-DD.",
  "CSV exports selected-sheet scalar values only. Blank and present empty Text both become empty CSV fields. Formula definitions, presentation formatting, and other sheets are not preserved; retain the source project.":
    "CSV includes only cell values from the selected sheet. Blank cells and empty text both become empty CSV cells. Formulas, formatting, and other sheets are not kept; keep the source work.",
});

const XLSX_SAVE_WORDING: Readonly<Record<string, string>> = {
  xlsx_rich_text_flattened: "Saving would remove formatting within one or more cells.",
  xlsx_source_summary_append: "New rows would fall outside the original total formula.",
  xlsx_source_import_changed: "The original workbook cannot keep the changes made during import.",
  xlsx_source_table_append: "New rows would fall outside the original Excel table.",
};

const CATEGORY_WORDING: Record<FidelityFinding["category"], string> = {
  native_equivalent: "Kept",
  preserved_readable: "Kept for reference",
  converted: "Changed",
  unsupported_safe_disabled: "Unsupported — disabled",
  lossy_on_export: "Export limitations",
};

export function findingCategoryLabel(category: FidelityFinding["category"]): string {
  return CATEGORY_WORDING[category];
}

const SUMMARY_ROW_EXCLUDED = "This row becomes a live footer. Choose keep_summary_rows to import it as data instead.";

const ESCAPE_SEQUENCE_CODE = "native_tables_xlsx_escape_sequence";

/**
 * Work refused a worksheet name holding a literal SpreadsheetML `_xHHHH_`
 * escape (#637/#640). The code arrives as the failure code or inside Work's
 * diagnostic text.
 */
export function isEscapeSequenceRefusal(code: string | undefined, ...texts: Array<string | undefined>): boolean {
  return code === ESCAPE_SEQUENCE_CODE || texts.some((text) => text?.includes(ESCAPE_SEQUENCE_CODE) === true);
}

/**
 * Plain copy for that refusal. The table name comes from Work's own
 * `worksheet "…"` text (message or location); without one, the sheet is not
 * guessed and the sentence says “This table”.
 */
export function escapeSequenceMessage(...texts: Array<string | undefined>): string {
  const source = texts.filter(Boolean).join(" ");
  const named = /worksheet ("(?:[^"\\]|\\.)*")/.exec(source)?.[1];
  const table = named ? quoted(named) : "";
  const pattern = /_x[0-9A-Fa-f]{4}_/.exec(table || source)?.[0] ?? "_xHHHH_";
  return `${table ? `The table “${table}”` : "This table"} can't be downloaded as an Excel sheet: Excel would read “${pattern}” in its name as a hidden character code. Rename the table and download again.`;
}

export function findingMessage(message: string, code?: string, location?: string): string {
  const saveWording = code && XLSX_SAVE_WORDING[code];
  if (saveWording) return saveWording;
  // Exact producer wording is required for a translation. A new/changed
  // warning remains verbatim rather than inheriting an inaccurate promise.
  if (isEscapeSequenceRefusal(code, message, location)) return escapeSequenceMessage(message, location);
  if (code === "date_format_not_supported") {
    const format = /^Date format (.+) is not supported; ISO is used\.$/.exec(message);
    if (format) return `The date format ${format[1]} is not supported. Dates use YYYY-MM-DD instead.`;
  }
  if (code === "imported_spreadsheet_unrepresentable") {
    return `The original workbook layout cannot represent this table. ${message}`;
  }
  if (code === "imported_current_header") {
    const header = /^Current header ("(?:[^"\\]|\\.)*") exports as ("(?:[^"\\]|\\.)*"); the source header was ("(?:[^"\\]|\\.)*")\.$/.exec(message);
    if (header) return `The current column heading ${header[1]} will download as ${header[2]}. The original heading was ${header[3]}.`;
  }
  if (code === "native_tables_field_constraint_excluded") {
    const rule = /^Field constraint \((allowed values|allowed range): (.*)\) has no native spreadsheet mapping; its values export unchanged and the spreadsheet does not validate them\.$/.exec(message);
    if (rule) return `Its rule (${rule[1]}: ${rule[2]}) is not kept. The values download as they are, and the spreadsheet will not check them.`;
  }
  if (code === "native_tables_csv_collection_excluded") {
    const excluded = /^CSV excludes collection ("(?:[^"\\]|\\.)*") \(.*\); only the requested collection is exported\.$/.exec(message);
    if (excluded) return `CSV downloads only the selected table, so “${quoted(excluded[1]!)}” is left out.`;
  }
  if (code === "native_tables_header_name") {
    const header = /^Header ("(?:[^"\\]|\\.)*") mapped to ("(?:[^"\\]|\\.)*"); headers are never truncated\.$/.exec(message);
    if (header) return `The column heading “${quoted(header[1]!)}” downloads as “${quoted(header[2]!)}”.`;
  }
  if (code === "native_tables_worksheet_name") {
    const names = /^Worksheet name ("(?:[^"\\]|\\.)*") mapped to ("(?:[^"\\]|\\.)*")\.$/.exec(message);
    if (names) {
      const [table, sheet] = [quoted(names[1]!), quoted(names[2]!)];
      return table === sheet ? `The table downloads as the sheet “${sheet}”.` : `The table “${table}” downloads as the sheet “${sheet}”, because spreadsheet sheet names are limited.`;
    }
  }
  if (code === "summary_row_excluded" && message === SUMMARY_ROW_EXCLUDED) {
    return "This row totals the column above it and becomes a live table footer. To import it as a data row, choose “Keep the Total row as data”.";
  }
  if (code === "unsupported_formula_kept_value") {
    const formula = keptFormulaSource(message);
    if (formula) return `Tachiko kept the value Excel last calculated for ${formula}. It will not recalculate in Tachiko. ${KEPT_EXCEL_SAVE_NOTE}`;
  }
  if (code === "native_tables_formula_value_only") {
    const count = /^The workbook holds more than (\d+) formulas, so they export as computed values\. Retain the Tachiko source to keep the formulas\.$/.exec(message);
    if (count) return `This workbook has more than ${count[1]} formulas, so the download writes their current values instead of the formulas. Save a copy of your work to keep the formulas.`;
    if (/^Formula cell exports its current computed value only: the formula is longer than the export profile allows\. Retain the Tachiko source to keep the formula\.$/.test(message)) {
      return "This formula downloads as its current value only, because it is longer than Tachiko can write into a spreadsheet file. Save a copy of your work to keep the formula.";
    }
    if (/^Formula cell exports its current computed value only: the formula is outside the native XLSX formula grammar\. Retain the Tachiko source to keep the formula\.$/.test(message)) {
      return "This formula downloads as its current value only, because Tachiko cannot write this kind of formula into a spreadsheet file yet. Save a copy of your work to keep the formula.";
    }
  }
  if (code === "native_tables_formulas_written" && message === "Formula cells export as Excel formulas over the exported cells, with their current computed value kept as the cached value.") {
    return "Formulas download as spreadsheet formulas, with their current values saved alongside, so Excel shows the same numbers when it opens the file.";
  }
  if (code === "number_format_currency_mapped") {
    const mapped = /^XLSX number format "(.*)" mapped to ([A-Z]{3}) currency$/.exec(message);
    if (mapped) return `The Excel format ${mapped[1]} shows as ${mapped[2]} currency.`;
  }
  if (/^Saved keyed-grouped-sum definition .+ and its calculated results are excluded\.$/.test(message)) {
    return "The saved summary and its calculated values are not included. Save a copy of your work to keep them.";
  }
  return Object.hasOwn(FINDING_WORDING, message) ? FINDING_WORDING[message]! : message;
}

const MAIN_NAMESPACE = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}";
const WORKBOOK_CONSTRUCT = "Source workbook construct is not represented or emitted; original source retains it";
const WORKSHEET_CONSTRUCT = "Source worksheet construct is not represented or emitted; original source retains it";
const GRID_ATTRIBUTE = "Source row/column attribute is not represented or emitted; original source retains it";

/** How many findings Work counted when it lists only the first 100 of a kind; null for an ordinary finding. */
export function omittedFindingsTotal({ message, location }: FidelityFinding): number | null {
  const total = /^(\d+) findings of this kind on /.exec(message)?.[1];
  return total && message === `${total} findings of this kind on ${location}; the first 100 are listed` ? Number(total) : null;
}

/** Findings in a ledger, including those Work counted without listing. */
export function findingCount(findings: readonly FidelityFinding[]): number {
  return findings.reduce((count, finding) => {
    const total = omittedFindingsTotal(finding);
    return count + (total === null ? 1 : total - 100);
  }, 0);
}

/** `<sheet>:<construct>` split at the construct; worksheet names cannot contain a colon. */
function sheetConstruct(location: string): [sheet: string, construct: string] | null {
  const colon = location.indexOf(":");
  return colon > 0 ? [location.slice(0, colon), location.slice(colon + 1)] : null;
}

const INERT_WORKBOOK_CONSTRUCTS: Readonly<Record<string, string>> = {
  [`${MAIN_NAMESPACE}fileVersion`]: "workbook_layout_rules",
  [`${MAIN_NAMESPACE}bookViews`]: "workbook_layout_rules",
  [`${MAIN_NAMESPACE}calcPr`]: "workbook_layout_rules",
  [`${MAIN_NAMESPACE}workbookPr`]: "workbook_properties",
};
const INERT_WORKSHEET_CONSTRUCTS: Readonly<Record<string, string>> = {
  [`${MAIN_NAMESPACE}sheetViews`]: "worksheet_layout_rules",
  [`${MAIN_NAMESPACE}sheetFormatPr`]: "worksheet_layout_rules",
  [`${MAIN_NAMESPACE}pageMargins`]: "worksheet_layout_rules",
  "row@spans": "unmapped_grid_attribute",
};

/**
 * Metadata Excel writes into every file, with nothing to review. Code,
 * construct and producer wording must all match: the same codes also cover
 * losses that matter, and anything unrecognised stays a warning.
 */
export function isInertExcelMetadata(finding: FidelityFinding): boolean {
  const [part, construct] = sheetConstruct(finding.location) ?? [];
  if (finding.blocking || finding.category !== "unsupported_safe_disabled" || !part || !construct) return false;
  const workbook = part === "xl/workbook.xml";
  const code = (workbook ? INERT_WORKBOOK_CONSTRUCTS : INERT_WORKSHEET_CONSTRUCTS)[construct];
  const message = workbook ? WORKBOOK_CONSTRUCT : construct === "row@spans" ? GRID_ATTRIBUTE : WORKSHEET_CONSTRUCT;
  return code === finding.code && (finding.message === message || omittedFindingsTotal(finding) !== null);
}

const WORKSHEET_LOSSES: Readonly<Record<string, readonly [element: string, subject: string]>> = {
  merged_cells: ["mergeCells", "Merged cells are"],
  conditional_formats: ["conditionalFormatting", "Conditional formatting is"],
  worksheet_protection: ["sheetProtection", "Sheet protection is"],
  validation_rules: ["dataValidations", "Data validation is"],
  filter_rules: ["autoFilter", "The filter is"],
  table_rules: ["tableParts", "Excel table settings are"],
  worksheet_hyperlinks: ["hyperlinks", "Links are"],
};

/** Plain words for a worksheet feature Work names exactly as not imported; null for anything else. */
export function worksheetLossText({ code, location, message }: FidelityFinding): string | null {
  const [sheet, construct] = sheetConstruct(location) ?? [];
  const loss = Object.hasOwn(WORKSHEET_LOSSES, code) ? WORKSHEET_LOSSES[code]! : null;
  return loss && construct === `${MAIN_NAMESPACE}${loss[0]}` && message === WORKSHEET_CONSTRUCT
    ? `${sheet}: ${loss[1]} not imported or included in downloads.` : null;
}

export const KEPT_EXCEL_SAVE_NOTE = "A new Excel download writes the value. Saving in place can preserve the original formula.";

export function keptFormulaSource(message: string): string | null {
  const kept = /^Kept Excel's last calculated value of (=[\s\S]+); it will not recalculate in Tachiko, and export writes the value\.(?: [^.]+\.)? Tachiko calculates numeric arithmetic, comparisons, binary MIN\/MAX, IF, AND, OR, NOT, ROUND, ISBLANK(?:, YEAR, MONTH, DAY, WEEKDAY, DAYS, SUM, AVERAGE or COUNT over one whole column, SUMIF, SUMIFS, AVERAGEIF, AVERAGEIFS, COUNTIF or COUNTIFS over whole columns with written number or blank criteria or a cell reference, and exact VLOOKUP, XLOOKUP or INDEX\/MATCH over whole columns with numeric results \(IFNA supplies a missing-key fallback\)|, YEAR, MONTH, DAY, WEEKDAY, DAYS, SUM, AVERAGE or COUNT over one whole column, SUM, AVERAGE, COUNT, MIN or MAX over a supported partial vertical range, SUMIF, SUMIFS, AVERAGEIF, AVERAGEIFS, COUNTIF or COUNTIFS over whole columns with written number or blank criteria or a cell reference, and exact VLOOKUP, XLOOKUP or INDEX\/MATCH over aligned data ranges with numeric results \(IFNA supplies a missing-key fallback\)| and SUM, AVERAGE or COUNT over one whole column|, SUM, AVERAGE or COUNT over one whole column, and SUMIF, SUMIFS, AVERAGEIF, AVERAGEIFS, COUNTIF or COUNTIFS over whole columns with written number or blank criteria or a cell reference)\.$/.exec(message);
  return kept?.[1] ?? null;
}

export function isKeptFormulaValue(finding: FidelityFinding): boolean {
  return finding.code === "unsupported_formula_kept_value";
}

/** An import finding with its sheet or cell; unrecognised ones keep Work's exact location and wording. */
export function importWarningText(finding: FidelityFinding): string {
  const loss = worksheetLossText(finding);
  if (loss) return loss;
  const text = findingMessage(finding.message, finding.code, finding.location);
  const original = isKeptFormulaValue(finding) && text !== finding.message ? " Importing does not change the original Excel file." : "";
  return `${finding.location}: ${text}${original}`;
}

/** A Rust-quoted name without its quotes; the quoted text when it cannot be read. */
function quoted(text: string): string {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "string" ? value : text;
  } catch {
    return text;
  }
}

/** Tables whose columns a finding names by id (`collection <id>/…/field <id>` or `<id>/<field id>`). */
export function findingColumnTables(findings: ReadonlyArray<{ location?: string }>): string[] {
  const tables = new Set<string>();
  for (const { location } of findings) {
    const id = /^collection ([^/\s]+)\/(?:.*\/)?field [^/\s]+/.exec(location ?? "")?.[1] ?? /^([^/\s]+)\/[^/\s]+$/.exec(location ?? "")?.[1];
    if (id) tables.add(id);
  }
  return [...tables];
}

/**
 * Where a finding applies, in the person's words: table and column names for
 * Work's `collection <id>/field <id>/…` paths (or a bare table id), nothing for
 * the whole workbook, and any other location (an imported sheet or cell)
 * unchanged. Ids never reach the page.
 */
export function findingLocation(
  location: string | undefined,
  tableName: (collection: string) => string | null | undefined,
  columnName: (collection: string, field: string) => string | null | undefined = () => undefined,
  code?: string,
): string | null {
  if (!location || location === "workbook") return null;
  const bare = tableName(location);
  if (bare) return bare;
  // A native header finding is located as `<table id>/<field id>`.
  const pair = /^([^/\s]+)\/([^/\s]+)$/.exec(location);
  const pairTable = pair ? tableName(pair[1]!) : null;
  if (pair && pairTable) {
    const name = columnName(pair[1]!, pair[2]!);
    return `${pairTable}, ${name ? `column “${name}”` : "a column"}`;
  }
  const path = /^collection ([^/\s]+)((?:\/.*)?)$/.exec(location);
  // Native table downloads locate findings by ids only (a table, a saved
  // summary); one that names nothing the person can see is left out.
  if (!path) return code?.startsWith("native_tables_") ? null : location;
  const [, collection, rest] = path as unknown as [string, string, string];
  const parts = [tableName(collection) ?? "A table"];
  const field = /\/field ([^/\s]+)/.exec(rest)?.[1];
  if (field) {
    const name = columnName(collection, field);
    parts.push(name ? `column “${name}”` : "a column");
  } else if (/\/entity /.test(rest)) parts.push("a row");
  else if (/\/sheet-name$/.test(rest)) parts.push("sheet name");
  return parts.join(", ");
}
