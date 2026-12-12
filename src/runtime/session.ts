/**
 * Bounded Sheet runtime adapter over the intact public core-kit entry.
 *
 * Owns exactly one resident public client. It keeps only opaque occurrence
 * scope/revision plus the current collection handle; every returned
 * WorkbookView is a disposable projection rebuilt from actual core calls.
 * Rust/core stays the sole authority for meaning, validation and publication.
 */
import type {
  AutoSumSelection,
  CanonicalProjectFile,
  FieldProjection,
  OpenedProjection,
  OpenedWindowProjection,
  PublicationProjection,
  TableProjection,
} from "../../public/core-kit/experimental-client.js";
import type { PositionalCellMove } from "../../public/core-kit/runtime/protocol.js";
import type { A1Geometry, A1RefusalCode, A1Translation, A1TranslationNote, CellStyleChange, CapacityProjection, SelectionStatisticsProjection, SelectionStatisticsRange, ColumnTotalsProjection, DistinctValuesProjection, DuplicateCollectionProjection, FieldConstraintInput, FormulaCopy, GroupDimension, GroupScope, GroupTotalsProjection, KeyedGroupedSumProjection, TableWindowProjection, DateFormat, NumberFormat, CellAlignment } from "../../public/core-kit/runtime/protocol.js";
import { MAX_WIRE_REQUEST_BYTES, MAX_PROJECT_TRANSFER_BYTES } from "../host/native-runtime.js";
import type {
  CleanupOperation,
  ImportOptions,
  ImportSelection,
  InteropMetadata,
  SpreadsheetFormat,
  SourceWorkbook,
} from "../../public/core-kit/runtime/interop-protocol.js";
import {
  UnknownOperationOutcomeError,
  requireWorkFileSize,
  bindingCatalogContainsDate,
  DATE_SUMMARY_UNSUPPORTED_MESSAGE,
  type CoreKit,
  type FieldTarget,
  type KitLoader,
  type ScalarEdit,
  type ScalarValueEdit,
  type NewTableColumn,
  type RowInitializer,
  type CellEdit,
  type CellMove,
  type CellStyleRows,
  type PasteCellInput,
  type ColumnInitializer,
  type A1RenderRequest,
  type A1TranslationRequest,
  type ConfirmedPublication,
  type SheetRuntime,
  type StoredSortRequest,
  type ImportedWorkbook,
  type KeyedGroupedSumBindingCatalog,
  type KeyedGroupedSumBindingChoice,
  type KeyedGroupedSumResult,
  type OpaqueProjectExport,
  type ViewWitness,
  type WorkbookView,
  type PresentOpeningWindow,
} from "../contracts.js";

const patchRowIndices = new WeakMap<TableProjection["rows"], {
  columns: TableProjection["columns"];
  display: boolean;
  indices: Map<string, number>;
}>();

/**
 * Kept here because the save-closure adapter serves only contracts and session.
 * Patch disposable rows so the patched view deep-equals a reloaded view.
 * Preserve untouched row identities and match the selected read path's display text.
 */
