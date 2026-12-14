import type { SalesCatalogLayoutMarker, SalesEntryTipMarker, WorkbookView } from "../contracts.js";
import { cellDisplay } from "./field-display.js";
import { fieldForColumn, rowEntity, tableColumns } from "./projection-access.js";
import { rowSource } from "./row-source.js";

export function salesEntryFocusTarget(view: WorkbookView, marker: SalesEntryTipMarker | null): { entity: string; field: string } | null {
  if (!marker || marker.occurrence !== view.occurrence || marker.collection !== view.table.collection.key || marker.field !== "price") return null;
  return catalogPriceFocusTarget(view);
}

export function salesCatalogFocusTarget(view: WorkbookView, marker: SalesCatalogLayoutMarker | null): { entity: string; field: string } | null {
  if (!salesCatalogLayoutEligible(view, marker)) return null;
  return catalogPriceFocusTarget(view);
}

function catalogPriceFocusTarget(view: WorkbookView): { entity: string; field: string } | null {
  const columns = tableColumns(view.table);
  const priceColumns = columns.filter((column) => column.key === "price");
  const codeColumns = columns.filter((column) => column.key === "code");
  if (priceColumns.length !== 1 || codeColumns.length !== 1) return null;
  const priceColumn = priceColumns[0]!;
  const codeColumn = codeColumns[0]!;
  const penRows = rowSource(view.table).allRowsForNow().filter((row) => cellDisplay(row, codeColumn).text === "PEN");
  if (penRows.length !== 1) return null;
  const row = penRows[0]!;
  const priceField = fieldForColumn(row, priceColumn.id);
  return priceField ? { entity: rowEntity(row), field: priceField.target.field } : null;
}

export function salesCatalogLayoutEligible(view: WorkbookView, marker: SalesCatalogLayoutMarker | null): boolean {
  if (!marker || marker.occurrence !== view.occurrence || marker.collectionId !== view.table.collection.id) return false;
  const keys = tableColumns(view.table).map((column) => column.key);
  return keys.length === 3 && new Set(keys).size === 3 && ["code", "category", "price"].every((key) => keys.includes(key));
}
