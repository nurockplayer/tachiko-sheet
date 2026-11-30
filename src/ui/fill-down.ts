import type { CellEdit } from "../contracts.js";
import { cellEditSlot, pastedCellEdit } from "./cell-edit-slot.js";
import { clipboardBoolean, EDIT_CELLS_MAX, type CellRectangle } from "./clipboard.js";
import { fillIndex, fillSeries } from "./fill-series.js";
import { fieldForColumn, type TableColumn, type TableRow } from "./projection-access.js";
import type { FormulaCopy } from "../../public/core-kit/runtime/protocol.js";

export class FillDownRefusal extends Error {}

export type FillDownPlan =
  | { kind: "formula"; request: FormulaCopy; count: number }
  | { kind: "values"; edits: CellEdit[]; count: number };

const NON_EDITABLE = "The fill range includes a calculated or non-editable cell. Nothing was filled.";

/**
 * A reference to the formula's own row follows the row; a reference to
 * another row stays on that row. Shared by fill down and formula paste.
 */
export const FORMULA_COPY_AXES: Pick<FormulaCopy, "fixed_references" | "relative_rows" | "relative_columns"> = {
  fixed_references: [], relative_rows: false, relative_columns: false,
};

/**
 * `stored` is true when the displayed rows are in stored order (no sort or
 * filter). A reference to the formula's own row follows the row; a reference
 * to another row stays on that row. Formula fill is only offered when display
 * order and stored order agree for vertical fills. The optional source
 * identifies a handle drag, which can also shift relative columns.
 */
export function fillDownPlan(rows: readonly TableRow[], columns: readonly TableColumn[], area: CellRectangle | null, native: boolean, stored = true, source?: CellRectangle, toggleSeries = false): FillDownPlan {
  if (!area || (!source && area.bottom <= area.top)) throw new FillDownRefusal("Select at least two rows to fill down.");
  const handleDrag = source !== undefined;
  source ??= { ...area, bottom: area.top };
  const horizontal = area.left !== source.left || area.right !== source.right;
  const sourceStart = horizontal ? source.left : source.top;
  const sourceLength = (horizontal ? source.right : source.bottom) - sourceStart + 1;
  const width = area.right - area.left + 1;
  const height = area.bottom - area.top + 1;
  const count = width * height - (source.right - source.left + 1) * (source.bottom - source.top + 1);
  if (count > EDIT_CELLS_MAX) throw new FillDownRefusal(`The fill range exceeds the ${EDIT_CELLS_MAX.toLocaleString("en-US")}-cell limit. Nothing was filled.`);
  if (!native) throw new FillDownRefusal("This table cannot be filled here. Nothing was filled.");

  if (sourceLength === 1 && source.left !== source.right && columns.slice(source.left, source.right + 1).some(column => fieldForColumn(rows[source.top]!, column.id)?.formula != null)) {
    throw new FillDownRefusal("Fill a formula down one column at a time. Nothing was filled.");
  }
  const edits: CellEdit[] = [];
  const destinations: FormulaCopy["destinations"] = [];
  const seriesByLane = new Map<number, (index: number) => string>();
  let formulaSource: FormulaCopy["source"] | undefined;
  for (let columnIndex = area.left; columnIndex <= area.right; columnIndex += 1) {
    for (let rowIndex = area.top; rowIndex <= area.bottom; rowIndex += 1) {
      if (rowIndex >= source.top && rowIndex <= source.bottom && columnIndex >= source.left && columnIndex <= source.right) continue;
      const sourceRow = rows[horizontal ? rowIndex : source.top];
      const sourceColumn = columns[horizontal ? source.left : columnIndex];
      const row = rows[rowIndex], column = columns[columnIndex];
      if (!sourceRow || !sourceColumn || !row || !column) throw new FillDownRefusal(NON_EDITABLE);
      const field = fieldForColumn(sourceRow, sourceColumn.id);
      const slot = cellEditSlot(row, column);
      if (field?.formula != null) {
        if (sourceLength !== 1) throw new FillDownRefusal("Fill a formula from one source cell. Nothing was filled.");
        if (source.top !== source.bottom) throw new FillDownRefusal("Fill a formula sideways one row at a time. Nothing was filled.");
        if (!horizontal && !stored) throw new FillDownRefusal("Clear the sort and filter to fill a formula down. Nothing was filled.");
        const targetField = fieldForColumn(row, column.id);
        const target = slot?.target ?? (targetField?.formula != null ? targetField.target : undefined);
        if (!target) throw new FillDownRefusal(NON_EDITABLE);
        formulaSource = field.target;
        destinations.push(target);
      } else {
        if (!slot || slot.formula) throw new FillDownRefusal(NON_EDITABLE);
        let raw: string;
        if (handleDrag) {
          const lane = horizontal ? rowIndex : columnIndex;
          let series = seriesByLane.get(lane);
          if (!series) {
            const values = [];
            const originals: string[] = [];
            for (let offset = 0; offset < sourceLength; offset += 1) {
              const seedRow = rows[horizontal ? rowIndex : sourceStart + offset]!;
              const seedColumn = columns[horizontal ? sourceStart + offset : columnIndex]!;
              const seed = fieldForColumn(seedRow, seedColumn.id);
              if (seed?.formula) throw new FillDownRefusal("Fill a formula from one source cell. Nothing was filled.");
              const seedSlot = cellEditSlot(seedRow, seedColumn);
              if (!seedSlot) throw new FillDownRefusal(NON_EDITABLE);
              values.push(seed?.stored ?? null);
              originals.push(seedSlot.original);
            }
            series = fillSeries(values, toggleSeries) ?? (index => originals[fillIndex(index, originals.length)]!);
            seriesByLane.set(lane, series);
          }
          raw = series((horizontal ? columnIndex : rowIndex) - sourceStart);
        } else {
          const sourceSlot = cellEditSlot(sourceRow, sourceColumn);
          if (!sourceSlot) throw new FillDownRefusal(NON_EDITABLE);
          raw = sourceSlot.original;
        }
        if (slot.kind === "boolean" && raw !== "" && !/^(true|false)$/i.test(raw)) {
          throw new FillDownRefusal("A filled Yes/No value must be true or false. Nothing was filled.");
        }
        const edit = pastedCellEdit(slot, clipboardBoolean(raw, slot.kind), native);
        if (edit) edits.push(edit);
      }
    }
  }
  return formulaSource
    ? { kind: "formula", request: { source: formulaSource, destinations, ...FORMULA_COPY_AXES, relative_columns: horizontal }, count }
    : { kind: "values", edits, count };
}
