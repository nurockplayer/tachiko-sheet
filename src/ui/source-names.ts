import kitManifest from "../../public/core-kit/artifact-manifest.json";
import { tableColumns } from "./projection-access.js";
import type { InteropMetadata, WorkbookView } from "../contracts.js";

// Display names for imported work come from Work's metadata and the file name.
// Keys and ids remain the only identities.
export interface SourceNames {
  title: string | null;
  table(collectionId: string): string | null;
  column(collectionId: string, fieldId: string): string | null;
  /** Resolve a catalog field with the same metadata/presence rule as a table projection. */
  catalogColumn(collectionId: string, fieldId: string, displayName: string, displayNameExplicit?: boolean): string | null;
}

// This is a projection feature marker, not a method. A rollback kit must keep
// metadata precedence and the imported-heading Rename gate.
export const supportsExplicitDisplayNames = kitManifest.capabilities?.includes("columnDisplayNameExplicit") ?? false;

function label(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function sourceNames(
  metadata: InteropMetadata | null, fileName: string | null,
  table: WorkbookView["table"] | null = null,
  explicitDisplayNames = supportsExplicitDisplayNames,
): SourceNames {
  const sheets = new Map(metadata?.sheets.map((sheet) => [sheet.schema_id, sheet]));
  const columns = new Map(table ? tableColumns(table).map(column => [column.id, column]) : []);
  const singleCsvLike = metadata?.sheets.length === 1 && /\.csv$/i.test(fileName ?? "");
  const resolveColumn = (collectionId: string, fieldId: string, displayName: string, displayNameExplicit: boolean) => {
    // Work owns stored name presence, including an explicit name equal to its
    // generated key. Never infer it from spelling. Preserve its exact text.
    if (explicitDisplayNames && displayNameExplicit) return displayName;
    const sheet = sheets.get(collectionId);
    const metadataName = sheet?.has_header ? sheet.columns.find(column => column.field_id === fieldId)?.name : null;
    // With the qualified rule, keep the metadata spelling exactly as export
    // does, except that a blank heading keeps the projected-name fallback so
    // the column stays identifiable. Older kits keep the trimmed label.
    const imported = explicitDisplayNames ? (metadataName?.trim() ? metadataName : null) : label(metadataName);
    return imported ?? (displayName || null);
  };
  return {
    title: metadata ? label(fileName) : null,
    table(collectionId) {
      const sheet = sheets.get(collectionId);
      if (!sheet) return null;
      if (!singleCsvLike || sheet.name !== "Imported table") return label(sheet.name);
      const stem = fileName!.replace(/\.csv$/i, "").trim();
      const worksheetName = stem.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\ufffe\uffff:\\/?*[\]]/gu, "_")
        .replace(/_(?=x[0-9a-f]{4}_)/gi, "-")
        .slice(0, 31).replace(/[\ud800-\udbff]$/u, "").replace(/^[\s']+|[\s']+$/g, "");
      return /^history$/i.test(worksheetName) ? `${worksheetName}_` : worksheetName || sheet.name;
    },
    column(collectionId, fieldId) {
      const current = table?.collection.id === collectionId ? columns.get(fieldId) : undefined;
      return resolveColumn(collectionId, fieldId, current?.display_name ?? "", current?.display_name_explicit === true);
    },
    catalogColumn: resolveColumn,
  };
}

// Work's display-name whitespace (ADR-0043), trimmed before names are compared.
const NAME_SPACE = "\\t-\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const NAME_EDGES = new RegExp(`^[${NAME_SPACE}]+|[${NAME_SPACE}]+$`, "gu");
const MAX_NAME_BYTES = 4_096;
// Scalars Work refuses inside a display name (control characters, line separators).
const FORBIDDEN_NAME_SCALAR = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;

/**
 * Names a duplicate's columns after the names this table shows, keyed by
 * source field id. Work trims names and refuses two columns with the same
 * name, so a name it would refuse (a line break, " Amount " beside
 * "Amount") is left out and that column keeps Work's own name.
 */
export function copyColumnNames(
  columns: ReadonlyArray<{ id: string; display_name: string }>,
  shown: (field: string) => string | null,
): Record<string, string> {
  const named = new Map<string, string>();
  for (const column of columns) {
    const name = (shown(column.id) ?? "").replace(NAME_EDGES, "");
    if (name !== "" && name !== column.display_name && !FORBIDDEN_NAME_SCALAR.test(name)
      && new TextEncoder().encode(name).length <= MAX_NAME_BYTES) named.set(column.id, name);
  }
  // A dropped name gives that column back its own name, which can collide
  // with a name kept so far; repeat until every name is unique. Work's own
  // names are already unique, so this ends.
  for (;;) {
    const counts = new Map<string, number>();
    for (const column of columns) {
      const name = named.get(column.id) ?? column.display_name;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const colliding = [...named].filter(([, name]) => counts.get(name)! > 1).map(([field]) => field);
    if (colliding.length === 0) return Object.fromEntries(named);
    for (const field of colliding) named.delete(field);
  }
}