export function patchTable(table: TableProjection, changed: FieldProjection[], display = false): TableProjection | null {
  const columnIds = table.columns.map(column => column.id);
  const columns = new Set(columnIds);
  if (columns.size !== columnIds.length) return null;
  const updates = new Map<string, Map<string, FieldProjection>>();
  for (const field of changed) {
    if (!columns.has(field.target.field)) return null;
    let row = updates.get(field.target.entity);
    if (!row) updates.set(field.target.entity, row = new Map());
    const previous = row.get(field.target.field);
    if (previous && !sameValue(previous, field)) return null;
    row.set(field.target.field, field);
  }
  let index = patchRowIndices.get(table.rows);
  if (index?.columns !== table.columns || index.display !== display) {
    index = { columns: table.columns, display, indices: new Map() };
    for (const [position, row] of table.rows.entries()) {
      const blanks = row.blank_fields ?? [];
      if (row.fields.length + blanks.length !== columnIds.length) return null;
      // Stored fields and blanks partition the columns in projection order.
      let fieldIndex = 0, blankIndex = 0;
      for (const id of columnIds) {
        const field = row.fields[fieldIndex];
        if (field?.target.field === id) {
          if ((!display && Object.hasOwn(field, "display")) || field.blank === true || field.target.entity !== row.id) return null;
          fieldIndex++;
        } else if (blanks[blankIndex] === id) {
          blankIndex++;
        } else {
          return null;
        }
      }
      if (!index.indices.has(row.id)) index.indices.set(row.id, position);
    }
  }
  // A patch preserves row order, and unchanged rows have already been checked.
  const rows = table.rows.slice();
  for (const [entity, changes] of updates) {
    const position = index.indices.get(entity);
    if (position === undefined) return null;
    const row = table.rows[position]!;
    const present = new Map(row.fields.map(field => [field.target.field, field]));
    for (const [id, field] of changes) {
      if (field.blank === true) present.delete(id);
      else {
        if (display) present.set(id, field);
        else {
          const { display: _display, ...replacement } = field;
          present.set(id, replacement);
        }
      }
    }
    const fields = columnIds.flatMap(id => present.has(id) ? [present.get(id)!] : []);
    const blank_fields = columnIds.filter(id => !present.has(id));
    const { blank_fields: _oldBlanks, ...rest } = row;
    rows[position] = { ...rest, fields, ...(blank_fields.length ? { blank_fields } : {}) };
  }
  patchRowIndices.set(rows, index);
  return { ...table, rows };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return Array.isArray(a) === Array.isArray(b) && Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

export type SheetSessionErrorCode =
  | "not-open"
  | "closed"
  | "stale-witness"
  | "session-replaced"
  | "incoherent-reply"
  | "capability-missing";

/**
 * A local refusal or an invalidated reply. Nothing here claims a semantic
 * result: either no request was dispatched, or a dispatched reply arrived
 * after the session it belonged to was closed/replaced and was discarded.
 */
export class SheetSessionError extends Error {
  readonly code: SheetSessionErrorCode;

  constructor(code: SheetSessionErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SheetSessionError";
    this.code = code;
  }
}

/** Kit/client startup failed before Sheet dispatched any mutating operation. */
export class RuntimeStartupError extends Error {
  constructor(cause: unknown) {
    super("The local runtime could not complete its startup check.", { cause });
    this.name = "RuntimeStartupError";
  }
}

/** Publication succeeded, but its replacement projection could not be confirmed. */
export class PublishedProjectionRecoveryError extends Error {
  readonly publication: PublicationProjection;

  constructor(publication: PublicationProjection, cause: unknown) {
    super("The change was published, but the current work could not be confirmed.", { cause });
    this.name = "PublishedProjectionRecoveryError";
    this.publication = publication;
  }
}

/** Open replaced the resident work, but its first projection was not coherent. */
export class OpenedProjectionRecoveryError extends Error {
  readonly operationOutcome: "opened" | "unknown";

  constructor(cause: unknown, operationOutcome: "opened" | "unknown" = "opened") {
    super(
      operationOutcome === "unknown"
        ? "The open request outcome is unknown; its current projection could not be confirmed."
        : "The new work opened, but its current projection could not be confirmed.",
      { cause },
    );
    this.name = "OpenedProjectionRecoveryError";
    this.operationOutcome = operationOutcome;
  }
}

/** Refresh proved that an unknown open left no resident project available. */
export class NoResidentWorkError extends Error {
  constructor(cause: unknown) {
    super("No resident work is available.", { cause });
    this.name = "NoResidentWorkError";
  }
}

type PublicClient = ReturnType<CoreKit["createExperimentalDesignerClient"]>;
type ReadyKit = { kit: CoreKit; client: PublicClient };

/** Opaque handles for the live occurrence; not a mirror of document state. */
interface ActiveWork {
  scope: string;
  revision: string;
  collection: string;
}

interface CoherentRead {
  view: WorkbookView;
  collection: string;
  summaryDefinitionIds?: readonly string[];
}

const COHERENT_READ_ATTEMPTS = 3;
/** Work's largest table window (A-03). */
const WHOLE_TABLE_QUERY_ROWS = 1_000;
const WINDOW_ROWS = 256;
const WINDOW_BATCH = 4;
// The entity list of a totals query, kept under the 64 KiB wire request limit.
export const COLUMN_TOTALS_ENTITY_BYTES = 60_000;

/** Work's grouped-totals refusal codes Sheet reports as a readable message. */
export type GroupTotalsRefusalCode = "group_limit_exceeded" | "result_size_exceeded" | "invalid_group_query";

/** One grouped-totals read: Work's reply, a named refusal, or nothing to show. */
export type GroupTotalsOutcome =
  | { kind: "result"; projection: GroupTotalsProjection }
  | { kind: "refused"; code: GroupTotalsRefusalCode; message: string };

const GROUP_REFUSAL_CODES: readonly GroupTotalsRefusalCode[] = [
  "group_limit_exceeded",
  "result_size_exceeded",
  "invalid_group_query",
];

/** One read-only A1 translation: Work's source and notes, or its located refusal. */
export type A1TranslationOutcome =
  | { kind: "translated"; revision: string; source: string; notes: A1TranslationNote[] }
  | {
      kind: "refused";
      code: A1RefusalCode | string;
      message: string;
      span: { start: number; end: number };
    };

const noop = (): void => undefined;

export function createSheetRuntime(loadKit: KitLoader): SheetRuntime {
  let ready: Promise<ReadyKit> | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  let active: ActiveWork | null = null;
  let liveRead: CoherentRead | null = null;
  let columnsRevision: string | null = null;
  let readDisplay = false;
  let residentCollection: string | null = null;
  let residentAvailable = false;
  // Work fixes this profile at admission. Ordinary imports (including
  // TextCapacity) keep the ordinary budget; working-size opens use the arena budget.
  let requestByteLimit = MAX_WIRE_REQUEST_BYTES;
  // Host session evidence from an acknowledged Work admission; never document state.
  let openedFromWorkFile = false;
  // New-table admission and authored schema keep the portable work-file copy
  // route, so their local copies stay portable `.ro` bytes.
  let requiresPortableSave = false;
  let importedMapping: InteropMetadata | undefined;
  let closed = false;
  let epoch = 0;

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task, task);
    tail = run.then(noop, noop);
    return run;
  }

  function loadKitOnce(): Promise<ReadyKit> {
    if (ready === null) {
      ready = (async () => {
        try {
          const kit = await loadKit();
          const client = kit.createExperimentalDesignerClient();
          try {
            const occurrence = await client.observeOccurrence();
            if (!isOccurrenceProjection(occurrence)) {
              throw new Error("The runtime startup observation was not a valid occurrence projection.");
            }
          } catch (cause) {
            if (!isNoProjectOpen(kit, cause)) throw cause;
          }
          return { kit, client };
        } catch (cause) {
          if (cause instanceof RuntimeStartupError) throw cause;
          throw new RuntimeStartupError(cause);
        }
      })();
    }
    return ready;
  }

  function isOccurrenceProjection(value: unknown): value is { scope: string; revision: string } {
    if (typeof value !== "object" || value === null) return false;
    const occurrence = value as { scope?: unknown; revision?: unknown };
    return typeof occurrence.scope === "string" && occurrence.scope.length > 0 &&
      typeof occurrence.revision === "string" && occurrence.revision.length > 0;
  }

  function isNoProjectOpen(kit: CoreKit, error: unknown): boolean {
    return typeof kit.DesignerRuntimeError === "function" && error instanceof kit.DesignerRuntimeError &&
      (error as { failure?: { code?: string } }).failure?.code === "no_project_open";
  }

  function session(): ActiveWork {
    if (closed) {
      throw new SheetSessionError("closed", "The sheet session is closed.");
    }
    if (active === null) {
      throw new SheetSessionError("not-open", "No workbook is open.");
    }
    return active;
  }

  function resident(): string | null {
    if (closed) throw new SheetSessionError("closed", "The sheet session is closed.");
    if (!residentAvailable) throw new SheetSessionError("not-open", "No workbook is open.");
    return residentCollection;
  }

  function assertNotReplaced(expected: number): void {
    if (expected !== epoch) {
      throw new SheetSessionError(
        "session-replaced",
        "The sheet session changed before the reply could be used.",
      );
    }
  }

  function assertUsable(expected: number): void {
    if (closed) {
      throw new SheetSessionError("closed", "The sheet session closed before the reply could be used.");
    }
    assertNotReplaced(expected);
  }

  async function afterUsable<T>(expected: number, pending: Promise<T>): Promise<T> {
    const value = await pending;
    assertUsable(expected);
    return value;
  }

  async function afterNotReplaced<T>(expected: number, pending: Promise<T>): Promise<T> {
    const value = await pending;
    assertNotReplaced(expected);
    return value;
  }

  function classify(kit: CoreKit, cause: unknown): Error {
    if (typeof kit.DesignerRuntimeError === "function" && cause instanceof kit.DesignerRuntimeError) {
      return cause;
    }
    if (cause instanceof UnknownOperationOutcomeError || cause instanceof SheetSessionError) {
      return cause;
    }
    return new UnknownOperationOutcomeError(
      "The runtime did not report a trustworthy result for the dispatched operation.",
      { cause },
    );
  }

  function isNoProject(kit: CoreKit, error: unknown): boolean {
    return typeof kit.DesignerRuntimeError === "function" && error instanceof kit.DesignerRuntimeError
      && ["no_project", "no_project_open"].includes((error as { failure?: { code?: string } }).failure?.code ?? "");
  }

  /** Undoing a table's creation/duplication removes that exact collection. */
  function isMissingCollection(kit: CoreKit, error: unknown): boolean {
    return typeof kit.DesignerRuntimeError === "function" && error instanceof kit.DesignerRuntimeError
      && (error as { failure?: { code?: string } }).failure?.code === "missing_collection";
  }

  async function dispatch<T>(kit: CoreKit, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (cause) {
      throw classify(kit, cause);
    }
  }

  function requireWitness(witness: ViewWitness): ActiveWork {
    const live = session();
    if (witness.occurrence !== live.scope || witness.revision !== live.revision) {
      throw new SheetSessionError(
        "stale-witness",
        "The witness does not match the live occurrence and revision.",
      );
    }
    return live;
  }

  function hasFailureCode(kit: CoreKit, error: unknown, code: string): boolean {
    return typeof kit.DesignerRuntimeError === "function" && error instanceof kit.DesignerRuntimeError
      && (error as { failure?: { code?: string } }).failure?.code === code;
  }

  /**
   * The complete table at `revision`. Work refuses a whole-table read above
   * 1,000 rows (`use_window_query`), and display text is available on windows.
   * Until the grid reads windows itself (capacity A-04, #246), assemble Work's
   * unfiltered, unsorted windows in the same order as `queryTable`. Every
   * window is pinned to `revision` (a stale one is refused by Work), and a
   * window over Work's byte cap (`query_too_large`) is re-requested smaller.
   * Window replies carry the same profile flags as `queryTable` (Work #585)
   * and the whole-table column totals (Work #591), which every window repeats.
   */
  async function queryWholeTable(
    kit: CoreKit,
    client: PublicClient,
    expected: number,
    revision: string,
    key: string,
    openingWindow?: TableWindowProjection,
  ): Promise<{ table: TableProjection; columnsRevision: string | null; display: boolean }> {
    if (!openingWindow) {
      try {
        const table = await afterUsable(expected, dispatch(kit, () => client.queryTable(key)));
        if (!table.columns.some(column => column.number_format?.kind.type === "time" || (column.field_type === "date" && column.date_format && column.date_format !== "iso"))) {
          const window = await afterUsable(expected, dispatch(kit, () => client.queryTableWindow(table.revision, key, {}, 0, 0)));
          return { table, columnsRevision: window.revision === table.revision && window.collection.key === key
            ? window.columns_revision : null, display: false };
        }
      } catch (error) {
        if (!hasFailureCode(kit, error, "use_window_query")) throw error;
      }
    }
    // Keep the Worker fed while the page receives and decodes earlier windows.
    const readWindow = (start: number, count: number) => afterUsable(expected,
      dispatch(kit, () => client.queryTableWindow(revision, key, {}, start, count, { display: true })));
    const overByteCap = (error: unknown, count: number) => count > 1 && hasFailureCode(kit, error, "query_too_large");
    let count = WINDOW_ROWS;
    async function readFirstWindow(): Promise<TableWindowProjection> {
      for (;;) {
        try {
          return await readWindow(0, count);
        } catch (error) {
          if (!overByteCap(error, count)) throw error;
          count = Math.floor(count / 2);
        }
      }
    }
    const first = openingWindow ?? await readFirstWindow();
    function windowRows(window: TableWindowProjection, start: number, count: number): TableProjection["rows"] {
      // Every window must describe the same unfiltered table.
      if (window.collection.key !== key || window.total_rows !== window.unfiltered_rows) {
        throw new SheetSessionError("incoherent-reply", "Core table windows did not describe the requested table.");
      }
      const expectedRows = Math.min(count, first.total_rows - start);
      const partial = window.byte_limited && window.rows.length > 0 && window.rows.length < expectedRows;
      if (window.revision !== first.revision || window.columns_revision !== first.columns_revision ||
        window.collection.id !== first.collection.id || window.total_rows !== first.total_rows ||
        window.start !== start || (window.rows.length !== expectedRows && !partial) ||
        (window !== first && !sameTotals(window.column_totals, first.column_totals))) {
        throw new SheetSessionError("incoherent-reply", "Core table windows did not describe one table.");
      }
      return window.rows;
    }
    async function readRange(start: number, count: number): Promise<TableProjection["rows"]> {
      let window: TableWindowProjection;
      try {
        window = await readWindow(start, count);
      } catch (error) {
        if (!overByteCap(error, count)) throw error;
        const half = Math.floor(count / 2);
        const rows = await readRange(start, half);
        return start + half < first.total_rows
          ? rows.concat(await readRange(start + half, count - half))
          : rows;
      }
      const rows = windowRows(window, start, count);
      const remaining = Math.min(count, first.total_rows - start) - rows.length;
      return remaining > 0 ? rows.concat(await readRange(start + rows.length, remaining)) : rows;
    }
    const initialRows = windowRows(first, 0, openingWindow ? openingWindow.rows.length : count);
    const rangeCount = Math.ceil((first.total_rows - initialRows.length) / count);
    const ranges = new Array<TableProjection["rows"]>(rangeCount);
    let nextRange = 0;
    let failed = false;
    const readers = Array.from({ length: Math.min(rangeCount, WINDOW_BATCH) }, async () => {
      try {
        while (!failed && nextRange < rangeCount) {
          const range = nextRange++;
          ranges[range] = await readRange(initialRows.length + range * count, count);
        }
      } catch (error) {
        failed = true;
        throw error;
      }
    });
    for (const result of await Promise.allSettled(readers)) {
      if (result.status === "rejected") throw result.reason;
    }
    const rows = initialRows.concat(...ranges);
    return { columnsRevision: first.columns_revision, display: true, table: tableFromWindow(first, rows) };
  }

  function tableFromWindow(window: TableWindowProjection, rows: TableProjection["rows"]): TableProjection {
    return {
      ...(window.tracker_profile ? { tracker_profile: true } : {}),
      ...(window.native_table_profile ? { native_table_profile: true } : {}),
      cell_styling: window.cell_styling,
      revision: window.revision, collection: window.collection, columns: window.columns, rows,
      ...(window.column_totals ? { column_totals: window.column_totals } : {}),
    };
  }

  /** Work's window totals are whole-table, so every window at one revision carries the same ones (Work #591). */
  function sameTotals(a: TableWindowProjection["column_totals"], b: TableWindowProjection["column_totals"]): boolean {
    if (!a || !b) return a === b;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key]);
  }

  async function loadCoherentView(
    kit: CoreKit,
    client: PublicClient,
    expected: number,
    collection: string | null,
    opened?: OpenedWindowProjection,
    presentOpeningWindow?: PresentOpeningWindow,
  ): Promise<CoherentRead> {
    for (let attempt = 1; ; attempt += 1) {
      const occurrence = await afterUsable(expected, dispatch(kit, () => client.observeOccurrence()));
      // Working-size Open already projects the first display window and
      // bootstrap at one revision. Large tables would request those rows again.
      const opening = attempt === 1 && opened?.bootstrap.revision === occurrence.revision &&
        opened.window.revision === occurrence.revision && opened.window.total_rows > WHOLE_TABLE_QUERY_ROWS &&
        opened.window.collection.key === (collection ?? opened.bootstrap.default_collection) ? opened : undefined;
      const bootstrap = opening?.bootstrap ?? await afterUsable(expected, dispatch(kit, () => client.bootstrap()));
      if (bootstrap.revision !== occurrence.revision) {
        if (attempt >= COHERENT_READ_ATTEMPTS) {
          throw new SheetSessionError("incoherent-reply", "Core did not return one coherent revision.");
        }
        continue;
      }
      const key = collection ?? bootstrap.default_collection;
      const inspect = client.inspectCurrentProject;
      const inspectProject = async () => {
        if (!inspect) return;
        const inspection = await afterUsable(expected, dispatch(kit, () => inspect.call(client)));
        requireCurrentProjectionRevision(occurrence.revision, inspection.revision, "current project inspection");
        importedMapping = inspection.import_metadata ?? importedMapping;
      };
      const projectView = (table: TableProjection): WorkbookView => ({
        title: bootstrap.title,
        ...(importedMapping ? { importMetadata: importedMapping } : {}),
        ...(openedFromWorkFile ? { openedFromWorkFile: true } : {}),
        ...(requiresPortableSave ? { requiresPortableSave: true } : {}),
        occurrence: occurrence.scope,
        revision: occurrence.revision,
        collections: bootstrap.collections,
        table,
      });
      const openingWindow = opening?.window;
      const inspectBeforeWindow = presentOpeningWindow && openingWindow?.native_table_profile &&
        !bootstrap.keyed_grouped_sum_definition_ids?.length &&
        openingWindow.start === 0 && openingWindow.total_rows === openingWindow.unfiltered_rows;
      if (inspectBeforeWindow) await inspectProject();
      if (inspectBeforeWindow && !importedMapping) {
        // The Work reply already contains the first rows. Leave the rest to
        // the existing coherent read after the host can paint this window.
        const view = projectView(tableFromWindow(openingWindow, openingWindow.rows.slice(0, 32)));
        await afterUsable(expected, presentOpeningWindow(view, openingWindow.total_rows));
      }
      const loaded = await queryWholeTable(kit, client, expected, occurrence.revision, key, opening?.window);
      const table = loaded.table;
      if (table.revision !== occurrence.revision) {
        if (attempt >= COHERENT_READ_ATTEMPTS) {
          throw new SheetSessionError("incoherent-reply", "Core did not return one coherent revision.");
        }
        continue;
      }
      if (!inspectBeforeWindow) await inspectProject();
      columnsRevision = loaded.columnsRevision;
      readDisplay = loaded.display;
      liveRead = {
        collection: key,
        ...(opening ? { summaryDefinitionIds: bootstrap.keyed_grouped_sum_definition_ids ?? [] } : {}),
        view: projectView(table),
      };
      return liveRead;
    }
  }

  function dispatchScalarEdit(
    client: PublicClient,
    expectedRevision: string,
    target: FieldTarget,
    edit: ScalarEdit,
  ): Promise<PublicationProjection> {
    switch (edit.kind) {
      case "auto":
        return capability(client.editAuto, "Auto cell editing").call(client, expectedRevision, target, edit.input);
      case "number":
        return client.editNumber(expectedRevision, target, edit.input);
      case "text":
        return client.editText(expectedRevision, target, edit.value);
      case "boolean":
        return client.editBoolean(expectedRevision, target, edit.value);
      case "date":
        return client.editDate(expectedRevision, target, edit.value);
      case "formula": {
        const updateFormula = client.updateFormula;
        if (updateFormula === undefined) {
          throw new SheetSessionError("capability-missing", "The installed public core kit does not provide updateFormula.");
        }
        return updateFormula.call(client, expectedRevision, target, edit.source);
      }
    }
  }

  function capability<T>(value: T | undefined, name: string): T {
    if (value === undefined) throw new Error(`The installed public core kit does not provide ${name}.`);
    return value;
  }

  function asKeyedGroupedSumResult(result: KeyedGroupedSumProjection): KeyedGroupedSumResult {
    return {
      definitionId: result.definition_id,
      revision: result.revision,
      groups: result.groups,
      diagnostics: result.diagnostics,
    };
  }

  function requireCurrentProjectionRevision(revision: string, actual: string, label: string): void {
    if (actual !== revision) {
      throw new SheetSessionError("incoherent-reply", `The ${label} does not match the live revision.`);
    }
  }

  async function bindingCatalog(
    kit: CoreKit,
    client: PublicClient,
    expected: number,
    revision: string,
  ): Promise<{ catalog: KeyedGroupedSumBindingCatalog; tables: Map<string, TableWindowProjection> }> {
    const bootstrap = await afterUsable(expected, dispatch(kit, () => client.bootstrap()));
    requireCurrentProjectionRevision(revision, bootstrap.revision, "binding catalog");
    const tables = new Map<string, TableWindowProjection>();
    for (const collection of bootstrap.collections) {
      // The catalog needs each table's identity and columns, never its rows, and a window of 0 rows carries just those.
      const table = await afterUsable(expected, dispatch(kit, () => client.queryTableWindow(revision, collection.key, {}, 0, 0)));
      requireCurrentProjectionRevision(revision, table.revision, `table ${collection.key}`);
      if (table.collection.key !== collection.key) {
        throw new SheetSessionError("incoherent-reply", "A core collection was not returned.");
      }
      tables.set(collection.key, table);
    }
    return {
      catalog: {
        collections: bootstrap.collections.map((collection) => {
          const table = tables.get(collection.key);
          if (!table) throw new SheetSessionError("incoherent-reply", "A core collection was not returned.");
          return {
            id: table.collection.id,
            key: collection.key,
            displayName: collection.display_name,
            fields: table.columns.map((column) => ({
              id: column.id,
              key: column.key,
              displayName: column.display_name,
              displayNameExplicit: column.display_name_explicit === true,
              fieldType: column.field_type,
            })),
          };
        }),
      },
      tables,
    };
  }

  function selectedTable(tables: Map<string, TableWindowProjection>, key: string): TableWindowProjection {
    const table = tables.get(key);
    if (!table) throw new SheetSessionError("incoherent-reply", `The selected table “${key}” is no longer available.`);
    return table;
  }

  function selectedField(table: TableWindowProjection, key: string): string {
    const column = table.columns.find((candidate) => candidate.key === key);
    if (!column) throw new SheetSessionError("incoherent-reply", `The selected field “${key}” is no longer available.`);
    return column.id;
  }

  function newDefinitionId(): string {
    const create = globalThis.crypto?.randomUUID;
    if (typeof create !== "function") throw new Error("This host cannot create a private grouped-summary identifier.");
    return create.call(globalThis.crypto);
  }

  async function openSession(
    kit: CoreKit,
    client: PublicClient,
    expected: number,
    dispatchOpen: () => Promise<OpenedProjection | OpenedWindowProjection>,
    fromWorkFile = false,
    fromNewTable = false,
    importedMetadata?: InteropMetadata,
    presentOpeningWindow?: PresentOpeningWindow,
  ): Promise<WorkbookView> {
    let opened: OpenedProjection | OpenedWindowProjection;
    try {
      opened = await afterNotReplaced(expected, dispatch(kit, dispatchOpen));
      requestByteLimit = "profile" in opened && opened.profile === "working_size"
        ? MAX_PROJECT_TRANSFER_BYTES : MAX_WIRE_REQUEST_BYTES;
    } catch (error) {
      if (error instanceof UnknownOperationOutcomeError) {
        // The open may have replaced the resident core work; the old
        // projection is never safe to retain after an unknown reply.
        openedFromWorkFile = false;
        importedMapping = undefined;
        requiresPortableSave = false;
        active = null;
        residentCollection = null;
        residentAvailable = true;
        closed = false;
        throw new OpenedProjectionRecoveryError(error, "unknown");
      }
      throw error;
    }
    importedMapping = importedMetadata;
    openedFromWorkFile = fromWorkFile;
    requiresPortableSave = fromNewTable;
    // The successful open replaced the resident occurrence even before its
    // projection is coherent; invalidate every old witness immediately.
    active = null;
    residentCollection = null;
    residentAvailable = true;
    closed = false;
    let read: CoherentRead;
    try {
      read = await loadCoherentView(kit, client, expected, null, "window" in opened ? opened : undefined, presentOpeningWindow);
    } catch (error) {
      throw new OpenedProjectionRecoveryError(error);
    }
    assertNotReplaced(expected);
    active = {
      scope: read.view.occurrence,
      revision: read.view.revision,
      collection: read.collection,
    };
    residentCollection = read.collection;
    return read.view;
  }

  function newBlankWorkbook(): Promise<WorkbookView> {
    return createWorkbook();
  }

  function newTable(name: string, columns: NewTableColumn[]): Promise<WorkbookView> {
    return createWorkbook(name, columns);
  }

  function createWorkbook(name?: string, columns: NewTableColumn[] = []): Promise<WorkbookView> {
    const requestedAt = epoch;
    const inputs = columns.map((column) => ({ ...column }));
    return enqueue(async () => {
      assertNotReplaced(requestedAt);
      const { kit, client } = await loadKitOnce();
      assertNotReplaced(requestedAt);
      // Home/closed UI state is not proof of absence: a failed Close may
      // leave real work resident. Only a core no-project refusal permits New.
      let noResident = false;
      try {
        await afterNotReplaced(requestedAt, dispatch(kit, () => client.observeOccurrence()));
      } catch (error) {
        if (!isNoProject(kit, error)) throw error;
        assertNotReplaced(requestedAt);
        noResident = true;
      }
      if (!noResident) throw new Error("A table is still open. Reload before creating a new table.");
      const create = name === undefined
        ? capability(client.newBlankWorkbook, "blank workbook").bind(client)
        : capability(client.newTableWorkingSize, "new table").bind(client, name, inputs);
      return openSession(kit, client, requestedAt, create, false, true);
    });
  }

  function openFiles(files: FileList, presentOpeningWindow?: PresentOpeningWindow): Promise<WorkbookView> {
    const requestedAt = epoch;
    return enqueue(async () => {
      assertNotReplaced(requestedAt);
      const { kit, client } = await loadKitOnce();
      assertNotReplaced(requestedAt);
      const transfer = await kit.projectTransferFromFiles(files);
      const open = capability(client.openProjectWorkingSize, "working-size project open");
      return openSession(kit, client, requestedAt, () => open.call(client, transfer), false, false, undefined, presentOpeningWindow);
    });
  }

  function openCanonical(files: readonly CanonicalProjectFile[], importedMetadata?: InteropMetadata, presentOpeningWindow?: PresentOpeningWindow): Promise<WorkbookView> {
    const requestedAt = epoch;
    return enqueue(async () => {
      assertNotReplaced(requestedAt);
      const { kit, client } = await loadKitOnce();
      assertNotReplaced(requestedAt);
      // Canonical saved copies are admitted before dispatch. A known transfer
      // refusal is pre-dispatch and must preserve the resident occurrence.
      kit.preflightCanonicalProjectEntries(files);
      const transfer = kit.projectTransferFromEntries(files);
      if (importedMetadata) {
        const inspect = capability(client.inspectImportedProjectWorkingSize, "working-size imported-project inspection");
        await dispatch(kit, () => inspect.call(client, transfer.slice(0), importedMetadata));
        assertNotReplaced(requestedAt);
        const open = capability(client.openImportedProjectWorkingSize, "working-size imported-project open");
        return openSession(kit, client, requestedAt, () => open.call(client, transfer, importedMetadata), false, false, importedMetadata);
      }
      const open = capability(client.openProjectWorkingSize, "working-size project open");
      return openSession(kit, client, requestedAt, () => open.call(client, transfer), false, false, undefined, presentOpeningWindow);
    });
  }

  async function openWorkFile(bytes: ArrayBuffer, importedMetadata?: InteropMetadata, presentOpeningWindow?: PresentOpeningWindow): Promise<WorkbookView> {
    requireWorkFileSize(bytes.byteLength);
    const requestedAt = epoch;
    const transfer = bytes.slice(0);
    return enqueue(async () => {
      assertNotReplaced(requestedAt);
      const { kit, client } = await loadKitOnce();
      assertNotReplaced(requestedAt);
      // Verify is read-only. Refused packages cannot replace the current work.
      await afterNotReplaced(requestedAt, dispatch(kit, () => client.verifyPortableRo(transfer.slice(0))));
      if (importedMetadata) {
        const inspect = capability(client.inspectImportedProjectWorkingSize, "working-size imported-project inspection");
        let accepted = true;
        try {
          await afterNotReplaced(requestedAt, dispatch(kit, () => inspect.call(client, transfer.slice(0), importedMetadata)));
        } catch (error) {
          if (!(typeof kit.DesignerRuntimeError === "function" && error instanceof kit.DesignerRuntimeError)) throw error;
          accepted = false;
        }
        if (accepted) {
          const open = capability(client.openImportedProjectWorkingSize, "working-size imported-project open");
          return openSession(kit, client, requestedAt, () => open.call(client, transfer, importedMetadata), true, false, importedMetadata);
        }
      }
      const open = capability(client.openPortableRoWorkingSize, "working-size work-file open");
      return openSession(kit, client, requestedAt, () => open.call(client, transfer), true, false, undefined, presentOpeningWindow);
    });
  }

  function openOpaque(bytes: ArrayBuffer, importedMetadata?: InteropMetadata, presentOpeningWindow?: PresentOpeningWindow): Promise<WorkbookView> {
    const requestedAt = epoch;
    return enqueue(async () => {
      assertNotReplaced(requestedAt);
      const { kit, client } = await loadKitOnce();
      assertNotReplaced(requestedAt);
      if (importedMetadata) {
        const inspect = capability(client.inspectImportedProjectWorkingSize, "working-size imported-project inspection");
        // The retained J3 metadata is producer-issued and is validated by the
        // public kit against a cloned opaque transfer before this replacement
        // boundary. Sheet neither decodes nor rewrites the transfer.
        await dispatch(kit, () => inspect.call(client, bytes.slice(0), importedMetadata));
        assertNotReplaced(requestedAt);
        const open = capability(client.openImportedProjectWorkingSize, "working-size imported-project open");
        return openSession(kit, client, requestedAt, () => open.call(client, bytes.slice(0), importedMetadata), false, false, importedMetadata);
      }
      // The host record is a core-produced opaque transfer. It is cloned for
      // dispatch only; Sheet never parses, relabels, or rebuilds its bytes.
      const open = capability(client.openProjectWorkingSize, "working-size project open");
      return openSession(kit, client, requestedAt, () => open.call(client, bytes.slice(0)), false, false, undefined, presentOpeningWindow);
    });
  }

  function read(): Promise<WorkbookView> {
    return enqueue(async () => {
      const collection = resident();
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      let result: CoherentRead;
      try {
        try {
          result = await loadCoherentView(kit, client, expected, collection);
        } catch (error) {
          // The resident table no longer exists (e.g. an acknowledged copy
          // that Undo removed): Work's bootstrap default is authoritative.
          if (collection === null || !isMissingCollection(kit, error)) throw error;
          residentCollection = null;
          result = await loadCoherentView(kit, client, expected, null);
        }
      } catch (error) {
        active = null;
        if (isNoProject(kit, error)) {
          residentAvailable = false;
          residentCollection = null;
          closed = true;
          throw new NoResidentWorkError(error);
        }
        throw error;
      }
      assertUsable(expected);
      active = {
        scope: result.view.occurrence,
        revision: result.view.revision,
        collection: result.collection,
      };
      residentCollection = result.collection;
      return result.view;
    });
  }

  function selectCollection(witness: ViewWitness, collection: string): Promise<WorkbookView> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const read = await loadCoherentView(kit, client, expected, collection);
      requireCurrentProjectionRevision(live.revision, read.view.revision, "selected table");
      active = { scope: read.view.occurrence, revision: read.view.revision, collection: read.collection };
      residentCollection = read.collection;
      return read.view;
    });
  }

  function readFields(witness: ViewWitness, targets: FieldTarget[]) {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      return afterUsable(expected, dispatch(kit, () => client.queryFields(live.revision, targets)));
    });
  }

  function explainField(witness: ViewWitness, target: FieldTarget) {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      return afterUsable(expected, dispatch(kit, () => client.explainField(live.revision, target)));
    });
  }

  function querySelectionStatistics(witness: ViewWitness, selection: FieldTarget[] | SelectionStatisticsRange): Promise<SelectionStatisticsProjection | "too-large" | null> {
    return enqueue(async () => {
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const query = Array.isArray(selection)
        ? client.querySelectionStatistics?.bind(client, witness.revision, selection)
        : client.querySelectionRangeStatistics?.bind(client, witness.revision, selection);
      if (!query) return null;
      const live = session();
      if (witness.occurrence !== live.scope || witness.revision !== live.revision) return null;
      const request = { type: "query_selection_statistics", expected_revision: witness.revision,
        ...(Array.isArray(selection) ? { targets: selection } : { range: selection }) };
      if (new TextEncoder().encode(JSON.stringify(request)).byteLength > requestByteLimit) return "too-large";
      let result;
      try {
        result = await afterUsable(expected, dispatch(kit, query));
      } catch (error) {
        if (hasFailureCode(kit, error, "request_too_large")) return "too-large";
        throw error;
      }
      if (result.revision !== witness.revision) throw new SheetSessionError("incoherent-reply", "The selection statistics do not match the requested revision.");
      return result;
    });
  }

  function queryColumnTotals(witness: ViewWitness, collection: string, entities: string[]): Promise<ColumnTotalsProjection | null> {
    return enqueue(async () => {
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const query = client.queryColumnTotals;
      if (typeof query !== "function") return null;
      // An advisory read queued behind a change that moved the revision is obsolete; skip it.
      const live = session();
      if (witness.occurrence !== live.scope || witness.revision !== live.revision) return null;
      // Both bridges refuse a request over 64 KiB; when a filter shows that
      // many rows, the footer keeps the whole-table totals instead.
      if (new TextEncoder().encode(JSON.stringify(entities)).length > COLUMN_TOTALS_ENTITY_BYTES) return null;
      const totals = await afterUsable(expected, dispatch(kit, () => query.call(client, witness.revision, collection, entities)));
      if (totals.revision !== witness.revision) throw new SheetSessionError("incoherent-reply", "The totals query does not match the requested revision.");
      return totals;
    });
  }

  function queryDistinctValues(witness: ViewWitness, collection: string, field: string): Promise<DistinctValuesProjection | null> {
    return enqueue(async () => {
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const query = client.queryDistinctValues;
      if (typeof query !== "function") return null;
      const live = session();
      if (witness.occurrence !== live.scope || witness.revision !== live.revision) return null;
      const result = await afterUsable(expected, dispatch(kit, () => query.call(client, live.revision, collection, {}, field, 1000)));
      return result.revision === live.revision ? result : null;
    });
  }

  /** Work's grouped totals over one scope; a named refusal comes back as data, not a throw. */
  function queryGroupTotals(
    witness: ViewWitness,
    collection: string,
    dimensions: GroupDimension[],
    measures: string[],
    scope: GroupScope,
  ): Promise<GroupTotalsOutcome | null> {
    return enqueue(async () => {
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const query = client.queryGroupTotals;
      if (typeof query !== "function") return null;
      // An advisory read queued behind a change that moved the revision is obsolete; skip it.
      const live = session();
      if (witness.occurrence !== live.scope || witness.revision !== live.revision) return null;
      let projection: GroupTotalsProjection;
      try {
        projection = await afterUsable(
          expected,
          dispatch(kit, () => query.call(client, witness.revision, collection, dimensions, measures, scope)),
        );
      } catch (error) {
        const refusal = groupRefusal(kit, error);
        if (refusal) return refusal;
        throw error;
      }
      if (projection.revision !== witness.revision) {
        throw new SheetSessionError("incoherent-reply", "The grouped totals query does not match the requested revision.");
      }
      return { kind: "result", projection };
    });
  }

  function groupRefusal(kit: CoreKit, error: unknown): GroupTotalsOutcome | null {
    if (typeof kit.DesignerRuntimeError !== "function" || !(error instanceof kit.DesignerRuntimeError)) return null;
    const failure = (error as { failure?: { code?: string; message?: string } }).failure;
    const code = failure?.code;
    if (!GROUP_REFUSAL_CODES.includes(code as GroupTotalsRefusalCode)) return null;
    return {
      kind: "refused",
      code: code as GroupTotalsRefusalCode,
      message: failure?.message ?? (error instanceof Error ? error.message : String(code)),
    };
  }

  /** Work's read-only A1 translation or rendering at the displayed grid geometry. */
  function readA1Formula(
    witness: ViewWitness,
    input: A1RenderRequest | A1TranslationRequest,
  ): Promise<A1TranslationOutcome | null> {
    return enqueue(async () => {
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const request = "text" in input
        ? client.translateA1Formula?.bind(client, { ...input, expectedRevision: witness.revision })
        : client.renderA1Formula?.bind(client, { ...input, expectedRevision: witness.revision });
      if (!request) return null;
      // An advisory read queued behind a change that moved the revision is obsolete; skip it.
      const live = session();
      if (witness.occurrence !== live.scope || witness.revision !== live.revision) return null;
      let translation: A1Translation;
      try {
        translation = await afterUsable(
          expected,
          dispatch(kit, request),
        );
      } catch (error) {
        const refusal = a1Refusal(kit, error);
        if (refusal) return refusal;
        throw error;
      }
      if (translation.revision !== witness.revision) {
        throw new SheetSessionError("incoherent-reply", "The formula translation does not match the requested revision.");
      }
      return { kind: "translated", revision: translation.revision, source: translation.source, notes: translation.notes };
    });
  }

  /** Work's located A1 refusal as data; any other error is not a refusal. */
  function a1Refusal(kit: CoreKit, error: unknown): A1TranslationOutcome | null {
    if (typeof kit.DesignerRuntimeError !== "function" || !(error instanceof kit.DesignerRuntimeError)) return null;
    const failure = (error as { failure?: { code?: string; message?: string; span?: { start?: number; end?: number } } }).failure;
    const code = failure?.code;
    if (typeof code !== "string" || code.length === 0) return null;
    const span = failure?.span;
    const located = typeof span?.start === "number" && typeof span.end === "number" &&
      Number.isFinite(span.start) && Number.isFinite(span.end);
    return {
      kind: "refused",
      code,
      message: failure?.message ?? (error instanceof Error ? error.message : code),
      span: located ? { start: span.start as number, end: span.end as number } : { start: 0, end: 0 },
    };
  }

  function queryCapacity(expectedRevision?: string): Promise<CapacityProjection | null> {
    return enqueue(async () => {
      const live = session();
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const query = client.queryCapacity;
      if (typeof query !== "function") return null;
      // An advisory read queued behind a change that moved the revision is obsolete; skip it.
      if (expectedRevision !== undefined && expectedRevision !== live.revision) return null;
      const revision = expectedRevision ?? live.revision;
      const capacity = await afterUsable(expected, dispatch(kit, () => query.call(client, revision)));
      if (capacity.revision !== revision) throw new SheetSessionError("incoherent-reply", "The capacity query does not match the requested revision.");
      return capacity;
    });
  }

  function confirmedMutation(
    witness: ViewWitness,
    command: (client: PublicClient, revision: string) => Promise<PublicationProjection>,
    { authoredSchema = false, refreshRows = false, deletedCollection, preserveSummaryDefinitions = false }:
      { authoredSchema?: boolean; refreshRows?: boolean; deletedCollection?: string; preserveSummaryDefinitions?: boolean } = {},
  ) {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      let publication: PublicationProjection;
      try {
        publication = await afterUsable(
          expected,
          dispatch(kit, () => command(client, live.revision)),
        );
      } catch (error) {
        if (error instanceof UnknownOperationOutcomeError) {
          // A lost schema acknowledgement may already have introduced display
          // names. The existing v3 writer preserves either possible outcome.
          if (authoredSchema) requiresPortableSave = true;
          active = null;
          residentCollection = live.collection;
        }
        throw error;
      }
      // Schema authoring can introduce display names that v1/v2 cannot encode.
      // Reuse New table's portable-save route, including after Undo or recovery.
      if (authoredSchema) requiresPortableSave = true;
      if (publication.base_revision !== live.revision) {
        active = null;
        residentCollection = live.collection;
        throw new UnknownOperationOutcomeError(
          "The change returned a publication receipt for a different base revision; Refresh is required to confirm the resident work.",
          { cause: new SheetSessionError("incoherent-reply", "The publication base revision does not match the expected revision.") },
        );
      }
      let result: CoherentRead;
      try {
        let patchedRead: CoherentRead | null = null;
        if (!authoredSchema && !refreshRows && deletedCollection === undefined && Array.isArray(publication.changed) && !publication.many &&
          columnsRevision !== null && liveRead?.view.revision === live.revision &&
          liveRead.view.occurrence === live.scope && liveRead.collection === live.collection) {
          const patched = patchTable(liveRead.view.table, publication.changed, readDisplay);
          if (patched !== null) {
            const window = await afterUsable(expected, dispatch(kit, () =>
              client.queryTableWindow(publication.resulting_revision, live.collection, {}, 0, 0)));
            if (window.revision === publication.resulting_revision &&
              window.collection.id === liveRead.view.table.collection.id &&
              window.columns_revision === columnsRevision &&
              window.total_rows === window.unfiltered_rows && window.total_rows === patched.rows.length) {
              const { column_totals: _oldTotals, ...table } = patched;
              patchedRead = {
                collection: live.collection,
                ...(preserveSummaryDefinitions && liveRead.summaryDefinitionIds
                  ? { summaryDefinitionIds: liveRead.summaryDefinitionIds } : {}),
                view: { ...liveRead.view, revision: publication.resulting_revision, table: {
                  ...table, revision: publication.resulting_revision,
                  ...(window.column_totals ? { column_totals: window.column_totals } : {}),
                } },
              };
            }
          }
        }
        result = patchedRead ?? await loadCoherentView(kit, client, expected, deletedCollection === live.collection ? null : live.collection);
      } catch (error) {
        active = null;
        residentCollection = live.collection;
        throw new PublishedProjectionRecoveryError(publication, error);
      }
      assertUsable(expected);
      if (publication.resulting_revision !== result.view.revision ||
        result.view.occurrence !== live.scope) {
        active = null;
        residentCollection = live.collection;
        throw new PublishedProjectionRecoveryError(
          publication,
          new SheetSessionError("incoherent-reply", "The publication and replacement view do not share one coherent occurrence/revision."),
        );
      }
      active = {
        scope: result.view.occurrence,
        revision: result.view.revision,
        collection: result.collection,
      };
      residentCollection = result.collection;
      liveRead = result;
      return { view: result.view, publication };
    });
  }

  function editConfirmed(witness: ViewWitness, target: FieldTarget, change: ScalarEdit) {
    // Scalar edits can change result values while preserving the definition inventory.
    return confirmedMutation(witness, (client, revision) => dispatchScalarEdit(client, revision, target, change),
      { preserveSummaryDefinitions: true });
  }

  function insertRow(witness: ViewWitness, collection: string, initializers: RowInitializer[], before?: string, count?: number) {
    const inputs = initializers.map(({ field, input }) => ({ field, input: { ...input } }));
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "row insertion");
      return command.call(client, {
        type: "insert_row", expected_revision: revision, collection, initializers: inputs,
        ...(before !== undefined ? { position: { before } } : {}),
        ...(count !== undefined ? { count } : {}),
      });
    }, { refreshRows: before !== undefined });
  }

  function editCells(witness: ViewWitness, edits: CellEdit[]) {
    const inputs = edits.map(({ target, input }) => ({ target: { ...target }, input: { ...input } }));
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "cell edits");
      return command.call(client, { type: "edit_cells", expected_revision: revision, edits: inputs });
    });
  }

  function moveCells(witness: ViewWitness, moves: CellMove[]) {
    const inputs = moves.map(({ from, to }) => ({ from: { ...from }, to: { ...to } }));
    // Refresh the rows because a move also changes stored styles and formula references.
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "cell move");
      return command.call(client, { type: "move_cells", expected_revision: revision, moves: inputs });
    }, { refreshRows: true });
  }

  function moveCellsAt(witness: ViewWitness, collection: string, moves: PositionalCellMove[]) {
    const inputs = moves.map(({ from, row, column }) => ({ from: { ...from }, row: row + 1, column: column + 1 }));
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "worksheet cell move");
      return command.call(client, { type: "move_cells_at", expected_revision: revision, collection, moves: inputs });
    }, { refreshRows: true });
  }

  function writeCellAt(witness: ViewWitness, collection: string, row: number, column: number, input: string | ScalarValueEdit) {
    return confirmedMutation(witness, (client, revision) =>
      capability(client.writeCellAt, "worksheet cell entry").call(client, revision, collection, row + 1, column + 1, typeof input === "string" ? { kind: "auto", input } : input));
  }

  function pasteCells(witness: ViewWitness, collection: string, startEntity: string | null, startField: string, rows: PasteCellInput[][]) {
    const inputs = rows.map(row => row.map(input => typeof input === "string" ? input : { ...input }));
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "cell paste");
      return command.call(client, { type: "paste_cells", expected_revision: revision, collection, start_entity: startEntity, start_field: startField, rows: inputs });
    });
  }

  function pasteCellsAt(witness: ViewWitness, collection: string, row: number, column: number, rows: PasteCellInput[][]) {
    const inputs = rows.map(values => values.map(input => typeof input === "string" ? input : { ...input }));
    return confirmedMutation(witness, (client, revision) =>
      capability(client.pasteCellsAt, "worksheet paste").call(client, revision, collection, row + 1, column + 1, inputs));
  }

  function addColumn(witness: ViewWitness, collection: string, name: string, fieldType: NewTableColumn["field_type"], initializers: ColumnInitializer[] | undefined, required = true) {
    const inputs = initializers?.map(({ entity, input }) => ({ entity, input: { ...input } }));
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "column addition");
      return command.call(client, { type: "add_column", expected_revision: revision, collection, name, field_type: fieldType, required, ...(inputs ? { initializers: inputs } : {}) });
    }, { authoredSchema: true });
  }

  function setColumnRequiredness(witness: ViewWitness, collection: string, field: string, required: boolean) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "column requiredness");
      return command.call(client, { type: "set_column_requiredness", expected_revision: revision, collection, field, required });
    }, { authoredSchema: true });
  }

  function setColumnConstraint(witness: ViewWitness, collection: string, field: string, constraint: FieldConstraintInput) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.setColumnConstraint, "column constraint");
      return command.call(client, revision, collection, field, constraint);
    }, { authoredSchema: true });
  }

  function setColumnWidth(witness: ViewWitness, collection: string, field: string, width: number | null) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.setColumnWidth, "column width");
      return command.call(client, revision, collection, field, width);
    }, { authoredSchema: true });
  }

  function setTableVisibility(witness: ViewWitness, collection: string, entities: string[], fields: string[], hidden: boolean) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.setTableVisibility, "row and column visibility");
      return command.call(client, revision, collection, entities, fields, hidden);
    }, { authoredSchema: true });
  }

  function setCellStyle(witness: ViewWitness, collection: string, rows: CellStyleRows, fields: string[], changes: CellStyleChange[]) {
    return confirmedMutation(witness, (client, revision) => {
      if ("entities" in rows) {
        const command = capability(client.setCellStyle, "cell style");
        return command.call(client, revision, collection, rows.entities, fields, changes);
      }
      const command = capability(client.setCellStyleRange, "cell style range");
      return command.call(client, revision, collection, rows.row, rows.rowCount, fields, changes);
    });
  }

  function setColumnAlignment(witness: ViewWitness, collection: string, field: string, alignment: CellAlignment | null) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.setColumnAlignment, "column alignment");
      return command.call(client, revision, collection, field, alignment);
    }, { authoredSchema: true });
  }

  function setColumnDateFormat(witness: ViewWitness, collection: string, field: string, format: DateFormat | null) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.setColumnDateFormat, "column date format");
      return command.call(client, revision, collection, field, format);
    }, { refreshRows: true });
  }

  function setColumnNumberFormat(witness: ViewWitness, collection: string, field: string, format: NumberFormat | null) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.setColumnNumberFormat, "column number format");
      return command.call(client, revision, collection, field, format);
    }, { authoredSchema: true });
  }

  function copyFormula(witness: ViewWitness, request: FormulaCopy) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.copyFormula, "formula copy");
      return command.call(client, revision, request);
    });
  }

  function autoSum(witness: ViewWitness, selection: AutoSumSelection) {
    return confirmedMutation(witness, async (client, revision) =>
      (await client.autoSum(revision, selection)).publication);
  }

  function renameTable(witness: ViewWitness, collection: string, name: string) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.renameTable, "table rename");
      return command.call(client, revision, collection, name);
    }, { authoredSchema: true });
  }

  function deleteTable(witness: ViewWitness, collection: string) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.deleteTable, "table delete");
      return command.call(client, revision, collection);
    }, { deletedCollection: collection });
  }

  function moveCollection(witness: ViewWitness, collection: string, toIndex: number) {
    return confirmedMutation(witness, (client, revision) => {
      const move = capability(client.moveCollection, "sheet move");
      return move.call(client, revision, collection, toIndex);
    }, { refreshRows: true }); // Reload Work's collection order after publication.
  }

  function renameColumn(witness: ViewWitness, collection: string, field: string, name: string) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "column rename");
      return command.call(client, { type: "rename_column", expected_revision: revision, collection, field, name });
    }, { authoredSchema: true });
  }

  function removeColumn(witness: ViewWitness, collection: string, field: string) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "column removal");
      return command.call(client, { type: "remove_column", expected_revision: revision, collection, field });
    }, { authoredSchema: true });
  }

  function moveColumn(witness: ViewWitness, collection: string, field: string, toIndex: number) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "column move");
      return command.call(client, { type: "move_column", expected_revision: revision, collection, field, to_index: toIndex });
    }, { authoredSchema: true });
  }

  function removeRows(witness: ViewWitness, collection: string, entities: string[]) {
    const targets = [...entities];
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "row deletion");
      return command.call(client, { type: "remove_table_rows", expected_revision: revision, collection, entities: targets });
    });
  }

  function sortTable(witness: ViewWitness, request: StoredSortRequest) {
    return confirmedMutation(witness, (client, revision) => {
      const command = capability(client.trackerCommand, "table sort");
      return command.call(client, { ...request, expected_revision: revision });
    }, { refreshRows: true });
  }

  /**
   * Duplicates one table and makes the copy the active table. The reply names
   * the new collection, so this cannot reuse `confirmedMutation`: the coherent
   * read must follow the copy rather than the live collection.
   */
  function duplicateCollection(witness: ViewWitness, collection: string, name: string, columnNames?: Record<string, string>, toIndex?: number): Promise<ConfirmedPublication> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const duplicate = capability(client.duplicateCollection, "table duplication");
      let duplicated: DuplicateCollectionProjection;
      try {
        duplicated = await afterUsable(
          expected,
          dispatch(kit, () => {
            if (toIndex !== undefined) return duplicate.call(client, live.revision, collection, name, columnNames, toIndex);
            if (columnNames && Object.keys(columnNames).length > 0) return duplicate.call(client, live.revision, collection, name, columnNames);
            return duplicate.call(client, live.revision, collection, name);
          }),
        );
      } catch (error) {
        if (error instanceof UnknownOperationOutcomeError) {
          // A lost duplicate acknowledgement may already have introduced a
          // table with an authored display name.
          requiresPortableSave = true;
          active = null;
          residentCollection = live.collection;
        }
        throw error;
      }
      // The copy carries an authored display name, like New table and columns.
      requiresPortableSave = true;
      const publication = duplicated.publication;
      if (publication.base_revision !== live.revision) {
        active = null;
        residentCollection = live.collection;
        throw new UnknownOperationOutcomeError(
          "The duplicate returned a publication receipt for a different base revision; Refresh is required to confirm the resident work.",
          { cause: new SheetSessionError("incoherent-reply", "The publication base revision does not match the expected revision.") },
        );
      }
      let result: CoherentRead;
      try {
        result = await loadCoherentView(kit, client, expected, duplicated.collection.key);
      } catch (error) {
        active = null;
        // Work acknowledged the copy, so Refresh must land on it, not the source.
        residentCollection = duplicated.collection.key;
        throw new PublishedProjectionRecoveryError(publication, error);
      }
      assertUsable(expected);
      if (publication.resulting_revision !== result.view.revision ||
        result.view.occurrence !== live.scope) {
        active = null;
        residentCollection = duplicated.collection.key;
        throw new PublishedProjectionRecoveryError(
          publication,
          new SheetSessionError("incoherent-reply", "The duplicate publication and replacement view do not share one coherent occurrence/revision."),
        );
      }
      active = {
        scope: result.view.occurrence,
        revision: result.view.revision,
        collection: result.collection,
      };
      residentCollection = result.collection;
      return { view: result.view, publication };
    });
  }

  function addTable(witness: ViewWitness, name: string, columns: NewTableColumn[]): Promise<ConfirmedPublication> {
    return publishNewTable(witness, (client, revision) =>
      capability(client.addTable, "table addition").call(client, revision, name, columns));
  }

  function rangeToTable(witness: ViewWitness, range: SelectionStatisticsRange, name: string, hasHeader: boolean): Promise<ConfirmedPublication> {
    return publishNewTable(witness, (client, revision) =>
      capability(client.rangeToTable, "table creation from a range").call(client, revision, range, name, hasHeader));
  }

  function publishNewTable(witness: ViewWitness, create: (client: PublicClient, revision: string) => Promise<DuplicateCollectionProjection>): Promise<ConfirmedPublication> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      let added: DuplicateCollectionProjection;
      try {
        added = await afterUsable(
          expected,
          dispatch(kit, () => create(client, live.revision)),
        );
      } catch (error) {
        if (error instanceof UnknownOperationOutcomeError) {
          // A lost addition acknowledgement may already have introduced a
          // table with an authored display name.
          requiresPortableSave = true;
          active = null;
          residentCollection = live.collection;
        }
        throw error;
      }
      // The new table carries an authored display name, like New table and columns.
      requiresPortableSave = true;
      const publication = added.publication;
      if (publication.base_revision !== live.revision) {
        active = null;
        residentCollection = live.collection;
        throw new UnknownOperationOutcomeError(
          "The addition returned a publication receipt for a different base revision; Refresh is required to confirm the resident work.",
          { cause: new SheetSessionError("incoherent-reply", "The publication base revision does not match the expected revision.") },
        );
      }
      let result: CoherentRead;
      try {
        result = await loadCoherentView(kit, client, expected, added.collection.key);
      } catch (error) {
        active = null;
        // Work acknowledged the new table, so Refresh must land on it, not the source.
        residentCollection = added.collection.key;
        throw new PublishedProjectionRecoveryError(publication, error);
      }
      assertUsable(expected);
      if (publication.resulting_revision !== result.view.revision ||
        result.view.occurrence !== live.scope) {
        active = null;
        residentCollection = added.collection.key;
        throw new PublishedProjectionRecoveryError(
          publication,
          new SheetSessionError("incoherent-reply", "The addition publication and replacement view do not share one coherent occurrence/revision."),
        );
      }
      active = {
        scope: result.view.occurrence,
        revision: result.view.revision,
        collection: result.collection,
      };
      residentCollection = result.collection;
      return { view: result.view, publication };
    });
  }

  function edit(witness: ViewWitness, target: FieldTarget, change: ScalarEdit): Promise<WorkbookView> {
    return editConfirmed(witness, target, change).then((confirmed) => confirmed.view);
  }

  function trackerHistory(witness: ViewWitness, direction: "undo" | "redo") {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const trackerCommand = capability(client.trackerCommand, "tracker history");
      let publication: PublicationProjection;
      try {
        publication = await afterUsable(
          expected,
          dispatch(kit, () => trackerCommand.call(client, { type: direction, expected_revision: live.revision })),
        );
      } catch (error) {
        active = null;
        residentCollection = live.collection;
        throw error;
      }
      if (publication.base_revision !== live.revision) {
        active = null;
        residentCollection = live.collection;
        throw new UnknownOperationOutcomeError(
          "The history command returned a publication receipt for a different base revision; Refresh is required to confirm the resident work.",
          { cause: new SheetSessionError("incoherent-reply", "The publication base revision does not match the expected revision.") },
        );
      }
      let result: CoherentRead;
      try {
        result = await loadCoherentView(kit, client, expected, live.collection);
      } catch (error) {
        // Undoing a table's creation/duplication removes the active
        // collection. Work's bootstrap is authoritative, so follow it to the
        // remaining table instead of calling the history reply unconfirmed.
        if (!isMissingCollection(kit, error)) {
          active = null;
          residentCollection = live.collection;
          throw new PublishedProjectionRecoveryError(publication, error);
        }
        try {
          result = await loadCoherentView(kit, client, expected, null);
        } catch (fallback) {
          active = null;
          residentCollection = null;
          throw new PublishedProjectionRecoveryError(publication, fallback);
        }
      }
      assertUsable(expected);
      if (publication.resulting_revision !== result.view.revision ||
        result.view.occurrence !== live.scope) {
        active = null;
        residentCollection = live.collection;
        throw new PublishedProjectionRecoveryError(
          publication,
          new SheetSessionError("incoherent-reply", "The history publication and replacement view do not share one coherent occurrence/revision."),
        );
      }
      active = { scope: result.view.occurrence, revision: result.view.revision, collection: result.collection };
      residentCollection = result.collection;
      return { view: result.view, publication };
    });
  }

  function exportCanonical(witness: ViewWitness) {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const tree = await afterUsable(expected, dispatch(kit, () => client.exportCanonicalTree(live.revision)));
      if (tree.revision !== live.revision) {
        throw new SheetSessionError(
          "incoherent-reply",
          "The canonical export does not match the pinned revision.",
        );
      }
      return tree;
    });
  }

  function exportSnapshot(
    witness: ViewWitness,
    metadata: InteropMetadata | undefined,
    format: "opaque project export" | "work file export",
  ): Promise<OpaqueProjectExport> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      const exportProject = format === "work file export" ? client.exportPortableRo : client.exportProjectV3;
      const request = (hostMetadata?: InteropMetadata) => afterUsable(expected, dispatch(kit, () =>
        hostMetadata === undefined ? exportProject.call(client, live.revision) : exportProject.call(client, live.revision, hostMetadata)));
      const project = await request(metadata).catch((error: unknown) => {
        if (metadata === undefined || !(error instanceof kit.DesignerRuntimeError) ||
          error.failure.code !== "imported_spreadsheet_export_refused" ||
          !error.failure.diagnostics.some(diagnostic => diagnostic.message ===
            "Import metadata is stale; use the mapping published by the current worksheet lifecycle.")) throw error;
        // With no host mapping, Work exports its own current lifecycle mapping.
        assertUsable(expected);
        return request();
      });
      requireCurrentProjectionRevision(live.revision, project.revision, format);
      return {
        revision: project.revision, bytes: project.bytes.slice(0),
        ...(project.import_metadata ? { importMetadata: project.import_metadata } : {}),
      };
    });
  }

  function exportOpaque(witness: ViewWitness, metadata?: InteropMetadata): Promise<OpaqueProjectExport> {
    return exportSnapshot(witness, metadata, "opaque project export");
  }

  function exportWorkFile(witness: ViewWitness, metadata?: InteropMetadata): Promise<OpaqueProjectExport> {
    return exportSnapshot(witness, metadata, "work file export");
  }

  function listKeyedGroupedSumBindings(witness: ViewWitness): Promise<KeyedGroupedSumBindingCatalog> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      assertUsable(expected);
      return (await bindingCatalog(kit, client, expected, live.revision)).catalog;
    });
  }

  function queryKeyedGroupedSum(witness: ViewWitness, definitionId: string): Promise<KeyedGroupedSumResult> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      const query = capability(client.queryKeyedGroupedSum, "keyed grouped-summary query");
      const result = await afterUsable(expected, dispatch(kit, () => query.call(client, definitionId)));
      requireCurrentProjectionRevision(live.revision, result.revision, "grouped summary");
      return asKeyedGroupedSumResult(result);
    });
  }

  function discoverKeyedGroupedSums(witness: ViewWitness): Promise<KeyedGroupedSumResult[]> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      const query = capability(client.queryKeyedGroupedSum, "keyed grouped-summary query");
      let ids = liveRead?.view.revision === live.revision && liveRead.view.occurrence === live.scope
        ? liveRead.summaryDefinitionIds : undefined;
      if (!ids) {
        const bootstrap = await afterUsable(expected, dispatch(kit, () => client.bootstrap()));
        requireCurrentProjectionRevision(live.revision, bootstrap.revision, "grouped-summary discovery");
        ids = bootstrap.keyed_grouped_sum_definition_ids ?? [];
      }
      const results: KeyedGroupedSumResult[] = [];
      for (const id of ids) {
        const result = await afterUsable(expected, dispatch(kit, () => query.call(client, id)));
        requireCurrentProjectionRevision(live.revision, result.revision, "grouped summary");
        results.push(asKeyedGroupedSumResult(result));
      }
      return results;
    });
  }

  function createKeyedGroupedSum(
    witness: ViewWitness,
    binding: KeyedGroupedSumBindingChoice,
  ): Promise<KeyedGroupedSumResult & { publication: PublicationProjection }> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      const create = capability(client.createKeyedGroupedSum, "keyed grouped-summary creation");
      const { catalog, tables } = await bindingCatalog(kit, client, expected, live.revision);
      if (bindingCatalogContainsDate(catalog)) {
        throw new Error(DATE_SUMMARY_UNSUPPORTED_MESSAGE);
      }
      const orders = selectedTable(tables, binding.ordersCollection);
      const products = selectedTable(tables, binding.productsCollection);
      let published;
      try {
        published = await afterUsable(expected, dispatch(kit, () => create.call(client, live.revision, {
          id: newDefinitionId(),
          orders_schema: orders.collection.id,
          order_lookup_key_field: selectedField(orders, binding.orderLookupKeyField),
          order_quantity_field: selectedField(orders, binding.orderQuantityField),
          products_schema: products.collection.id,
          product_key_field: selectedField(products, binding.productKeyField),
          product_category_field: selectedField(products, binding.productCategoryField),
          product_price_field: selectedField(products, binding.productPriceField),
        })));
      } catch (error) {
        if (error instanceof UnknownOperationOutcomeError) {
          active = null;
          residentCollection = live.collection;
        }
        throw error;
      }
      let read: CoherentRead;
      try {
        read = await loadCoherentView(kit, client, expected, live.collection);
        requireCurrentProjectionRevision(read.view.revision, published.result.revision, "published grouped summary");
      } catch (error) {
        active = null;
        residentCollection = live.collection;
        throw new PublishedProjectionRecoveryError(published.publication, error);
      }
      active = { scope: read.view.occurrence, revision: read.view.revision, collection: read.collection };
      residentCollection = read.collection;
      return { ...asKeyedGroupedSumResult(published.result), publication: published.publication };
    });
  }

  function inspectSpreadsheet(bytes: ArrayBuffer, format: SpreadsheetFormat, options: ImportOptions) {
    return enqueue(async () => {
      const { kit, client } = await loadKitOnce();
      const inspect = capability(client.inspectSpreadsheet, "spreadsheet inspection");
      let source: SourceWorkbook;
      try {
        source = await dispatch(kit, () => inspect.call(client, bytes.slice(0), format, options));
      } catch (error) {
        if (!hasFailureCode(kit, error, "capacity_exceeded")) throw error;
        source = await inspectLosslessWorkingSize(kit, client, bytes, format, options, error);
      }
      return source;
    });
  }

  async function inspectLosslessWorkingSize(
    kit: CoreKit, client: PublicClient, bytes: ArrayBuffer, format: SpreadsheetFormat,
    options: ImportOptions, capacityRefusal: unknown,
  ): Promise<SourceWorkbook> {
    const inspect = capability(client.inspectSpreadsheet, "spreadsheet inspection");
    let source;
    try {
      source = await dispatch(kit, () => inspect.call(client, bytes.slice(0), format, options, "working_size"));
    } catch (error) {
      // Inspection is read-only: a lost reply leaves resident work intact.
      if (error instanceof UnknownOperationOutcomeError) {
        throw new Error("Spreadsheet inspection is unavailable. Please try again.", { cause: error });
      }
      throw error;
    }
    // Working-size metadata carries no presentation. Only use it when there
    // is no source presentation to lose; retain Work's original refusal otherwise.
    // Work excludes header cells from rows and reports their styling in the ledger.
    // style_profile also occurs on full-fidelity import; basic styles are checked below.
    if (source.ledger.some(finding => finding.code === "checkbox_presentation" ||
      finding.code.endsWith("_not_preserved")) ||
      source.sheets.some(sheet => sheet.columns.some(column => column.width !== null) ||
      sheet.rows.some(row => row.some(({ style }) => style.number_format !== null || style.bold ||
        style.fill !== null || style.wrap || style.border || style.alignment !== null)))) {
      throw capacityRefusal;
    }
    return source;
  }

  function importSpreadsheet(
    bytes: ArrayBuffer,
    format: SpreadsheetFormat,
    options: ImportOptions,
    selection: ImportSelection,
    writableXlsx = false,
  ): Promise<ImportedWorkbook> {
    const requestedAt = epoch;
    return enqueue(async () => {
      assertNotReplaced(requestedAt);
      const { kit, client } = await loadKitOnce();
      const importSheet = capability(client.importSpreadsheet, "spreadsheet import");
      let imported;
      try {
        try {
          imported = await afterNotReplaced(
            requestedAt,
            dispatch(kit, () => importSheet.call(client, bytes.slice(0), format, options, selection)),
          );
        } catch (error) {
          if (!hasFailureCode(kit, error, "capacity_exceeded")) throw error;
          await afterNotReplaced(requestedAt, inspectLosslessWorkingSize(kit, client, bytes, format, options, error));
          const workingImport = capability(client.importSpreadsheetWorkingSize, "working-size spreadsheet import");
          imported = await afterNotReplaced(requestedAt,
            dispatch(kit, () => workingImport.call(client, bytes.slice(0), format, options, selection)));
        }
      } catch (error) {
        if (error instanceof UnknownOperationOutcomeError) {
          openedFromWorkFile = false;
          importedMapping = undefined;
          requiresPortableSave = false;
          active = null;
          residentCollection = null;
          residentAvailable = true;
          closed = false;
          throw new OpenedProjectionRecoveryError(error, "unknown");
        }
        throw error;
      }
      openedFromWorkFile = false;
      importedMapping = undefined;
      requiresPortableSave = false;
      active = null;
      residentCollection = null;
      residentAvailable = true;
      closed = false;
      requestByteLimit = "profile" in imported.opened && imported.opened.profile === "working_size"
        ? MAX_PROJECT_TRANSFER_BYTES : MAX_WIRE_REQUEST_BYTES;
      let read: CoherentRead;
      try {
        // Confirm the acknowledged import before exporting or replacing it.
        // A lost query reply does not make that import's outcome unknown.
        read = await loadCoherentView(kit, client, requestedAt, null);
        if (!("profile" in imported.opened && imported.opened.profile === "working_size")) {
          // Reopen the full-fidelity import so edits reach Work's value checks
          // instead of the 64 KiB wire cap.
          const revision = imported.opened.bootstrap.revision;
          const expected = { scope: read.view.occurrence, revision };
          let reopen: () => Promise<OpenedWindowProjection>;
          if (writableXlsx) {
            const open = capability(client.reopenImportedXlsxWorkingSize, "working-size XLSX reopen");
            reopen = () => open.call(client, expected);
          } else {
            const project = await afterNotReplaced(requestedAt, dispatch(kit, () => client.exportProjectV3(revision)));
            requireCurrentProjectionRevision(revision, project.revision, "imported project export");
            const open = capability(client.openImportedProjectWorkingSize, "working-size imported-project open");
            reopen = () => open.call(client, project.bytes.slice(0), imported.metadata);
          }
          try {
            const opened = await afterNotReplaced(requestedAt, dispatch(kit, reopen));
            requestByteLimit = opened.profile === "working_size" ? MAX_PROJECT_TRANSFER_BYTES : MAX_WIRE_REQUEST_BYTES;
          } catch (error) {
            throw new OpenedProjectionRecoveryError(error, error instanceof UnknownOperationOutcomeError ? "unknown" : "opened");
          }
          read = await loadCoherentView(kit, client, requestedAt, null);
        }
      } catch (error) {
        if (error instanceof OpenedProjectionRecoveryError) throw error;
        throw new OpenedProjectionRecoveryError(error);
      }
      active = { scope: read.view.occurrence, revision: read.view.revision, collection: read.collection };
      residentCollection = read.collection;
      return { view: read.view, metadata: imported.metadata, ledger: imported.ledger };
    });
  }

  function previewCleanup(witness: ViewWitness, operation: CleanupOperation) {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      const preview = capability(client.previewCleanup, "cleanup preview");
      return afterUsable(expected, dispatch(kit, () => preview.call(client, live.revision, operation)));
    });
  }

  function commitCleanup(witness: ViewWitness, previewId: string): Promise<ConfirmedPublication> {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      const commit = capability(client.commitCleanup, "cleanup commit");
      let publication: PublicationProjection;
      try {
        publication = await afterUsable(expected, dispatch(kit, () => commit.call(client, live.revision, previewId)));
      } catch (error) {
        if (error instanceof UnknownOperationOutcomeError) {
          // The commit might have published. Retain only the resident handle
          // needed for an explicit re-observe, never the old witness.
          active = null;
          residentCollection = live.collection;
        }
        throw error;
      }
      try {
        const read = await loadCoherentView(kit, client, expected, live.collection);
        active = { scope: read.view.occurrence, revision: read.view.revision, collection: read.collection };
        residentCollection = read.collection;
        if (publication.base_revision !== live.revision || publication.resulting_revision !== read.view.revision || read.view.occurrence !== witness.occurrence) {
          throw new Error("The cleanup publication and replacement view do not share one coherent occurrence/revision.");
        }
        return { view: read.view, publication };
      } catch (error) {
        active = null;
        residentCollection = live.collection;
        throw new PublishedProjectionRecoveryError(publication, error);
      }
    });
  }

  function exportSpreadsheetOverwrite(witness: ViewWitness) {
    return enqueue(async () => {
      const live = requireWitness(witness);
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      const overwrite = capability(client.exportSpreadsheetOverwrite, "XLSX overwrite export");
      const exported = await afterUsable(expected,
        dispatch(kit, () => overwrite.call(client, { scope: live.scope, revision: live.revision })));
      requireCurrentProjectionRevision(live.revision, exported.revision, "XLSX overwrite export");
      return exported;
    });
  }

  function exportSpreadsheet(witness: ViewWitness, metadata: InteropMetadata, format: SpreadsheetFormat) {
    const requestedCollection = active?.collection;
    return enqueue(async () => {
      const live = requireWitness(witness);
      if (format === "csv" && live.collection !== requestedCollection) {
        throw new SheetSessionError("stale-witness", "The selected table changed before CSV export. Prepare it again.");
      }
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      const exportSheet = capability(client.exportSpreadsheet, "spreadsheet export");
      // Interop metadata carries the producer-issued collection/schema
      // identity. The display/query key is not an export substitute.
      // XLSX remains a whole-workbook export. CSV must resolve the selected
      // query key against a current authoritative catalog, never sheet order.
      let collection = metadata.sheets[0]?.schema_id;
      if (format === "csv") {
        const bootstrap = await afterUsable(expected, dispatch(kit, () => client.bootstrap()));
        requireCurrentProjectionRevision(live.revision, bootstrap.revision, "export table catalog");
        const selected = bootstrap.collections.filter((candidate) => candidate.key === live.collection);
        if (selected.length !== 1 || !selected[0].id ||
            metadata.sheets.filter((sheet) => sheet.schema_id === selected[0].id).length !== 1) {
          throw new SheetSessionError("incoherent-reply", "The selected table has no unique imported-source export identity.");
        }
        collection = selected[0].id;
      }
      if (!collection) throw new Error("Imported-source metadata has no exportable sheet identity.");
      const exported = await afterUsable(
        expected,
        dispatch(kit, () => exportSheet.call(client, live.revision, metadata, format, collection)),
      );
      requireCurrentProjectionRevision(live.revision, exported.revision, "prepared export");
      return exported;
    });
  }

  function exportNativeTables(witness: ViewWitness, collection: string, format: SpreadsheetFormat) {
    return enqueue(async () => {
      const live = requireWitness(witness);
      if (live.collection !== collection) {
        throw new SheetSessionError("stale-witness", "The selected table changed before export. Prepare it again.");
      }
      const expected = epoch;
      const { kit, client } = await loadKitOnce();
      const exportTables = capability(client.exportNativeTablesSpreadsheet, "native table export");
      const exported = await afterUsable(expected, dispatch(kit, () =>
        exportTables.call(client, live.revision, collection, format)));
      requireCurrentProjectionRevision(live.revision, exported.revision, "prepared export");
      return exported;
    });
  }

  function validateImportedProject(files: readonly CanonicalProjectFile[], metadata: InteropMetadata): Promise<void> {
    return enqueue(async () => {
      const { kit, client } = await loadKitOnce();
      const inspect = capability(client.inspectImportedProject, "imported-project inspection");
      // This is deliberately a validation-only call over the same opaque
      // canonical transfer that will immediately be opened below. The source
      // spreadsheet bytes remain a host-private preservation attachment.
      const transfer = kit.projectTransferFromEntries(files);
      await dispatch(kit, () => inspect.call(client, transfer, metadata));
    });
  }

  async function close(): Promise<void> {
    if (closed) {
      return;
    }
    closed = true;
    importedMapping = undefined;
    openedFromWorkFile = false;
    requiresPortableSave = false;
    epoch += 1;
    active = null;
    residentCollection = null;
    residentAvailable = false;
    if (ready === null) {
      return;
    }
    let live: ReadyKit;
    try {
      live = await ready;
    } catch {
      return;
    }
    try {
      await live.client.closeProject();
    } catch (cause) {
      throw classify(live.kit, cause);
    }
  }

  function prepare(): Promise<void> {
    if (closed) return Promise.reject(new SheetSessionError("closed", "The sheet session is closed."));
    return loadKitOnce().then(() => undefined);
  }

  return {
    get requestByteLimit() { return requestByteLimit; },
    prepare,
    addTable, rangeToTable, newTable, newBlankWorkbook, writeCellAt, insertRow, editCells, moveCells, moveCellsAt, pasteCells, pasteCellsAt, addColumn, setColumnRequiredness, setColumnConstraint, setColumnNumberFormat, setColumnDateFormat, setColumnAlignment, setCellStyle, setColumnWidth, setTableVisibility, queryCapacity, querySelectionStatistics, queryColumnTotals, queryDistinctValues, queryGroupTotals, translateA1Formula: readA1Formula, renderA1Formula: readA1Formula, copyFormula, autoSum, renameTable, deleteTable, moveCollection, renameColumn, removeColumn, moveColumn, removeRows, sortTable, duplicateCollection, openFiles, openCanonical, openOpaque, openWorkFile, exportWorkFile, read, selectCollection, readFields, explainField, edit, editConfirmed, trackerHistory, exportCanonical, exportOpaque,
    listKeyedGroupedSumBindings, createKeyedGroupedSum, queryKeyedGroupedSum, discoverKeyedGroupedSums,
    inspectSpreadsheet, importSpreadsheet, previewCleanup, commitCleanup, exportSpreadsheet, exportSpreadsheetOverwrite, exportNativeTables, validateImportedProject, close,
  };
}
