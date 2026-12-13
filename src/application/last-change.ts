import type { FieldBatchProjection, FieldTarget, PublicationProjection } from "../../public/core-kit/experimental-client.js";
import { rowEntity, type WorkbookView } from "../contracts.js";
import { fieldDisplay } from "../ui/field-display.js";
import { cellKey, fieldForColumn } from "../ui/projection-access.js";

type ChangeRow = {
  target: FieldTarget;
  /** Null means the projection did not supply a value. An explicit blank is "". */
  was: string | null;
  now: string | null;
};

export type LastChange =
  | { kind: "stale" }
  | { kind: "many" }
  | {
      kind: "report";
      direct: ChangeRow[];
      recalculated: { changed: ChangeRow[]; unchanged: ChangeRow[]; unknown: ChangeRow[] };
    };

export function buildLastChange(
  beforeView: WorkbookView,
  publication: PublicationProjection,
  after: FieldBatchProjection,
): LastChange {
  if (beforeView.revision !== publication.base_revision || after.revision !== publication.resulting_revision) {
    return { kind: "stale" };
  }
  if (publication.many) return { kind: "many" };

  const rows = new Map(beforeView.table.rows.map(row => [rowEntity(row), row]));
  const columns = new Map(beforeView.table.columns.map(column => [column.id, column]));
  const afterFields = new Map(after.fields.map(field => [cellKey(field.target.entity, field.target.field), field]));

  function change(target: FieldTarget): ChangeRow {
    const row = rows.get(target.entity);
    const column = columns.get(target.field);
    const previous = row && fieldForColumn(row, target.field);
    const current = afterFields.get(cellKey(target.entity, target.field));
    const was = row?.blank_fields?.includes(target.field) ? "" :
      previous ? fieldDisplay(previous, column?.required, column?.number_format).text : null;
    const now = current ? fieldDisplay(current, column?.required, column?.number_format).text : null;
    return { target, was, now };
  }

  const direct = publication.fields.map(change);
  const recalculated: Extract<LastChange, { kind: "report" }>["recalculated"] = {
    changed: [], unchanged: [], unknown: [],
  };
  for (const target of publication.affected_calculations) {
    const row = change(target);
    if (row.was === null || row.now === null) recalculated.unknown.push(row);
    else if (row.was === row.now) recalculated.unchanged.push(row);
    else recalculated.changed.push(row);
  }
  return { kind: "report", direct, recalculated };
}
