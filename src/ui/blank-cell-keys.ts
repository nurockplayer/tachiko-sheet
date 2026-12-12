import type { WorkbookView } from "../contracts.js";
import type { CellAddress } from "./clipboard.js";
import type { GridNavigationPosition } from "./grid-navigation.js";
import { rowEntity } from "./projection-access.js";
import { rowSource } from "./row-source.js";

export function startBlankCellEdit(
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "preventDefault">,
  beginEdit: (seed?: string) => void,
): void {
  const printable = event.key.length === 1 && event.key !== " ";
  if (printable || (!event.shiftKey && (event.key === "Enter" || event.key === "F2"))) {
    event.preventDefault();
    beginEdit(printable ? event.key : undefined);
  }
}

export function blankCellCommitOffset(key: string, direction: number): CellAddress {
  return key === "Enter" ? { row: direction, column: 0 } : { row: 0, column: direction };
}

export function focusWrittenCell(
  { row, column }: CellAddress,
  offset: CellAddress | undefined,
  grid: {
    table: WorkbookView["table"] | null;
    sheetColumns: readonly { id: string }[];
    columns: readonly { id: string }[];
    rowIndexByEntity: ReadonlyMap<string, number>;
    focusTableSpace: (row: number, column: number) => boolean;
    focusCell: (entity: string, field: string) => void;
  },
): GridNavigationPosition | null {
  const record = grid.table && rowSource(grid.table).rowAt(row);
  const field = grid.sheetColumns[column];
  if (!record || !field) return null;
  const entity = rowEntity(record);
  if (offset) {
    const visibleRow = grid.rowIndexByEntity.get(entity);
    const visibleColumn = grid.columns.findIndex(candidate => candidate.id === field.id);
    if (visibleRow !== undefined && visibleColumn >= 0 &&
        grid.focusTableSpace(visibleRow + offset.row, visibleColumn + offset.column)) {
      // A horizontal move can start a Tab run once Work has allocated the row.
      return offset.row === 0 && grid.columns[visibleColumn + offset.column] ? { entity, field: field.id } : null;
    }
  }
  grid.focusCell(entity, field.id);
  return null;
}
