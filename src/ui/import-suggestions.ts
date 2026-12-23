import type { FidelityFinding, SourceCell, SourceValue, SourceWorkbook, SpreadsheetFormat } from "../../public/core-kit/runtime/interop-protocol.js";
import { isCapacityFailure, type FailureProjection } from "../../public/core-kit/runtime/protocol.js";
import { importCapacityMessage } from "./capacity-message.js";

export type ImportColumnType = "text" | "number" | "boolean" | "date";
type ImportColumnChoice = ImportColumnType | "auto";

// Plain decimal numbers only, and only when the number is exactly the value
// written: trailing decimal zeros are allowed, so money amounts such as 4.50
// suggest Number, while -0, 0.0000001 and over-long values that would round
// stay Text. Leading zeros (IDs, postcodes), exponents and grouping
// separators stay Text so no identifier is silently reinterpreted.
const PLAIN_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;
const MAX_SIGNIFICANT_DIGITS = 15;

function losslessNumberText(text: string): boolean {
  if (!PLAIN_NUMBER.test(text)) return false;
  if (text.replace(/^-/, "").replace(".", "").replace(/^0+/, "").length > MAX_SIGNIFICANT_DIGITS) return false;
  const value = text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
  return String(Number(text)) === value;
}

// A calendar date written as YYYY-MM-DD, the form Work stores and exports.
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isoDateText(text: string): boolean {
  const match = ISO_DATE.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // setUTCFullYear keeps years 0–99 as written; Date.UTC would read them as 19xx.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return year >= 1 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Work's MAX_DATA_ROWS: when any sheet has more rows, the import takes the
// large-table profile, whose dates must fall in 1900-01-01..9999-12-31.
const TYPED_IMPORT_ROWS = 64;
const LARGE_IMPORT_FIRST_DATE = "1900-01-01";

/** Whether this source takes Work's large-table profile (a sheet over 64 rows). */
export function largeImport(sheets: ReadonlyArray<{ rows: readonly unknown[] }>): boolean {
  return sheets.some(sheet => sheet.rows.length > TYPED_IMPORT_ROWS);
}

/**
 * Advisory type for one source column: Number for plain decimals, Date for
 * YYYY-MM-DD dates and spreadsheet date cells (from 1900 in a large import),
 * Yes/No for spreadsheet TRUE/FALSE cells, otherwise Text. Text values with
 * Excel's Text format (@) stay Text even if they look numeric. The user
 * still confirms it, and the core remains the parser and validator.
 */
export function suggestColumnType(rows: readonly SourceCell[][], column: number, large = false): ImportColumnType {
  let numbers = 0, dates = 0, booleans = 0;
  for (const row of rows) {
    const cell = row[column];
    if (!cell || cell.value.kind === "empty") continue;
    const { value } = cell;
    if (value.kind === "text" && cell.style.number_format === "@") return "text";
    if (value.kind === "number") {
      if (!Number.isFinite(value.value) || Object.is(value.value, -0)) return "text";
      numbers++;
    } else if (value.kind === "text" && losslessNumberText(value.value)) {
      numbers++;
    } else if ((value.kind === "text" && isoDateText(value.value)) || value.kind === "date") {
      if (large && value.value < LARGE_IMPORT_FIRST_DATE) return "text";
      dates++;
    } else if (value.kind === "boolean") {
      booleans++;
    } else {
      return "text";
    }
    if (Number(numbers > 0) + Number(dates > 0) + Number(booleans > 0) > 1) return "text";
  }
  return numbers > 0 ? "number" : dates > 0 ? "date" : booleans > 0 ? "boolean" : "text";
}

export function sourcePreviewText(value: SourceValue | undefined): string {
  if (!value || value.kind === "empty") return "";
  if (value.kind === "boolean") return value.value ? "TRUE" : "FALSE";
  return String(value.value);
}

/** Whether Work can use Auto to preserve at least one literal source scalar in this column. */
export function supportsAutoImport(rows: readonly SourceCell[][], column: number): boolean {
  return rows.some((row) => {
    const cell = row[column];
    const kind = cell?.value.kind;
    return cell?.formula === null && (kind === "number" || kind === "date" || kind === "boolean");
  });
}

/** Whether source values in a column include both Number and Text cells. */
export function mixesNumbersAndText(rows: readonly SourceCell[][], column: number): boolean {
  let number = false, text = false;
  for (const row of rows) {
    const kind = row[column]?.value.kind;
    number ||= kind === "number";
    text ||= kind === "text";
    if (number && text) return true;
  }
  return false;
}

/** Work's working-size import limits (`WORKING_LIMITS`, `MAX_WORKING_*_BYTES`), in the person's words. */
export const IMPORT_LIMITS_DESCRIPTION = "A workbook can hold up to 32 sheets of 32 columns each, with 10,000 rows, 100,000 filled cells and 100,000 formulas in all. One sheet without formulas can hold up to 20,000 rows. The file can be up to 16 MB, and an Excel file can unpack to at most 64 MB.";

const BEYOND_LIMITS = /\b(?:TableRows|TableFields|PopulatedCells|TotalEntities) capacity exceeded|Text capacity requires|capacity requires|exceeds 8,406|row exceeds 8,406|CSV exceeds|exceeds .*(row|column|cell) bounds|25,218|25218|logical cells|(?:cell column|worksheet row).*exceeds profile|XML structure exceeds bounded profile|bounded Text\/Number capacity rectangle/i;
const DAMAGED = /unclosed quoted field|Missing ZIP|invalid ZIP|not a valid|malformed|truncated/i;

/** Plain-language inspection refusal; the producer's detail stays visible. */
export function importRefusalMessage(error: unknown): string {
  const detail = error instanceof Error && error.message.length > 0 ? error.message : "";
  // Work's typed capacity refusal (#588) is the authority; the patterns cover older producer wording.
  // #638/#639: an import over the admitted profile names the limit and the
  // sheet Work refused, instead of the older general beta sentence.
  const failure = (error as { failure?: FailureProjection } | null)?.failure;
  if (failure && isCapacityFailure(failure)) return importCapacityMessage(failure);
  const capacity = failure?.code === "capacity_exceeded";
  const lead = capacity || BEYOND_LIMITS.test(detail)
    ? `This file is outside what this beta can open. ${IMPORT_LIMITS_DESCRIPTION}`
    : DAMAGED.test(detail)
      ? "This file could not be read. It may be damaged, or not a valid CSV or Excel (.xlsx) file."
      : "The spreadsheet could not be inspected.";
  return detail ? `${lead} Nothing was imported. (Details: ${detail})` : `${lead} Nothing was imported.`;
}

/** Format known confirmation refusals; retain recovery/unknown outcome wording. */
export function importConfirmationMessage(message: string, ledger: readonly FidelityFinding[] = []): string {
  if (/unknown|refresh|recovery|could not be confirmed|stopped unexpectedly/i.test(message)) return message;
  if (/blocking fidelity findings prevent import/i.test(message)) {
    const details = ledger.filter(finding => finding.blocking)
      .map(finding => `${finding.location}: ${finding.message}`).join(" ");
    if (details) message = `The import was not applied. (Details: ${details})`;
  }
  if (BEYOND_LIMITS.test(message) || DAMAGED.test(message)) return importRefusalMessage(new Error(message));
  if (/conversion requires.*finite.*Number|source Number is not finite|nonfinite.*Number/i.test(message)) {
    return `A column could not be converted to Number. Check its values or choose Text. Nothing was imported. (Details: ${message})`;
  }
  return message;
}

/**
 * The person's column types for one import inspection. A choice belongs to
 * the exact suggestions it was made from, so a newer inspection never shows
 * or submits types chosen for an earlier one, and the first render already
 * uses the current suggestions.
 */
export interface ImportTypeChoice {
  readonly basis: ImportColumnType[][];
  readonly types: ImportColumnChoice[][];
  readonly explicit: ReadonlySet<string>;
}

export function chosenImportTypes(choice: ImportTypeChoice | null, suggestions: ImportColumnType[][]): ImportColumnChoice[][] {
  return choice !== null && choice.basis === suggestions ? choice.types : suggestions;
}

export function importColumnTypes(
  format: SpreadsheetFormat,
  choice: ImportTypeChoice | null,
  suggestions: ImportColumnType[][],
  sheets: readonly { rows: SourceWorkbook["sheets"][number]["rows"] }[],
): (ImportColumnType | "auto")[][] {
  const types = chosenImportTypes(choice, suggestions);
  if (format === "csv") return types;
  const explicit = choice?.basis === suggestions ? choice.explicit : undefined;
  return types.map((row, sheet) => row.map((type, column) => {
    if (type !== "text" || explicit?.has(`${sheet}:${column}`)) return type;
    // Work #1197 only considers Auto when Text would coerce a source scalar.
    const canPreserveType = supportsAutoImport(sheets[sheet]!.rows, column);
    return canPreserveType ? "auto" : type;
  }));
}

export function chooseImportType(
  choice: ImportTypeChoice | null,
  suggestions: ImportColumnType[][],
  sheet: number,
  column: number,
  type: ImportColumnChoice,
): ImportTypeChoice {
  const current = chosenImportTypes(choice, suggestions);
  const explicit = new Set(choice?.basis === suggestions ? choice.explicit : undefined);
  explicit.add(`${sheet}:${column}`);
  return {
    basis: suggestions,
    types: current.map((types, index) => index !== sheet ? types : types.map((value, index2) => index2 === column ? type : value)),
    explicit,
  };
}
