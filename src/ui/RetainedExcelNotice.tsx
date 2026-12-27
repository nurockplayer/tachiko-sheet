import type { LocalHistorySnapshot } from "../application/local-history.js";
import type { FieldTarget, WorkbookView } from "../contracts.js";
import { cellKey, type TableColumn } from "./projection-access.js";
import "./retained-excel.css";

export const RETAINED_REASON = "Excel’s last value. It will not recalculate in Tachiko.";

export function retainedGrid(history: LocalHistorySnapshot, view: WorkbookView | null,
  rows: ReadonlyMap<string, number>, columns: readonly TableColumn[]) {
  const retained = history.retainedExcel;
  if (!view || view.occurrence !== history.occurrence || view.revision !== history.revision ||
      !retained || (!retained.cells.length && !retained.unavailable)) return null;
  const indices = new Map(columns.map((column, index) => [column.id, index]));
  const sheet = retained.cells.filter(cell => cell.schema === view.table.collection.id);
  const visible = sheet.filter(cell => rows.has(cell.entity) && indices.has(cell.field)).sort((a, b) =>
    rows.get(a.entity)! - rows.get(b.entity)! || indices.get(a.field)! - indices.get(b.field)!);
  const byKey = new Map(sheet.map(cell => [cellKey(cell.entity, cell.field), cell]));
  return { retained, visible, byKey };
}

export function RetainedExcelNotice({ grid, focusedKey, disabled, onSelect }: {
  grid: NonNullable<ReturnType<typeof retainedGrid>>;
  focusedKey: string | null;
  disabled: boolean;
  onSelect(target: FieldTarget): void;
}) {
  const { retained, visible, byKey } = grid;
  const selected = focusedKey ? byKey.get(focusedKey) : undefined;
  const index = selected ? visible.indexOf(selected) : -1;
  const count = retained.cells.length;
  return <div className="ts-retained-excel">
    {count > 0 && <span>{count === 1 ? "1 marked cell keeps" : `${count} marked cells keep`} Excel’s last value. {count === 1 ? "It" : "These results"} will not recalculate.</span>}
    {count !== visible.length && <span>{visible.length} visible on this sheet.</span>}
    {visible.length > 0 && <button type="button" className="ts-button" disabled={disabled}
      aria-label="Next retained Excel result" onClick={() => onSelect(visible[(index + 1) % visible.length]!)}>
      Next result{index >= 0 ? ` (${index + 1}/${visible.length})` : ""}
    </button>}
    {retained.historical
      ? <span>At import, {retained.imported} {retained.imported === 1 ? "formula was" : "formulas were"} saved as static Excel values. These values do not recalculate. Tachiko cannot verify their current locations.</span>
      : retained.unavailable > 0 && <span>Tachiko imported {retained.imported} {retained.imported === 1 ? "formula" : "formulas"} as Excel’s last value. These values will not recalculate. {retained.unavailable} could not be located for marking.</span>}
    {selected && <span className="ts-retained-original">{selected.formula
      ? <>Original Excel formula <code>{selected.formula}</code></> : "Original formula unavailable"}</span>}
  </div>;
}
