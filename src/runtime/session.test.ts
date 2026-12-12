/**
 * Focused unit evidence for the Sheet runtime adapter using a faithful
 * injected public-client fake. This is not acceptance or real-WASM proof.
 */
import { describe, expect, it, vi } from "vitest";
import { WORK_FILE_MAX_BYTES } from "../contracts.js";
import type {
  BootstrapProjection,
  CanonicalProjectFile,
  CanonicalTreeExport,
  CollectionSummary,
  FailureProjection,
  FieldProjection,
  FieldTarget,
  FieldBatchProjection,
  OccurrenceProjection,
  OpenedProjection,
  OpenedWindowProjection,
  PublicationProjection,
  TableProjection,
} from "../../public/core-kit/experimental-client.js";
import { preflightCanonicalProjectEntries as realPreflightCanonicalProjectEntries } from "../../public/core-kit/experimental-client.js";
import type { A1Geometry, A1Translation, CapacityProjection, SelectionStatisticsProjection, SelectionStatisticsRange, ColumnTotalsProjection, GroupDimension, GroupScope, GroupTotalsProjection, TrackerCommand, NewTableColumnInput, KeyedGroupedSumDefinitionInput, KeyedGroupedSumProjection, DuplicateCollectionProjection, FieldConstraintInput, FormulaCopy, TableWindowProjection, NumberFormat, TranslateA1FormulaInput } from "../../public/core-kit/runtime/protocol.js";
import {
  UnknownOperationOutcomeError,
  DATE_SUMMARY_UNSUPPORTED_MESSAGE,
  type CoreKit,
  type NewTableColumn,
  type ViewWitness,
  type WorkbookView,
} from "../contracts.js";
import {
  OpenedProjectionRecoveryError,
  NoResidentWorkError,
  RuntimeStartupError,
  SheetSessionError,
  createSheetRuntime,
} from "./session.js";

const TITLE = "Qualification workbook";
const CELL_STYLING = { status: "supported" } as const;
const COLLECTION: CollectionSummary = { id: "col-1", key: "tasks", display_name: "tasks", headerless: false, data_start_row: 2, entity_count: 1 };
const COPY: CollectionSummary = { id: "col-2", key: "tasks-copy", display_name: "tasks copy", headerless: false, data_start_row: 2, entity_count: 1 };
const IMPACT: FieldTarget = { entity: "e1", field: "impact" };
const NOTES: FieldTarget = { entity: "e1", field: "notes" };
const FILES = { length: 18, item: () => null } as unknown as FileList;
const CANONICAL_FILES: readonly CanonicalProjectFile[] = [
  { path: "manifest.json", bytes: new ArrayBuffer(2) },
];

class FakeDesignerRuntimeError extends Error {
  readonly failure: FailureProjection;

  constructor(code: string, currentRevision: string, span?: { start: number; end: number }) {
    super(code);
    this.name = "DesignerRuntimeError";
    this.failure = { code, message: code, current_revision: currentRevision, diagnostics: [], ...(span ? { span } : {}) };
  }
}

interface Hooks {
  newTable?: () => Promise<OpenedProjection>;
  openProject?: () => Promise<OpenedProjection>;
  inspectImportedProjectWorkingSize?: () => Promise<OpenedProjection>;
  observeOccurrence?: () => Promise<OccurrenceProjection>;
  editNumber?: () => Promise<PublicationProjection>;
  editText?: () => Promise<PublicationProjection>;
  updateFormula?: () => Promise<PublicationProjection>;
  trackerCommand?: () => Promise<PublicationProjection>;
  duplicateCollection?: () => Promise<DuplicateCollectionProjection>;
  addTable?: () => Promise<DuplicateCollectionProjection>;
  setColumnConstraint?: () => Promise<PublicationProjection>;
  setColumnNumberFormat?: () => Promise<PublicationProjection>;
  setColumnDateFormat?: () => Promise<PublicationProjection>;
  copyFormula?: () => Promise<PublicationProjection>;
  exportCanonicalTree?: (revision: string) => Promise<CanonicalTreeExport>;
  queryTable?: (collection: string) => Promise<TableProjection>;
  queryTableWindow?: (revision: string, collection: string, start: number, count: number) => Promise<TableWindowProjection>;
  queryCapacity?: (revision: string) => Promise<CapacityProjection>;
  querySelectionRangeStatistics?: (revision: string, range: SelectionStatisticsRange) => Promise<SelectionStatisticsProjection>;
  querySelectionStatistics?: (revision: string, targets: FieldTarget[]) => Promise<SelectionStatisticsProjection>;
  queryGroupTotals?: (revision: string, collection: string, dimensions: GroupDimension[], measures: string[], scope: GroupScope) => Promise<GroupTotalsProjection>;
  translateA1Formula?: (input: TranslateA1FormulaInput) => Promise<A1Translation>;
  bootstrap?: () => Promise<BootstrapProjection>;
}

function scalarField(
  target: FieldTarget,
  editable: FieldProjection["editable_scalar"],
  stored: FieldProjection["stored"],
): FieldProjection {
  return {
    target,
    address: `${target.entity}.${target.field}`,
    stored,
    formula: null,
    calculated: null,
    diagnostics: [],
    editable_scalar: editable,
  };
}

class FakeClient {
  readonly calls = {
    newTable: [] as Array<{ name: string; columns: NewTableColumnInput[] }>,
    addTable: [] as Array<{ revision: string; name: string; columns: NewTableColumnInput[] }>,
    openProject: [] as ArrayBuffer[],
    openImportedProjectWorkingSize: [] as Array<{ bytes: ArrayBuffer; metadata: unknown }>,
    inspectImportedProjectWorkingSize: [] as Array<{ bytes: ArrayBuffer; metadata: unknown }>,
    bootstrap: 0,
    observeOccurrence: 0,
    queryTable: [] as string[],
    queryTableWindow: [] as Array<{ revision: string; start: number; count: number }>,
    queryTableWindowCollections: [] as string[],
    queryCapacity: [] as string[],
    queryFields: [] as Array<{ revision: string; targets: FieldTarget[] }>,
    editNumber: 0,
    editText: 0,
    updateFormula: [] as string[],
    editBoolean: 0,
    editDate: 0,
    trackerCommand: [] as TrackerCommand[],
    renameTable: [] as Array<{ revision: string; collection: string; name: string }>,
    duplicateCollection: [] as Array<{ revision: string; collection: string; name: string; columnNames?: Record<string, string> }>,
    querySelectionRangeStatistics: [] as Array<{ revision: string; range: SelectionStatisticsRange }>,
    querySelectionStatistics: [] as Array<{ revision: string; targets: FieldTarget[] }>,
    queryColumnTotals: [] as Array<{ revision: string; collection: string; entities: string[] }>,
    queryGroupTotals: [] as Array<{ revision: string; collection: string; dimensions: GroupDimension[]; measures: string[]; scope: GroupScope }>,
    translateA1Formula: [] as TranslateA1FormulaInput[],
    setColumnConstraint: [] as Array<{ revision: string; collection: string; field: string; constraint: FieldConstraintInput }>,
    setColumnWidth: [] as Array<{ revision: string; collection: string; field: string; width: number | null }>,
    setColumnAlignment: [] as Array<{ revision: string; collection: string; field: string; alignment: "left" | "center" | "right" | null }>,
    setColumnDateFormat: [] as Array<{ revision: string; collection: string; field: string; format: string | null }>,
    setColumnNumberFormat: [] as Array<{ revision: string; collection: string; field: string; format: NumberFormat | null }>,
    copyFormula: [] as Array<{ revision: string; request: FormulaCopy }>,
    exportCanonicalTree: [] as string[],
    exportProject: [] as string[],
    exportProjectV3: [] as string[],
    createKeyedGroupedSum: [] as KeyedGroupedSumDefinitionInput[],
    queryKeyedGroupedSum: [] as string[],
    closeProject: 0,
    close: 0,
  };

  hooks: Hooks = {};

  #open = false;
  noProjectCode = "no_project_open";
  #scope = 0;
  #counter = 0;
  #revision = "r0";
  #undoCount = 0;
  #redoCount = 0;

  get currentRevision(): string { return this.#revision; }

  #requireOpen(): void {
    if (!this.#open) throw new FakeDesignerRuntimeError(this.noProjectCode, this.#revision);
  }

  #requireRevision(revision: string): void {
    if (revision !== this.#revision) {
      throw new FakeDesignerRuntimeError("stale_revision", this.#revision);
    }
  }

  #bump(): string {
    this.#counter += 1;
    this.#revision = `r${this.#counter}`;
    return this.#revision;
  }

  #bootstrap() {
    return {
      title: TITLE,
      revision: this.#revision,
      default_collection: COLLECTION.key,
      collections: [COLLECTION],
    };
  }

  #table(): TableProjection {
    return {
      cell_styling: CELL_STYLING,
      revision: this.#revision,
      collection: COLLECTION,
      columns: [
        { id: "f1", key: "impact", display_name: "impact", field_type: "number", required: true },
        { id: "f2", key: "notes", display_name: "notes", field_type: "text", required: true },
      ],
      rows: [
        {
          id: "e1",
          key: "e1",
          fields: [
            scalarField(IMPACT, "number", { kind: "number", value: 5 }),
            scalarField(NOTES, "text", { kind: "text", value: "seed" }),
          ],
        },
      ],
    };
  }

  #opened(): OpenedProjection {
    this.#open = true;
    this.#scope += 1;
    this.#bump();
    return { bootstrap: this.#bootstrap(), table: this.#table() };
  }

  #publish(target: FieldTarget): PublicationProjection {
    const base = this.#revision;
    this.#bump();
    this.#undoCount = Math.min(64, this.#undoCount + 1);
    this.#redoCount = 0;
    return {
      base_revision: base,
      resulting_revision: this.#revision,
      entities: [target.entity],
      fields: [target],
      affected_calculations: [], schemas: [], schema_fields: [],
    };
  }

  async trackerCommand(request: TrackerCommand): Promise<PublicationProjection> {
    this.calls.trackerCommand.push(request);
    this.#requireOpen();
    const hook = this.hooks.trackerCommand;
    if (hook !== undefined) {
      this.hooks.trackerCommand = undefined;
      return hook();
    }
    this.#requireRevision(request.expected_revision);
    if (request.type === "move_cells") return this.#publish(request.moves[0]!.to);
    if (request.type === "edit_cells" || request.type === "insert_row" || request.type === "paste_cells" || request.type === "remove_table_rows" || request.type === "add_column" || request.type === "set_column_requiredness" || request.type === "rename_column" || request.type === "remove_column" || request.type === "move_column") return this.#publish(IMPACT);
    const available = request.type === "undo" ? this.#undoCount : this.#redoCount;
    if (available < 1) throw new FakeDesignerRuntimeError("no_history", this.#revision);
    const base = this.#revision;
    this.#bump();
    if (request.type === "undo") { this.#undoCount -= 1; this.#redoCount += 1; }
    else { this.#redoCount -= 1; this.#undoCount = Math.min(64, this.#undoCount + 1); }
    return { base_revision: base, resulting_revision: this.#revision, entities: [IMPACT.entity], fields: [IMPACT], affected_calculations: [], schemas: [], schema_fields: [] };
  }

  async renameTable(revision: string, collection: string, name: string): Promise<PublicationProjection> {
    this.calls.renameTable.push({ revision, collection, name });
    this.#requireOpen();
    this.#requireRevision(revision);
    return this.#publish(IMPACT);
  }

  async duplicateCollection(revision: string, collection: string, name: string, columnNames?: Record<string, string>): Promise<DuplicateCollectionProjection> {
    this.calls.duplicateCollection.push(columnNames === undefined ? { revision, collection, name } : { revision, collection, name, columnNames });
    this.#requireOpen();
    const hook = this.hooks.duplicateCollection;
    if (hook !== undefined) {
      this.hooks.duplicateCollection = undefined;
      return hook();
    }
    this.#requireRevision(revision);
    const base = this.#revision;
    this.#bump();
    this.#undoCount = Math.min(64, this.#undoCount + 1);
    this.#redoCount = 0;
    return {
      publication: { base_revision: base, resulting_revision: this.#revision, entities: [], fields: [], affected_calculations: [], schemas: [], schema_fields: [] },
      collection: COPY,
    };
  }

  async addTable(revision: string, name: string, columns: NewTableColumnInput[]): Promise<DuplicateCollectionProjection> {
    this.calls.addTable.push({ revision, name, columns });
    this.#requireOpen();
    const hook = this.hooks.addTable;
    if (hook !== undefined) {
      this.hooks.addTable = undefined;
      return hook();
    }
    this.#requireRevision(revision);
    const base = this.#revision;
    this.#bump();
    this.#undoCount = Math.min(64, this.#undoCount + 1);
    this.#redoCount = 0;
    return {
      publication: { base_revision: base, resulting_revision: this.#revision, entities: [], fields: [], affected_calculations: [], schemas: [], schema_fields: [] },
      collection: COPY,
    };
  }

  async setColumnConstraint(revision: string, collection: string, field: string, constraint: FieldConstraintInput): Promise<PublicationProjection> {
    this.calls.setColumnConstraint.push({ revision, collection, field, constraint });
    this.#requireOpen();
    const hook = this.hooks.setColumnConstraint;
    if (hook !== undefined) { this.hooks.setColumnConstraint = undefined; return hook(); }
    this.#requireRevision(revision);
    return this.#publish(IMPACT);
  }

  async setColumnWidth(revision: string, collection: string, field: string, width: number | null): Promise<PublicationProjection> {
    this.calls.setColumnWidth.push({ revision, collection, field, width });
    this.#requireOpen();
    this.#requireRevision(revision);
    return this.#publish(IMPACT);
  }

  async setColumnAlignment(revision: string, collection: string, field: string, alignment: "left" | "center" | "right" | null): Promise<PublicationProjection> {
    this.calls.setColumnAlignment.push({ revision, collection, field, alignment });
    this.#requireOpen();
    this.#requireRevision(revision);
    return this.#publish(IMPACT);
  }

  async setColumnDateFormat(revision: string, collection: string, field: string, format: import("../../public/core-kit/runtime/protocol.js").DateFormat | null): Promise<PublicationProjection> {
    this.calls.setColumnDateFormat.push({ revision, collection, field, format });
    this.#requireOpen();
    const hook = this.hooks.setColumnDateFormat;
    if (hook !== undefined) { this.hooks.setColumnDateFormat = undefined; return hook(); }
    this.#requireRevision(revision);
    return this.#publish(IMPACT);
  }

  async setColumnNumberFormat(revision: string, collection: string, field: string, format: NumberFormat | null): Promise<PublicationProjection> {
    this.calls.setColumnNumberFormat.push({ revision, collection, field, format });
    this.#requireOpen();
    const hook = this.hooks.setColumnNumberFormat;
    if (hook !== undefined) { this.hooks.setColumnNumberFormat = undefined; return hook(); }
    this.#requireRevision(revision);
    return this.#publish(IMPACT);
  }

  async copyFormula(revision: string, request: FormulaCopy): Promise<PublicationProjection> {
    this.calls.copyFormula.push({ revision, request });
    this.#requireOpen();
    const hook = this.hooks.copyFormula;
    if (hook !== undefined) { this.hooks.copyFormula = undefined; return hook(); }
    this.#requireRevision(revision);
    return this.#publish(request.source);
  }

  async newTableWorkingSize(name: string, columns: NewTableColumnInput[]) {
    return this.newTable(name, columns);
  }

  async openProjectWorkingSize(bytes: ArrayBuffer): Promise<OpenedProjection | OpenedWindowProjection> {
    return this.openProject(bytes);
  }

  async openPortableRoWorkingSize(bytes: ArrayBuffer) {
    return (this as unknown as { openPortableRo(bytes: ArrayBuffer): Promise<OpenedProjection> }).openPortableRo(bytes);
  }

  async newTable(name: string, columns: NewTableColumnInput[]): Promise<OpenedProjection> {
    this.calls.newTable.push({ name, columns });
    if (this.hooks.newTable) return this.hooks.newTable();
    return this.#opened();
  }

  async openProject(bytes: ArrayBuffer): Promise<OpenedProjection> {
    this.calls.openProject.push(bytes);
    const hook = this.hooks.openProject;
    if (hook !== undefined) {
      this.hooks.openProject = undefined;
      return hook();
    }
    return this.#opened();
  }

  async openImportedProjectWorkingSize(bytes: ArrayBuffer, metadata: unknown) {
    this.calls.openImportedProjectWorkingSize.push({ bytes, metadata });
    return { ...await this.openProject(bytes), profile: "working_size" as const };
  }

  async inspectImportedProjectWorkingSize(bytes: ArrayBuffer, metadata: unknown): Promise<OpenedProjection> {
    this.calls.inspectImportedProjectWorkingSize.push({ bytes, metadata });
    const hook = this.hooks.inspectImportedProjectWorkingSize;
    if (hook !== undefined) {
      this.hooks.inspectImportedProjectWorkingSize = undefined;
      return hook();
    }
    // The public imported-project inspection is validation only. It must not
    // install or replace the resident project before imported open succeeds.
    return { bootstrap: this.#bootstrap(), table: this.#table() };
  }

  async inspectCurrentProject() { return { revision: this.#bootstrap().revision }; }

  async bootstrap() {
    this.calls.bootstrap += 1;
    this.#requireOpen();
    if (this.hooks.bootstrap) return this.hooks.bootstrap();
    return this.#bootstrap();
  }

  async observeOccurrence(): Promise<OccurrenceProjection> {
    this.calls.observeOccurrence += 1;
    const hook = this.hooks.observeOccurrence;
    if (hook !== undefined) {
      this.hooks.observeOccurrence = undefined;
      return hook();
    }
    this.#requireOpen();
    return { scope: `scope-${this.#scope}`, revision: this.#revision };
  }

  async queryTable(collection: string): Promise<TableProjection> {
    this.calls.queryTable.push(collection);
    const hook = this.hooks.queryTable;
    if (hook !== undefined) {
      return hook(collection);
    }
    this.#requireOpen();
    return this.#table();
  }

  async queryTableWindow(revision: string, collection: string, _view: unknown, start: number, count: number): Promise<TableWindowProjection> {
    this.calls.queryTableWindow.push({ revision, start, count });
    this.calls.queryTableWindowCollections.push(collection);
    const hook = this.hooks.queryTableWindow;
    if (hook !== undefined) return hook(revision, collection, start, count);
    this.#requireOpen();
    this.#requireRevision(revision);
    const table = count === 0 ? this.#table() : await this.queryTable(collection);
    return {
      cell_styling: table.cell_styling,
      revision,
      collection: table.collection,
      columns: table.columns,
      columns_revision: "c1",
      total_rows: table.rows.length,
      unfiltered_rows: table.rows.length,
      start,
      rows: table.rows.slice(start, start + count),
    };
  }

  async querySelectionRangeStatistics(revision: string, range: SelectionStatisticsRange): Promise<SelectionStatisticsProjection> {
    this.calls.querySelectionRangeStatistics.push({ revision, range });
    this.#requireOpen();
    this.#requireRevision(revision);
    if (this.hooks.querySelectionRangeStatistics) return this.hooks.querySelectionRangeStatistics(revision, range);
    return { revision, count: 4, numerical_count: 2, sum: 6, average: 3, min: 2, max: 4, error_count: 0 };
  }

  async querySelectionStatistics(revision: string, targets: FieldTarget[]): Promise<SelectionStatisticsProjection> {
    this.calls.querySelectionStatistics.push({ revision, targets });
    this.#requireOpen();
    this.#requireRevision(revision);
    if (this.hooks.querySelectionStatistics) return this.hooks.querySelectionStatistics(revision, targets);
    return { revision, count: 4, numerical_count: 2, sum: 6, average: 3, min: 2, max: 4, error_count: 0 };
  }

  async queryColumnTotals(revision: string, collection: string, entities: string[]): Promise<ColumnTotalsProjection> {
    this.calls.queryColumnTotals.push({ revision, collection, entities });
    this.#requireOpen();
    this.#requireRevision(revision);
    return { revision, rows: entities.length, column_totals: { impact: entities.length * 2 } };
  }

  async queryGroupTotals(revision: string, collection: string, dimensions: GroupDimension[], measures: string[], scope: GroupScope): Promise<GroupTotalsProjection> {
    this.calls.queryGroupTotals.push({ revision, collection, dimensions, measures, scope });
    const hook = this.hooks.queryGroupTotals;
    if (hook !== undefined) return hook(revision, collection, dimensions, measures, scope);
    this.#requireOpen();
    this.#requireRevision(revision);
    return {
      revision,
      dimensions,
      measures,
      rows: 2,
      totals: [3],
      groups: [{ keys: [{ kind: "text", value: "Food" }], rows: 2, totals: [3] }],
    };
  }

  async translateA1Formula(input: TranslateA1FormulaInput): Promise<A1Translation> {
    this.calls.translateA1Formula.push(input);
    const hook = this.hooks.translateA1Formula;
    if (hook !== undefined) return hook(input);
    this.#requireOpen();
    this.#requireRevision(input.expectedRevision);
    return { revision: input.expectedRevision, source: input.text, notes: [] };
  }

  async queryCapacity(revision: string): Promise<CapacityProjection> {
    this.calls.queryCapacity.push(revision);
    this.#requireOpen();
    this.#requireRevision(revision);
    return {
      revision,
      limits: { collections: 100, table_fields: 100, table_rows: 100, total_entities: 1000, populated_cells: 10000, formulas: 1000, formula_ast_nodes: 10000, dependency_edges: 10000 },
      usage: { collections: 1, total_entities: 1, populated_cells: 2, formulas: 0, formula_ast_nodes: 0, dependency_edges: 0, tables: { [COLLECTION.id]: { rows: 1, fields: 2 } } },
    };
  }

  async queryFields(revision: string, targets: FieldTarget[]): Promise<FieldBatchProjection> {
    this.calls.queryFields.push({ revision, targets });
    this.#requireOpen();
    this.#requireRevision(revision);
    return {
      revision: this.#revision,
      fields: this.#table()
        .rows.flatMap((row) => row.fields)
        .filter((candidate) =>
          targets.some(
            (target) =>
              target.entity === candidate.target.entity && target.field === candidate.target.field,
          ),
        ),
    };
  }

  async editNumber(revision: string, target: FieldTarget, input: string): Promise<PublicationProjection> {
    this.calls.editNumber += 1;
    this.#requireOpen();
    const hook = this.hooks.editNumber;
    if (hook !== undefined) {
      this.hooks.editNumber = undefined;
      return hook();
    }
    this.#requireRevision(revision);
    return this.#publish(target);
  }

  async editText(revision: string, target: FieldTarget, value: string): Promise<PublicationProjection> {
    this.calls.editText += 1;
    this.#requireOpen();
    const hook = this.hooks.editText;
    if (hook !== undefined) {
      this.hooks.editText = undefined;
      return hook();
    }
    this.#requireRevision(revision);
    return this.#publish(target);
  }

  async updateFormula(revision: string, target: FieldTarget, source: string): Promise<PublicationProjection> {
    this.calls.updateFormula.push(source);
    this.#requireOpen();
    const hook = this.hooks.updateFormula;
    if (hook !== undefined) {
      this.hooks.updateFormula = undefined;
      return hook();
    }
    this.#requireRevision(revision);
    return this.#publish(target);
  }

  async editBoolean(revision: string, target: FieldTarget): Promise<PublicationProjection> {
    this.calls.editBoolean += 1;
    this.#requireOpen();
    this.#requireRevision(revision);
    return this.#publish(target);
  }

  async editDate(revision: string, target: FieldTarget): Promise<PublicationProjection> {
    this.calls.editDate += 1;
    this.#requireOpen();
    this.#requireRevision(revision);
    return this.#publish(target);
  }

  async exportCanonicalTree(revision: string): Promise<CanonicalTreeExport> {
    this.calls.exportCanonicalTree.push(revision);
    this.#requireOpen();
    const hook = this.hooks.exportCanonicalTree;
    if (hook !== undefined) {
      this.hooks.exportCanonicalTree = undefined;
      return hook(revision);
    }
    this.#requireRevision(revision);
    return { revision: this.#revision, files: [{ path: "manifest.json", bytes: new ArrayBuffer(4) }] };
  }

  async exportProject(revision: string) {
    this.calls.exportProject.push(revision);
    this.#requireOpen();
    this.#requireRevision(revision);
    return { revision: this.#revision, bytes: new Uint8Array([7, 8, 9]).buffer };
  }

  async exportProjectV3(revision: string) {
    this.calls.exportProjectV3.push(revision);
    this.#requireOpen();
    this.#requireRevision(revision);
    return { revision: this.#revision, bytes: new Uint8Array([3, 19]).buffer };
  }

  async createKeyedGroupedSum(revision: string, definition: KeyedGroupedSumDefinitionInput) {
    this.#requireOpen();
    this.#requireRevision(revision);
    this.calls.createKeyedGroupedSum.push(definition);
    const publication = this.#publish(IMPACT);
    return {
      publication,
      result: {
        definition_id: definition.id,
        revision: publication.resulting_revision,
        groups: [{ category: "PEN", value: 800 }],
        total: 800,
        diagnostics: [],
      } satisfies KeyedGroupedSumProjection,
    };
  }

  async queryKeyedGroupedSum(definitionId: string): Promise<KeyedGroupedSumProjection> {
    this.#requireOpen();
    this.calls.queryKeyedGroupedSum.push(definitionId);
    return { definition_id: definitionId, revision: this.#revision, groups: [{ category: "PEN", value: 800 }], total: 800, diagnostics: [] };
  }

  async closeProject(): Promise<void> {
    this.calls.closeProject += 1;
    this.#open = false;
  }

  openThenLoseReply(error: Error): Promise<OpenedProjection> {
    this.#opened();
    return Promise.reject(error);
  }

  close(): void {
    this.calls.close += 1;
    this.#open = false;
  }
}

function makeKit(client: FakeClient) {
  const projectTransferFromFiles = vi.fn(async (_files: FileList) => new ArrayBuffer(8));
  const projectTransferFromEntries = vi.fn((_files: readonly CanonicalProjectFile[]) => new ArrayBuffer(8));
  const preflightCanonicalProjectEntries = vi.fn(realPreflightCanonicalProjectEntries);
  const createExperimentalDesignerClient = vi.fn(() => client as never);
  const kit = {
    EXPERIMENTAL_CLIENT_KIT_ID: "tachiko-designer-client-kit/v0-experimental",
    createExperimentalDesignerClient,
    projectTransferFromFiles,
    projectTransferFromEntries,
    preflightCanonicalProjectEntries,
    DesignerRuntimeError: FakeDesignerRuntimeError,
  } as unknown as CoreKit;
  return { kit, createExperimentalDesignerClient, projectTransferFromFiles, projectTransferFromEntries, preflightCanonicalProjectEntries };
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error("expected the operation to reject");
    },
    (error: unknown) => error,
  );
}

function witnessOf(view: WorkbookView): ViewWitness {
  return { occurrence: view.occurrence, revision: view.revision };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function opened(client = new FakeClient()) {
  const kitParts = makeKit(client);
  const runtime = createSheetRuntime(async () => kitParts.kit);
  const view = await runtime.openFiles(FILES);
  return { ...kitParts, client, runtime, view };
}

function installCatalog(
  client: FakeClient,
  definitions: Array<{
    collection: CollectionSummary;
    columns: Array<{ id: string; key: string; display_name?: string; field_type: string; required?: boolean }>;
    rows?: TableProjection["rows"];
  }>,
  revision = "r1",
): void {
  client.hooks.bootstrap = async () => {
    client.hooks.bootstrap = undefined;
    return {
      title: TITLE,
      revision,
      default_collection: definitions[0]!.collection.key,
      collections: definitions.map(({ collection }) => collection),
    };
  };
  client.hooks.queryTableWindow = async (windowRevision, key, start, count) => {
    const definition = definitions.find(({ collection }) => collection.key === key);
    if (!definition) throw new Error(`missing test table ${key}`);
    const rows = definition.rows ?? [];
    return {
      cell_styling: CELL_STYLING,
      revision: windowRevision,
      collection: definition.collection,
      columns: definition.columns.map(column => ({ ...column, required: true, display_name: column.key })),
      columns_revision: "c1",
      total_rows: rows.length,
      unfiltered_rows: rows.length,
      start,
      rows: rows.slice(start, start + count),
    };
  };
}

function catalogTable(
  key: string,
  columns: Array<{ id: string; key: string; display_name?: string; field_type: string; required?: boolean }>,
  entityCount = 0,
): { collection: CollectionSummary; columns: typeof columns; rows: TableProjection["rows"] } {
  return {
    collection: { id: `schema-${key}`, key, display_name: key, headerless: false, data_start_row: 2, entity_count: entityCount },
    columns,
    rows: [],
  };
}

describe("createSheetRuntime", () => {
  it("sends table rename with the live revision and refreshes the view", async () => {
    const { client, runtime, view } = await opened();
    const result = await runtime.renameTable(witnessOf(view), "tasks", "New name");
    expect(client.calls.renameTable).toEqual([{ revision: view.revision, collection: "tasks", name: "New name" }]);
    expect(result.view.revision).not.toBe(view.revision);
    await expect(runtime.renameTable(witnessOf(view), "tasks", "stale")).rejects.toThrow();
    expect(client.calls.renameTable).toHaveLength(1);
  });
  it("shares one read-only preparation and client with later explicit work", async () => {
    const client = new FakeClient();
    const kitParts = makeKit(client);
    const loadKit = vi.fn(async () => kitParts.kit);
    const runtime = createSheetRuntime(loadKit);

    await Promise.all([runtime.prepare(), runtime.prepare(), runtime.prepare()]);

    expect(loadKit).toHaveBeenCalledTimes(1);
    expect(kitParts.createExperimentalDesignerClient).toHaveBeenCalledTimes(1);
    expect(client.calls.observeOccurrence).toBe(1);
    expect(client.calls.openProject).toHaveLength(0);
    const view = await runtime.openFiles(FILES);
    expect(client.calls.observeOccurrence).toBe(2);
    expect(client.calls.openProject).toHaveLength(1);
    expect(view.occurrence).toBe("scope-1");
    expect(kitParts.createExperimentalDesignerClient).toHaveBeenCalledTimes(1);
  });

  it("shares a cached startup failure with prepare and a racing explicit Open", async () => {
    const client = new FakeClient();
    const kitParts = makeKit(client);
    const startupCause = new FakeDesignerRuntimeError("worker_start_failed", "resident/0");
    client.hooks.observeOccurrence = async () => { throw startupCause; };
    const runtime = createSheetRuntime(async () => kitParts.kit);

    const prepared = runtime.prepare();
    const open = runtime.openFiles(FILES);
    const prepareError = await failure(prepared);
    const openError = await failure(open);

    expect(prepareError).toBeInstanceOf(RuntimeStartupError);
    expect(openError).toBe(prepareError);
    expect(client.calls.observeOccurrence).toBe(1);
    expect(client.calls.openProject).toHaveLength(0);
    expect(kitParts.createExperimentalDesignerClient).toHaveBeenCalledTimes(1);
  });

  it("proves same-client startup readiness with one read-only observation before the first Open", async () => {
    const client = new FakeClient();
    const kitParts = makeKit(client);
    client.hooks.observeOccurrence = async () => {
      expect(client.calls.openProject).toHaveLength(0);
      throw new FakeDesignerRuntimeError("no_project_open", "resident/0");
    };
    const runtime = createSheetRuntime(async () => kitParts.kit);

    const view = await runtime.openFiles(FILES);

    expect(client.calls.observeOccurrence).toBe(2);
    expect(client.calls.openProject).toHaveLength(1);
    expect(kitParts.createExperimentalDesignerClient).toHaveBeenCalledTimes(1);
    expect(view.occurrence).toBe("scope-1");
  });

  it("caches a typed non-no-project startup failure and never dispatches Open", async () => {
    const client = new FakeClient();
    const kitParts = makeKit(client);
    const startupCause = new FakeDesignerRuntimeError("worker_start_failed", "resident/0");
    client.hooks.observeOccurrence = async () => { throw startupCause; };
    const runtime = createSheetRuntime(async () => kitParts.kit);

    const first = await failure(runtime.openFiles(FILES));
    const second = await failure(runtime.openCanonical(CANONICAL_FILES));

    expect(first).toBeInstanceOf(RuntimeStartupError);
    expect((first as RuntimeStartupError).cause).toBe(startupCause);
    expect(second).toBe(first);
    expect(client.calls.observeOccurrence).toBe(1);
    expect(client.calls.openProject).toHaveLength(0);
    expect(kitParts.createExperimentalDesignerClient).toHaveBeenCalledTimes(1);
  });

  it("rejects a malformed startup observation as typed pre-Open failure", async () => {
    const client = new FakeClient();
    const kitParts = makeKit(client);
    client.hooks.observeOccurrence = async () => ({ scope: "", revision: "resident/0" });
    const runtime = createSheetRuntime(async () => kitParts.kit);

    const error = await failure(runtime.openFiles(FILES));

    expect(error).toBeInstanceOf(RuntimeStartupError);
    expect((error as RuntimeStartupError).cause).toMatchObject({ message: expect.stringMatching(/valid occurrence projection/) });
    expect(client.calls.openProject).toHaveLength(0);
  });

  it("confirms scalar and tracker history publications against the coherent resident occurrence", async () => {
    const { client, runtime, view } = await opened();
    const edit = await runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "8" });
    expect(edit.publication.base_revision).toBe(view.revision);
    expect(edit.publication.resulting_revision).toBe(edit.view.revision);
    expect(edit.view.occurrence).toBe(view.occurrence);

    const undone = await runtime.trackerHistory(witnessOf(edit.view), "undo");
    expect(client.calls.trackerCommand).toEqual([{ type: "undo", expected_revision: edit.view.revision }]);
    expect(undone.publication.base_revision).toBe(edit.view.revision);
    expect(undone.view.occurrence).toBe(view.occurrence);
    const redone = await runtime.trackerHistory(witnessOf(undone.view), "redo");
    expect(redone.publication.base_revision).toBe(undone.view.revision);
    expect(client.calls.trackerCommand).toHaveLength(2);
  });

  it("forwards a formula source unchanged to updateFormula", async () => {
    const { client, runtime, view } = await opened();
    const source = "min([stock.qty], 4) + 1";
    const edit = await runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "formula", source });
    expect(client.calls.updateFormula).toEqual([source]);
    expect(edit.publication.base_revision).toBe(view.revision);
    expect(edit.view.occurrence).toBe(view.occurrence);
  });

  it("refuses a formula edit when the installed kit has no updateFormula", async () => {
    const client = new FakeClient();
    Object.defineProperty(client, "updateFormula", { value: undefined, configurable: true });
    const { runtime, view } = await opened(client);
    const refused = await failure(runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "formula", source: "1 + 1" }));
    expect(refused).toBeInstanceOf(SheetSessionError);
    expect((refused as SheetSessionError).code).toBe("capability-missing");
  });

  it("rejects empty history and does not retry the dispatched command", async () => {
    const { client, runtime, view } = await opened();
    const refused = await failure(runtime.trackerHistory(witnessOf(view), "undo"));
    expect(refused).toBeInstanceOf(FakeDesignerRuntimeError);
    expect((refused as FakeDesignerRuntimeError).failure.code).toBe("no_history");
    expect(client.calls.trackerCommand).toHaveLength(1);
  });

  it("classifies a mismatched edit base as unknown before attempting a replacement read", async () => {
    const { client, runtime, view } = await opened();
    client.hooks.editNumber = async () => ({
      base_revision: "other-revision",
      resulting_revision: "r2",
      entities: [IMPACT.entity],
      fields: [IMPACT],
      affected_calculations: [], schemas: [], schema_fields: [],
    });
    client.hooks.queryTable = async () => { throw new Error("replacement read must not run"); };

    const error = await failure(runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "9" }));
    expect(error).toBeInstanceOf(UnknownOperationOutcomeError);
    expect((error as Error).cause).toMatchObject({ name: "SheetSessionError", code: "incoherent-reply" });
    expect(client.calls.editNumber).toBe(1);
    expect(client.calls.queryTable).toHaveLength(1);
    const refused = await failure(runtime.edit(witnessOf(view), IMPACT, { kind: "number", input: "10" }));
    expect((refused as SheetSessionError).code).toBe("not-open");
    expect(client.calls.editNumber).toBe(1);
  });

  it("classifies a mismatched history base as unknown before attempting a replacement read", async () => {
    const { client, runtime, view } = await opened();
    const edit = await runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "8" });
    client.hooks.trackerCommand = async () => ({
      base_revision: "other-revision",
      resulting_revision: "r3",
      entities: [IMPACT.entity],
      fields: [IMPACT],
      affected_calculations: [], schemas: [], schema_fields: [],
    });
    client.hooks.queryTable = async () => { throw new Error("replacement read must not run"); };

    const error = await failure(runtime.trackerHistory(witnessOf(edit.view), "undo"));
    expect(error).toBeInstanceOf(UnknownOperationOutcomeError);
    expect((error as Error).cause).toMatchObject({ name: "SheetSessionError", code: "incoherent-reply" });
    expect(client.calls.trackerCommand).toHaveLength(1);
    expect(client.calls.queryTable).toHaveLength(2);
  });

  it("classifies a valid-base history acknowledgement with an unreadable replacement as published recovery", async () => {
    const { client, runtime, view } = await opened();
    const edit = await runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "8" });
    client.hooks.queryTable = async () => { throw new Error("replacement read failed"); };

    const error = await failure(runtime.trackerHistory(witnessOf(edit.view), "undo"));
    expect(error).toHaveProperty("name", "PublishedProjectionRecoveryError");
    expect((error as { publication: PublicationProjection }).publication.base_revision).toBe(edit.view.revision);
    expect(client.calls.trackerCommand).toHaveLength(1);
    const refused = await failure(runtime.trackerHistory(witnessOf(edit.view), "undo"));
    expect((refused as SheetSessionError).code).toBe("not-open");
    expect(client.calls.trackerCommand).toHaveLength(1);
  });

  it("classifies a valid-base history receipt whose resulting revision disagrees with the read as published recovery", async () => {
    const { client, runtime, view } = await opened();
    const edit = await runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "8" });
    client.hooks.trackerCommand = async () => ({
      base_revision: edit.view.revision,
      resulting_revision: "unobserved-revision",
      entities: [IMPACT.entity],
      fields: [IMPACT],
      affected_calculations: [], schemas: [], schema_fields: [],
    });

    const error = await failure(runtime.trackerHistory(witnessOf(edit.view), "undo"));
    expect(error).toHaveProperty("name", "PublishedProjectionRecoveryError");
    expect(client.calls.trackerCommand).toHaveLength(1);
  });

  it("classifies a valid-base history receipt whose coherent read has another occurrence as published recovery", async () => {
    const { client, runtime, view } = await opened();
    const edit = await runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "8" });
    client.hooks.observeOccurrence = async () => ({ scope: "replacement-occurrence", revision: client.currentRevision });

    const error = await failure(runtime.trackerHistory(witnessOf(edit.view), "undo"));
    expect(error).toHaveProperty("name", "PublishedProjectionRecoveryError");
    expect(client.calls.trackerCommand).toHaveLength(1);
  });

  it("refuses stale history witnesses before dispatch and discards a reply after close without replay", async () => {
    const { client, runtime, view } = await opened();
    const edit = await runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "8" });
    const stale = await failure(runtime.trackerHistory({ occurrence: edit.view.occurrence, revision: "stale" }, "undo"));
    expect((stale as SheetSessionError).code).toBe("stale-witness");
    expect(client.calls.trackerCommand).toHaveLength(0);

    let resolveReply: ((publication: PublicationProjection) => void) | undefined;
    client.hooks.trackerCommand = () => new Promise((resolve) => { resolveReply = resolve; });
    const pending = runtime.trackerHistory(witnessOf(edit.view), "undo");
    while (!resolveReply) await Promise.resolve();
    const closing = runtime.close();
    resolveReply({
      base_revision: edit.view.revision,
      resulting_revision: "late-reply",
      entities: [IMPACT.entity],
      fields: [IMPACT],
      affected_calculations: [], schemas: [], schema_fields: [],
    });
    const late = await failure(pending);
    expect(late).toBeInstanceOf(SheetSessionError);
    expect(client.calls.trackerCommand).toHaveLength(1);
    await closing;
  });

  it("opens a FileList through the public transfer and keeps one resident client", async () => {
    const { client, runtime, view, projectTransferFromFiles, createExperimentalDesignerClient } =
      await opened();

    expect(projectTransferFromFiles).toHaveBeenCalledWith(FILES);
    expect(client.calls.openProject).toHaveLength(1);
    expect(view.occurrence).toBe("scope-1");
    expect(view.revision).toBe("r1");
    expect(view.title).toBe(TITLE);
    expect(view.collections).toEqual([COLLECTION]);
    expect(view.table.revision).toBe("r1");
    expect(client.calls.queryTable).toEqual([COLLECTION.key]);
    expect(createExperimentalDesignerClient).toHaveBeenCalledTimes(1);

    const refreshed = await runtime.read();
    expect(refreshed.occurrence).toBe("scope-1");
    expect(refreshed.revision).toBe("r1");
    expect(client.calls.observeOccurrence).toBe(3);
    expect(createExperimentalDesignerClient).toHaveBeenCalledTimes(1);

    await runtime.close();
    expect(client.calls.closeProject).toBe(1);
  });

  it("preflights saved canonical bytes, transfers them, then dispatches Open once", async () => {
    const client = new FakeClient();
    const kitParts = makeKit(client);
    const runtime = createSheetRuntime(async () => kitParts.kit);

    const view = await runtime.openCanonical(CANONICAL_FILES);

    expect(kitParts.preflightCanonicalProjectEntries).toHaveBeenCalledWith(CANONICAL_FILES);
    expect(kitParts.projectTransferFromEntries).toHaveBeenCalledWith(CANONICAL_FILES);
    expect(client.calls.openProject).toHaveLength(1);
    expect(kitParts.projectTransferFromFiles).not.toHaveBeenCalled();
    expect(view.occurrence).toBe("scope-1");
    expect(view.revision).toBe("r1");
  });

  it.each([
    ["duplicate", [{ path: "a", bytes: new ArrayBuffer(1) }, { path: "a", bytes: new ArrayBuffer(1) }]],
    ["unsafe", [{ path: "../escape", bytes: new ArrayBuffer(1) }]],
    ["oversize", [{ path: "a", bytes: new ArrayBuffer(64 * 1024 * 1024) }]],
  ] as const)("rejects %s canonical entries before Open and preserves resident work", async (_label, files) => {
    const { client, runtime, view, projectTransferFromEntries } = await opened();
    await expect(runtime.openCanonical(files)).rejects.toBeInstanceOf(Error);
    expect(projectTransferFromEntries).not.toHaveBeenCalled();
    expect(client.calls.openProject).toHaveLength(1);
    await expect(runtime.read()).resolves.toMatchObject({ occurrence: view.occurrence });
  });

  it("refuses a stale witness before dispatch", async () => {
    const { client, runtime, view } = await opened();

    const staleRevision = await failure(
      runtime.edit({ occurrence: view.occurrence, revision: "r0" }, IMPACT, {
        kind: "number",
        input: "3",
      }),
    );
    expect(staleRevision).toBeInstanceOf(SheetSessionError);
    expect((staleRevision as SheetSessionError).code).toBe("stale-witness");

    const staleOccurrence = await failure(
      runtime.edit({ occurrence: "scope-elsewhere", revision: view.revision }, IMPACT, {
        kind: "number",
        input: "3",
      }),
    );
    expect((staleOccurrence as SheetSessionError).code).toBe("stale-witness");

    const staleExport = await failure(
      runtime.exportCanonical({ occurrence: view.occurrence, revision: "r0" }),
    );
    expect((staleExport as SheetSessionError).code).toBe("stale-witness");

    expect(client.calls.editNumber).toBe(0);
    expect(client.calls.exportCanonicalTree).toHaveLength(0);
  });

  it("retains valid active work when an open is rejected, and still uses a fresh scope on success", async () => {
    const { client, runtime, view } = await opened();
    const rejection = new FakeDesignerRuntimeError("unsupported_project", "r1");
    client.hooks.openProject = async () => {
      throw rejection;
    };

    const refused = await failure(runtime.openFiles(FILES));
    expect(refused).toBe(rejection);
    expect(refused).not.toBeInstanceOf(UnknownOperationOutcomeError);

    const retained = await runtime.read();
    expect(retained.occurrence).toBe(view.occurrence);
    expect(retained.revision).toBe(view.revision);

    const edited = await runtime.edit(witnessOf(retained), IMPACT, { kind: "number", input: "3" });
    expect(client.calls.editNumber).toBe(1);
    expect(edited.revision).toBe("r2");

    const transport = new Error("The Designer Worker stopped unexpectedly.");
    client.hooks.openProject = async () => {
      throw transport;
    };
    const lost = await failure(runtime.openCanonical(CANONICAL_FILES));
    expect(lost).toBeInstanceOf(OpenedProjectionRecoveryError);
    expect((lost as OpenedProjectionRecoveryError).operationOutcome).toBe("unknown");
    expect(((lost as OpenedProjectionRecoveryError).cause as UnknownOperationOutcomeError).cause).toBe(transport);
    const stale = await failure(runtime.edit(witnessOf(edited), IMPACT, { kind: "number", input: "4" }));
    expect((stale as SheetSessionError).code).toBe("not-open");
    expect(client.calls.editNumber).toBe(1);
    expect((await runtime.read()).revision).toBe("r2");
  });

  it("gives a successful replacement a fresh occurrence scope", async () => {
    const { client, runtime, view } = await opened();
    const replacement = await runtime.openCanonical(CANONICAL_FILES);
    expect(replacement.occurrence).toBe("scope-2");
    expect(replacement.occurrence).not.toBe(view.occurrence);
    expect(client.calls.openProject).toHaveLength(2);
  });

  it("discards a late reply that arrives after close and cannot act on the next occurrence", async () => {
    const { client, runtime, view } = await opened();
    const pending = deferred<OccurrenceProjection>();
    client.hooks.observeOccurrence = () => pending.promise;

    const read = runtime.read();
    await tick();
    expect(client.calls.observeOccurrence).toBe(3);

    await runtime.close();
    expect(client.calls.closeProject).toBe(1);

    pending.resolve({ scope: view.occurrence, revision: view.revision });
    const late = await failure(read);
    expect(late).toBeInstanceOf(SheetSessionError);
    expect((late as SheetSessionError).code).toBe("closed");

    const closedRead = await failure(runtime.read());
    expect(closedRead).toBeInstanceOf(SheetSessionError);
    expect((closedRead as SheetSessionError).code).toBe("closed");

    const reopened = await runtime.openFiles(FILES);
    expect(reopened.occurrence).toBe("scope-2");
    const reread = await runtime.read();
    expect(reread.occurrence).toBe("scope-2");
    expect(reread.revision).toBe("r2");
  });

  it("refuses an open queued before close instead of repopulating a closed session", async () => {
    const { client, runtime } = await opened();

    const opening = runtime.openFiles(FILES);
    await runtime.close();

    const refused = await failure(opening);
    expect(refused).toBeInstanceOf(SheetSessionError);
    expect((refused as SheetSessionError).code).toBe("session-replaced");
    expect(client.calls.openProject).toHaveLength(1);

    const closedRead = await failure(runtime.read());
    expect((closedRead as SheetSessionError).code).toBe("closed");

    const reopened = await runtime.openFiles(FILES);
    expect(reopened.occurrence).toBe("scope-2");
    expect(reopened.revision).toBe("r2");
  });

  it("classifies a lost edit result as unknown and never replays the edit", async () => {
    const { client, runtime, view } = await opened();
    const transport = new Error("The Designer Worker stopped unexpectedly.");
    client.hooks.editText = async () => {
      throw transport;
    };

    const lost = await failure(
      runtime.edit(witnessOf(view), NOTES, { kind: "text", value: "先完成試玩回饋。" }),
    );
    expect(lost).toBeInstanceOf(UnknownOperationOutcomeError);
    expect((lost as UnknownOperationOutcomeError).cause).toBe(transport);
    expect(client.calls.editText).toBe(1);

    const duplicate = await failure(
      runtime.edit(witnessOf(view), NOTES, { kind: "text", value: "重試不得發送" }),
    );
    expect((duplicate as SheetSessionError).code).toBe("not-open");
    expect(client.calls.editText).toBe(1);

    const after = await runtime.read();
    expect(after.revision).toBe(view.revision);
  });

  it("invalidates a failed resident refresh and re-observes without replaying Open", async () => {
    const { client, runtime, view: first } = await opened();
    const oldWitness = witnessOf(first);
    const transport = new Error("resident query failed");
    client.hooks.queryTable = async () => {
      client.hooks.queryTable = undefined;
      throw transport;
    };

    const failed = await failure(runtime.openCanonical(CANONICAL_FILES));
    expect(failed).toBeInstanceOf(OpenedProjectionRecoveryError);
    expect((failed as OpenedProjectionRecoveryError).cause).toBeInstanceOf(UnknownOperationOutcomeError);
    expect(((failed as OpenedProjectionRecoveryError).cause as UnknownOperationOutcomeError).cause).toBe(transport);
    expect(client.calls.openProject).toHaveLength(2);

    const refused = await failure(runtime.edit(oldWitness, IMPACT, { kind: "number", input: "3" }));
    expect((refused as SheetSessionError).code).toBe("not-open");
    expect(client.calls.editNumber).toBe(0);

    const refreshed = await runtime.read();
    expect(refreshed.occurrence).toBe("scope-2");
    expect(refreshed.revision).toBe("r2");
    const stale = await failure(runtime.edit(oldWitness, IMPACT, { kind: "number", input: "4" }));
    expect((stale as SheetSessionError).code).toBe("stale-witness");
    expect(client.calls.editNumber).toBe(0);
    expect(client.calls.openProject).toHaveLength(2);
  });

  it("cannot edit a stale projection after refresh failure until re-observation succeeds", async () => {
    const { client, runtime, view } = await opened();
    const transport = new Error("refresh query failed");
    client.hooks.queryTable = async () => {
      client.hooks.queryTable = undefined;
      throw transport;
    };

    await failure(runtime.read());
    const refused = await failure(runtime.edit(witnessOf(view), IMPACT, { kind: "number", input: "9" }));
    expect((refused as SheetSessionError).code).toBe("not-open");
    expect(client.calls.editNumber).toBe(0);
    const refreshed = await runtime.read();
    expect(refreshed.revision).toBe(view.revision);
    expect(client.calls.editNumber).toBe(0);
  });

  it("re-observes after a closed session loses an open reply without opening twice", async () => {
    const { client, runtime } = await opened();
    await runtime.close();
    const transport = new Error("open reply lost");
    client.hooks.openProject = () => client.openThenLoseReply(transport);

    const failed = await failure(runtime.openFiles(FILES));
    expect(failed).toBeInstanceOf(OpenedProjectionRecoveryError);
    expect((failed as OpenedProjectionRecoveryError).operationOutcome).toBe("unknown");
    const reread = await runtime.read();
    expect(reread.occurrence).toBe("scope-2");
    expect(client.calls.openProject).toHaveLength(2);
  });

  it("leaves recovery when an unknown open installed no resident project", async () => {
    const { client, runtime } = await opened();
    await runtime.close();
    const transport = new Error("open transport failed before installation");
    client.hooks.openProject = async () => {
      throw transport;
    };

    const failedOpen = await failure(runtime.openFiles(FILES));
    expect(failedOpen).toBeInstanceOf(OpenedProjectionRecoveryError);
    expect(client.calls.openProject).toHaveLength(2);

    client.noProjectCode = "no_project_open";
    const observesBeforeRead = client.calls.observeOccurrence;
    const failedRead = await failure(runtime.read());
    expect(failedRead).toBeInstanceOf(NoResidentWorkError);
    expect(client.calls.observeOccurrence).toBe(observesBeforeRead + 1);
    const reopened = await runtime.openFiles(FILES);
    expect(reopened.occurrence).toBe("scope-2");
  });

  it("keeps a closed session closed when pre-dispatch transfer validation fails", async () => {
    const { client, runtime, projectTransferFromFiles } = await opened();
    await runtime.close();
    const validation = new Error("invalid project files");
    projectTransferFromFiles.mockRejectedValueOnce(validation);

    const failed = await failure(runtime.openFiles(FILES));
    expect(failed).toBe(validation);
    expect(failed).not.toBeInstanceOf(OpenedProjectionRecoveryError);
    expect(client.calls.openProject).toHaveLength(1);

    const closed = await failure(runtime.read());
    expect((closed as SheetSessionError).code).toBe("closed");
    const reopened = await runtime.openFiles(FILES);
    expect(reopened.occurrence).toBe("scope-2");
    expect(client.calls.openProject).toHaveLength(2);
  });

  it("retains publication truth while invalidating the old projection after reload failure", async () => {
    const { client, runtime, view } = await opened();
    const transport = new Error("reload query failed");
    let failures = 1;
    client.hooks.queryTable = async (collection) => {
      if (failures > 0) {
        failures -= 1;
        throw transport;
      }
      client.hooks.queryTable = undefined;
      return client.queryTable(collection);
    };

    const failed = await failure(runtime.edit(witnessOf(view), IMPACT, { kind: "number", input: "3" }));
    expect(failed).toHaveProperty("name", "PublishedProjectionRecoveryError");
    expect((failed as { publication: PublicationProjection }).publication.resulting_revision).toBe("r2");
    expect(client.calls.editNumber).toBe(1);

    const refused = await failure(runtime.edit(witnessOf(view), IMPACT, { kind: "number", input: "4" }));
    expect((refused as SheetSessionError).code).toBe("not-open");
    expect(client.calls.editNumber).toBe(1);

    const refreshed = await runtime.read();
    expect(refreshed.revision).toBe("r2");
    expect(client.calls.editNumber).toBe(1);
  });

  it("propagates a known core rejection unchanged", async () => {
    const { client, runtime, view } = await opened();
    const rejection = new FakeDesignerRuntimeError("invalid_value", "r1");
    client.hooks.editNumber = async () => {
      throw rejection;
    };

    const error = await failure(runtime.edit(witnessOf(view), IMPACT, { kind: "number", input: "no" }));
    expect(error).toBe(rejection);
    expect(error).not.toBeInstanceOf(UnknownOperationOutcomeError);
    expect(client.calls.editNumber).toBe(1);
    expect((await runtime.read()).revision).toBe(view.revision);
  });

  it("pins exportCanonical to the witness revision without implicit exports", async () => {
    const { client, runtime, view } = await opened();
    await runtime.read();
    expect(client.calls.exportCanonicalTree).toHaveLength(0);

    const tree = await runtime.exportCanonical(witnessOf(view));
    expect(client.calls.exportCanonicalTree).toEqual(["r1"]);
    expect(tree.revision).toBe("r1");
  });

  it("exports and reopens opaque core bytes only through the revision witness", async () => {
    const { client, runtime, view } = await opened();
    const exported = await runtime.exportOpaque(witnessOf(view));
    expect(client.calls.exportProjectV3).toEqual(["r1"]);
    expect(client.calls.exportProject).toEqual([]);
    expect(Array.from(new Uint8Array(exported.bytes))).toEqual([3, 19]);
    new Uint8Array(exported.bytes)[0] = 0;
    // Reopen the same v3 bytes the runtime just handed out, not an unrelated
    // legacy fixture, so the round trip covers the actual writer's output.
    const roundTrip = await runtime.exportOpaque(witnessOf(view));
    const reopened = await runtime.openOpaque(roundTrip.bytes);
    expect(reopened.occurrence).toBe("scope-2");
    expect(client.calls.openProject).toHaveLength(2);
    expect(Array.from(new Uint8Array(client.calls.openProject[1]))).toEqual([3, 19]);
  });

  it("prefers full-fidelity spreadsheet inspection on cloned bytes without replacing resident work", async () => {
    const { client, runtime, view } = await opened();
    const bytes = new Uint8Array([7, 8, 9]).buffer;
    const options = { delimiter: ",", header: true };
    const preview = { sheets: [], ledger: [] };
    const inspect = vi.fn(async (_bytes: ArrayBuffer, _format: string, _options: typeof options, _profile: string) => preview);
    Object.assign(client, { inspectSpreadsheet: inspect });

    await expect(runtime.inspectSpreadsheet(bytes, "xlsx", options)).resolves.toBe(preview);
    expect(inspect).toHaveBeenCalledExactlyOnceWith(expect.any(ArrayBuffer), "xlsx", options);
    const inspectedBytes = inspect.mock.calls[0]![0];
    expect(inspectedBytes).not.toBe(bytes);
    expect(new Uint8Array(inspectedBytes)).toEqual(new Uint8Array(bytes));
    expect(await runtime.read()).toEqual(view);
  });

  it.each([
    { layout: { hidden_rows: [0] }, workingSize: false },
    { layout: { hidden_columns: [0] }, workingSize: true },
  ])("passes through XLSX visibility: $layout", async ({ layout, workingSize }) => {
    const { client, runtime, view } = await opened();
    const inspect = vi.fn(async (_bytes: ArrayBuffer, _format: string, _options: unknown, profile?: string) => {
      if (workingSize && !profile) throw new FakeDesignerRuntimeError("capacity_exceeded", client.currentRevision);
      return { sheets: [{ name: "Sheet1", has_header: true, layout, columns: [{ name: "Status", width: null }], rows: [[]] }], ledger: [] };
    });
    Object.assign(client, { inspectSpreadsheet: inspect });

    await expect(runtime.inspectSpreadsheet(new ArrayBuffer(4), "xlsx", { delimiter: ",", header: true }))
      .resolves.toMatchObject({ sheets: [{ layout }] });
    expect(await runtime.read()).toEqual(view);
  });

  it.each([
    { width: 12 }, { number_format: "0.00" }, { bold: true }, { fill: "#ff0000" },
    { wrap: true }, { border: true }, { alignment: "right" },
  ])("retains the capacity refusal when working-size would drop %j", async presentation => {
    const { client, runtime, view } = await opened();
    const refusal = new FakeDesignerRuntimeError("capacity_exceeded", client.currentRevision);
    const source = { sheets: [{ columns: [{ width: null, ...("width" in presentation ? presentation : {}) }],
      rows: [[{ style: { number_format: null, bold: false, fill: null, wrap: false, border: false, alignment: null,
        ...(!("width" in presentation) ? presentation : {}) } }]] }], ledger: [] };
    const inspect = vi.fn(async (_bytes: ArrayBuffer, _format: string, _options: unknown, profile?: string) => {
      if (!profile) throw refusal;
      return source;
    });
    const fallback = vi.fn();
    Object.assign(client, { inspectSpreadsheet: inspect, importSpreadsheet: async () => { throw refusal; },
      importSpreadsheetWorkingSize: fallback });
    const args = [new ArrayBuffer(4), "xlsx", { delimiter: ",", header: true }] as const;
    await expect(runtime.inspectSpreadsheet(...args)).rejects.toBe(refusal);
    await expect(runtime.importSpreadsheet(...args, { column_types: [], extra_columns: [] })).rejects.toBe(refusal);
    expect(fallback).not.toHaveBeenCalled();
    expect(await runtime.read()).toEqual(view);
  });

  it.each(["header_style_not_preserved", "checkbox_presentation", "other_style_not_preserved"])(
    "retains the original capacity refusal for ledger-only presentation loss: %s", async code => {
      const { client, runtime, view } = await opened();
      const refusal = new FakeDesignerRuntimeError("capacity_exceeded", client.currentRevision);
      const source = { sheets: [], ledger: [{ category: "lossy_on_export", code,
        location: "source", message: "Source presentation remains source-only", blocking: false }] };
      const inspect = vi.fn(async (_bytes: ArrayBuffer, _format: string, _options: unknown, profile?: string) => {
        if (!profile) throw refusal;
        return source;
      });
      const fallback = vi.fn();
      Object.assign(client, { inspectSpreadsheet: inspect, importSpreadsheet: async () => { throw refusal; },
        importSpreadsheetWorkingSize: fallback });
      const args = [new ArrayBuffer(4), "xlsx", { delimiter: ",", header: true }] as const;
      await expect(runtime.inspectSpreadsheet(...args)).rejects.toBe(refusal);
      await expect(runtime.importSpreadsheet(...args, { column_types: [], extra_columns: [] })).rejects.toBe(refusal);
      expect(fallback).not.toHaveBeenCalled();
      expect(await runtime.read()).toEqual(view);
    });

  it.each(["lost", "refused", "capacity"].flatMap(reply =>
    ["inspect", "import"].map(entry => ({ reply, entry })),
  ))("preserves resident work when $entry working-size inspection is $reply", async ({ reply, entry }) => {
    const { client, runtime, view } = await opened();
    const refusal = new FakeDesignerRuntimeError("capacity_exceeded", client.currentRevision);
    const inspectionError = reply === "lost" ? new Error("lost inspection reply")
      : new FakeDesignerRuntimeError(reply === "capacity" ? "capacity_exceeded" : "invalid_project", client.currentRevision);
    const inspect = vi.fn(async (_bytes: ArrayBuffer, _format: string, _options: unknown, profile?: string) => {
      if (!profile) throw refusal;
      throw inspectionError;
    });
    const fallback = vi.fn();
    Object.assign(client, {
      importSpreadsheet: async () => { throw refusal; },
      inspectSpreadsheet: inspect,
      importSpreadsheetWorkingSize: fallback,
    });

    const args = [new ArrayBuffer(4), "xlsx", { delimiter: ",", header: true }] as const;
    const result = entry === "inspect" ? runtime.inspectSpreadsheet(...args)
      : runtime.importSpreadsheet(...args, { column_types: [], extra_columns: [] });
    if (reply === "lost") {
      await expect(result).rejects.toMatchObject({
        message: "Spreadsheet inspection is unavailable. Please try again.",
        cause: expect.any(UnknownOperationOutcomeError),
      });
    } else {
      await expect(result).rejects.toBe(inspectionError);
    }
    expect(inspect).toHaveBeenCalledTimes(entry === "inspect" ? 2 : 1);
    expect(inspect).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), "xlsx",
      { delimiter: ",", header: true }, "working_size");
    expect(fallback).not.toHaveBeenCalled();
    await expect(runtime.exportOpaque(witnessOf(view))).resolves.toMatchObject({ revision: view.revision });
    expect(await runtime.read()).toEqual(view);
  });

  it("uses working-size inspection only after a typed capacity refusal", async () => {
    const { client, runtime } = await opened();
    const source = { sheets: [], ledger: [{ category: "lossy_on_export", code: "style_profile",
      location: "xl/styles.xml", message: "Basic styles retained; font family remains source-only", blocking: false }] };
    const refusal = new FakeDesignerRuntimeError("capacity_exceeded", client.currentRevision);
    const inspect = vi.fn(async (_bytes: ArrayBuffer, _format: string, _options: unknown, profile?: string) => {
      if (!profile) throw refusal;
      return source;
    });
    Object.assign(client, { inspectSpreadsheet: inspect });
    await expect(runtime.inspectSpreadsheet(new ArrayBuffer(4), "csv", { delimiter: ",", header: true })).resolves.toBe(source);
    expect(inspect.mock.calls.map(call => call[3])).toEqual([undefined, "working_size"]);
    const invalid = new FakeDesignerRuntimeError("invalid_project", client.currentRevision);
    inspect.mockRejectedValue(invalid);
    inspect.mockClear();
    await expect(runtime.inspectSpreadsheet(new ArrayBuffer(4), "csv", { delimiter: ",", header: true })).rejects.toBe(invalid);
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it("canonical imported reopen forwards metadata and preserves Work's collection order", async () => {
    const { client, runtime } = await opened();
    const metadata = { version: 1 as const, sheets: [] };
    const other = { ...COLLECTION, id: "other", key: "other", display_name: "Other" };
    const open = client.openImportedProjectWorkingSize.bind(client);
    vi.spyOn(client, "openImportedProjectWorkingSize").mockImplementation(async (bytes, md) => {
      const result = await open(bytes, md);
      client.hooks.bootstrap = async () => ({ ...result.bootstrap, collections: [other, COLLECTION] });
      return result;
    });
    const next = await runtime.openCanonical(CANONICAL_FILES, metadata);
    expect(client.calls.inspectImportedProjectWorkingSize).toHaveLength(1);
    expect(client.calls.openImportedProjectWorkingSize).toHaveLength(1);
    const inspected = client.calls.inspectImportedProjectWorkingSize[0]!;
    const importedOpen = client.calls.openImportedProjectWorkingSize[0]!;
    expect(inspected.metadata).toBe(metadata);
    expect(importedOpen.metadata).toBe(metadata);
    expect(inspected.bytes).not.toBe(importedOpen.bytes);
    expect(new Uint8Array(inspected.bytes)).toEqual(new Uint8Array(importedOpen.bytes));
    expect(next.collections).toEqual([other, COLLECTION]);
    client.hooks.inspectImportedProjectWorkingSize = async () => { throw new FakeDesignerRuntimeError("invalid_value", client.currentRevision); };
    await expect(runtime.openCanonical(CANONICAL_FILES, metadata)).rejects.toBeInstanceOf(FakeDesignerRuntimeError);
    expect(client.calls.openImportedProjectWorkingSize).toHaveLength(1);
  });

  it("validates a retained imported-source attachment before reopening opaque bytes", async () => {
    const { client, runtime, view } = await opened();
    const bytes = new Uint8Array([7, 8, 9]).buffer;
    const metadata = { version: 1 as const, sheets: [] };

    const reopened = await runtime.openOpaque(bytes, metadata);
    expect(reopened.occurrence).toBe("scope-2");
    expect(client.calls.inspectImportedProjectWorkingSize).toHaveLength(1);
    expect(client.calls.inspectImportedProjectWorkingSize[0].metadata).toBe(metadata);
    expect(client.calls.inspectImportedProjectWorkingSize[0].bytes).not.toBe(bytes);
    expect(client.calls.openImportedProjectWorkingSize).toHaveLength(1);
    expect(client.calls.openImportedProjectWorkingSize[0].metadata).toBe(metadata);
    expect(client.calls.openImportedProjectWorkingSize[0].bytes).not.toBe(bytes);
    expect(Array.from(new Uint8Array(client.calls.openImportedProjectWorkingSize[0].bytes))).toEqual([7, 8, 9]);
    expect(client.calls.openProject).toHaveLength(2);

    client.hooks.inspectImportedProjectWorkingSize = async () => {
      throw new FakeDesignerRuntimeError("invalid_value", "r2");
    };
    const rejection = await failure(runtime.openOpaque(bytes, metadata));
    expect(rejection).toBeInstanceOf(FakeDesignerRuntimeError);
    expect(client.calls.openImportedProjectWorkingSize).toHaveLength(1);
    expect(client.calls.openProject).toHaveLength(2);
    expect((await runtime.read()).revision).toBe(reopened.revision);
    expect(view.occurrence).toBe("scope-1");
  });

  it("resolves visible bindings to stable core IDs and clears the old witness after publication", async () => {
    const { client, runtime, view } = await opened();
    const result = await runtime.createKeyedGroupedSum(witnessOf(view), {
      ordersCollection: "tasks",
      orderLookupKeyField: "notes",
      orderQuantityField: "impact",
      productsCollection: "tasks",
      productKeyField: "notes",
      productCategoryField: "notes",
      productPriceField: "impact",
    });
    expect(result.groups).toEqual([{ category: "PEN", value: 800 }]);
    expect(result.revision).toBe("r2");
    expect(client.calls.createKeyedGroupedSum).toHaveLength(1);
    expect(client.calls.createKeyedGroupedSum[0]).toMatchObject({
      orders_schema: "col-1",
      order_lookup_key_field: "f2",
      order_quantity_field: "f1",
      products_schema: "col-1",
      product_key_field: "f2",
      product_category_field: "f2",
      product_price_field: "f1",
    });
    await expect(runtime.queryKeyedGroupedSum(witnessOf(view), result.definitionId)).rejects.toMatchObject({ code: "stale-witness" });
    const refreshed = await runtime.read();
    await expect(runtime.queryKeyedGroupedSum(witnessOf(refreshed), result.definitionId)).resolves.toMatchObject({ revision: "r2" });
  });

  it.each([
    {
      label: "selected table",
      definitions: [catalogTable("tasks", [
        { id: "f1", key: "impact", display_name: "impact", field_type: "number", required: true },
        { id: "f2", key: "notes", display_name: "notes", field_type: "text", required: true },
        { id: "f3", key: "when", display_name: "when", field_type: "date", required: true },
      ])],
    },
    {
      label: "unrelated third table",
      definitions: [
        catalogTable("tasks", [
          { id: "f1", key: "impact", display_name: "impact", field_type: "number", required: true },
          { id: "f2", key: "notes", display_name: "notes", field_type: "text", required: true },
        ]),
        catalogTable("inventory", [{ id: "f3", key: "received", display_name: "received", field_type: "date", required: true }]),
      ],
    },
    {
      label: "unrelated empty table schema",
      definitions: [
        catalogTable("tasks", [
          { id: "f1", key: "impact", display_name: "impact", field_type: "number", required: true },
          { id: "f2", key: "notes", display_name: "notes", field_type: "text", required: true },
        ]),
        catalogTable("inventory", [{ id: "f3", key: "received", display_name: "received", field_type: "date", required: true }]),
      ],
    },
  ])("refuses Date schemas in the $label before producer Create", async ({ definitions }) => {
    const { client, runtime, view } = await opened();
    const bootstrapBefore = client.calls.bootstrap;
    const windowsBefore = client.calls.queryTableWindowCollections.length;
    installCatalog(client, definitions);
    const error = await failure(runtime.createKeyedGroupedSum(witnessOf(view), {
      ordersCollection: "tasks",
      orderLookupKeyField: "notes",
      orderQuantityField: "impact",
      productsCollection: "tasks",
      productKeyField: "notes",
      productCategoryField: "notes",
      productPriceField: "impact",
    }));
    expect((error as Error).message).toBe(DATE_SUMMARY_UNSUPPORTED_MESSAGE);
    expect(client.calls.bootstrap).toBe(bootstrapBefore + 1);
    expect(client.calls.queryTableWindowCollections.slice(windowsBefore)).toEqual(definitions.map(({ collection }) => collection.key));
    expect(client.calls.createKeyedGroupedSum).toHaveLength(0);
    expect((await runtime.read()).revision).toBe(view.revision);
  });

  it("reads no rows to resolve the bindings of a table of any size", async () => {
    const { client, runtime, view } = await opened();
    const queryTableBefore = client.calls.queryTable.length;

    await runtime.listKeyedGroupedSumBindings(witnessOf(view));

    expect(client.calls.queryTable).toHaveLength(queryTableBefore);
    expect(client.calls.queryTableWindow.at(-1)).toEqual({ revision: view.revision, start: 0, count: 0 });
  });

  it("refuses a catalog reply that names a different table", async () => {
    const { client, runtime, view } = await opened();
    client.hooks.queryTableWindow = async (revision, _collection, start) => ({
      cell_styling: view.table.cell_styling,
      revision,
      collection: { ...view.table.collection, key: "other" },
      columns: view.table.columns,
      columns_revision: "c1",
      total_rows: 0,
      unfiltered_rows: 0,
      start,
      rows: [],
    });

    await expect(runtime.listKeyedGroupedSumBindings(witnessOf(view))).rejects.toMatchObject({ code: "incoherent-reply" });
  });

  it("preserves reference as a non-Date type and still creates the requested summary", async () => {
    const { client, runtime, view } = await opened();
    const windowsBefore = client.calls.queryTableWindowCollections.length;
    installCatalog(client, [catalogTable("tasks", [
      { id: "f1", key: "impact", display_name: "impact", field_type: "number", required: true },
      { id: "f2", key: "notes", display_name: "notes", field_type: "reference", required: true },
    ])]);
    await runtime.createKeyedGroupedSum(witnessOf(view), {
      ordersCollection: "tasks",
      orderLookupKeyField: "notes",
      orderQuantityField: "impact",
      productsCollection: "tasks",
      productKeyField: "notes",
      productCategoryField: "notes",
      productPriceField: "impact",
    });
    expect(client.calls.queryTableWindowCollections.slice(windowsBefore)).toEqual(["tasks", "tasks"]);
    expect(client.calls.createKeyedGroupedSum).toHaveLength(1);
  });

  it.each([
    {
      label: "stale invocation witness",
      run: async (runtime: ReturnType<typeof createSheetRuntime>, view: WorkbookView) =>
        runtime.createKeyedGroupedSum({ ...witnessOf(view), revision: "stale" }, {
          ordersCollection: "tasks", orderLookupKeyField: "notes", orderQuantityField: "impact",
          productsCollection: "tasks", productKeyField: "notes", productCategoryField: "notes", productPriceField: "impact",
        }),
      install: (_client: FakeClient) => {},
      expectedCatalogCalls: 0,
      expectedTables: [],
    },
    {
      label: "stale bootstrap reply",
      run: async (runtime: ReturnType<typeof createSheetRuntime>, view: WorkbookView) =>
        runtime.createKeyedGroupedSum(witnessOf(view), {
          ordersCollection: "tasks", orderLookupKeyField: "notes", orderQuantityField: "impact",
          productsCollection: "tasks", productKeyField: "notes", productCategoryField: "notes", productPriceField: "impact",
        }),
      install: (client: FakeClient) => {
        client.hooks.bootstrap = async () => ({ title: TITLE, revision: "stale", default_collection: "tasks", collections: [COLLECTION] });
      },
      expectedCatalogCalls: 1,
      expectedTables: [],
    },
    {
      label: "stale table reply",
      run: async (runtime: ReturnType<typeof createSheetRuntime>, view: WorkbookView) =>
        runtime.createKeyedGroupedSum(witnessOf(view), {
          ordersCollection: "tasks", orderLookupKeyField: "notes", orderQuantityField: "impact",
          productsCollection: "tasks", productKeyField: "notes", productCategoryField: "notes", productPriceField: "impact",
        }),
      install: (client: FakeClient) => {
        client.hooks.queryTableWindow = async (_revision, _collection, start) => ({
          cell_styling: CELL_STYLING,
          revision: "stale", collection: COLLECTION, columns_revision: "c1", total_rows: 0, unfiltered_rows: 0, start,
          columns: [
            { id: "f1", key: "impact", display_name: "impact", field_type: "number", required: true },
            { id: "f2", key: "notes", display_name: "notes", field_type: "text", required: true },
          ],
          rows: [],
        });
      },
      expectedCatalogCalls: 1,
      expectedTables: ["tasks"],
    },
    {
      label: "unavailable unrelated table read",
      run: async (runtime: ReturnType<typeof createSheetRuntime>, view: WorkbookView) =>
        runtime.createKeyedGroupedSum(witnessOf(view), {
          ordersCollection: "tasks", orderLookupKeyField: "notes", orderQuantityField: "impact",
          productsCollection: "tasks", productKeyField: "notes", productCategoryField: "notes", productPriceField: "impact",
        }),
      install: (client: FakeClient) => {
        client.hooks.bootstrap = async () => ({ title: TITLE, revision: "r1", default_collection: "tasks", collections: [
          COLLECTION, { id: "col-2", key: "inventory", display_name: "inventory", headerless: false, data_start_row: 2, entity_count: 0 },
        ] });
        client.hooks.queryTableWindow = async (_revision, key, start) => {
          if (key === "inventory") throw new Error("unavailable table");
          return { cell_styling: CELL_STYLING, revision: "r1", collection: COLLECTION, columns_revision: "c1", total_rows: 0, unfiltered_rows: 0, start, columns: [
            { id: "f1", key: "impact", display_name: "impact", field_type: "number", required: true },
            { id: "f2", key: "notes", display_name: "notes", field_type: "text", required: true },
          ], rows: [] };
        };
      },
      expectedCatalogCalls: 1,
      expectedTables: ["tasks", "inventory"],
    },
  ])("fails closed on $label before producer Create", async ({ run, install, expectedCatalogCalls, expectedTables }) => {
    const { client, runtime, view } = await opened();
    const bootstrapBefore = client.calls.bootstrap;
    const windowsBefore = client.calls.queryTableWindowCollections.length;
    install(client);
    const error = await failure(run(runtime, view));
    expect(error).toBeInstanceOf(Error);
    expect(client.calls.bootstrap).toBe(bootstrapBefore + expectedCatalogCalls);
    expect(client.calls.queryTableWindowCollections.slice(windowsBefore)).toEqual(expectedTables);
    expect(client.calls.createKeyedGroupedSum).toHaveLength(0);
    expect(client.currentRevision).toBe(view.revision);
    client.hooks.bootstrap = undefined;
    client.hooks.queryTableWindow = undefined;
    const reread = await runtime.read();
    expect(reread.occurrence).toBe(view.occurrence);
    expect(reread.revision).toBe(view.revision);
  });

  it("serializes operations so a stale second edit is refused before dispatch", async () => {
    const { client, runtime, view } = await opened();
    const [first, second] = await Promise.allSettled([
      runtime.edit(witnessOf(view), IMPACT, { kind: "number", input: "3" }),
      runtime.edit(witnessOf(view), NOTES, { kind: "text", value: "later" }),
    ]);

    expect(first.status).toBe("fulfilled");
    expect((first as PromiseFulfilledResult<WorkbookView>).value.revision).toBe("r2");
    expect(second.status).toBe("rejected");
    const reason = (second as PromiseRejectedResult).reason as SheetSessionError;
    expect(reason).toBeInstanceOf(SheetSessionError);
    expect(reason.code).toBe("stale-witness");
    expect(client.calls.editNumber).toBe(1);
    expect(client.calls.editText).toBe(0);
  });

  it("reads bounded fields under the witness revision and refuses after close", async () => {
    const { client, runtime, view } = await opened();
    const batch = await runtime.readFields(witnessOf(view), [IMPACT, NOTES]);
    expect(client.calls.queryFields).toEqual([{ revision: "r1", targets: [IMPACT, NOTES] }]);
    expect(batch.revision).toBe("r1");
    expect(batch.fields).toHaveLength(2);

    await runtime.close();
    await runtime.close();
    expect(client.calls.closeProject).toBe(1);
    const closedRead = await failure(runtime.read());
    expect((closedRead as SheetSessionError).code).toBe("closed");
  });

  it("refuses to explain a stale revision without dispatching or retrying", async () => {
    const client = Object.assign(new FakeClient(), { explainField: vi.fn() });
    const { runtime, view } = await opened(client);
    const edit = runtime.edit(witnessOf(view), IMPACT, { kind: "number", input: "3" });
    const stale = failure(runtime.explainField(witnessOf(view), IMPACT));
    const live = await edit;

    expect(await stale).toMatchObject({ code: "stale-witness" });
    expect(client.explainField).not.toHaveBeenCalled();

    const explanation = { revision: live.revision, target: IMPACT };
    client.explainField.mockResolvedValueOnce(explanation);
    expect(await runtime.explainField(witnessOf(live), IMPACT)).toBe(explanation);
    expect(client.explainField).toHaveBeenCalledExactlyOnceWith(live.revision, IMPACT);
  });
});

describe("Work file adapter admission and export", () => {
  it.each(["folder", "canonical", "opaque", "recovery"])("writes %s-origin opaque saves through the explicit v3 export only", async (entry) => {
    const client = new FakeClient();
    const { kit, preflightCanonicalProjectEntries } = makeKit(client);
    preflightCanonicalProjectEntries.mockImplementation(() => {});
    const runtime = createSheetRuntime(async () => kit);
    let view;
    if (entry === "canonical") view = await runtime.openCanonical(CANONICAL_FILES);
    else if (entry === "opaque") view = await runtime.openOpaque(new ArrayBuffer(4));
    else {
      if (entry === "recovery") client.hooks.queryTable = async () => {
        client.hooks.queryTable = undefined;
        throw new Error("lost first projection");
      };
      if (entry === "recovery") {
        await expect(runtime.openFiles(FILES)).rejects.toBeInstanceOf(OpenedProjectionRecoveryError);
        view = await runtime.read();
      } else view = await runtime.openFiles(FILES);
    }
    expect(view.requiresPortableSave).toBeUndefined(); // No frontend origin inference.
    expect(Array.from(new Uint8Array((await runtime.exportOpaque(view)).bytes))).toEqual([3, 19]);
    expect(client.calls.exportProjectV3).toEqual([view.revision]);
    expect(client.calls.exportProject).toEqual([]); // No legacy v1/v2 selector dispatch.
    const edited = await runtime.edit(await runtime.read(), IMPACT, { kind: "number", input: "4" });
    await runtime.exportOpaque(edited);
    expect(client.calls.exportProjectV3).toEqual([view.revision, edited.revision]);
    expect(client.calls.exportProject).toEqual([]);
    expect((await runtime.read()).requiresPortableSave).toBeUndefined();
    await runtime.close();
  });

  it("reports Work's v3 profile refusal instead of trying a legacy writer", async () => {
    const { runtime, client, view } = await opened();
    const refusal = new FakeDesignerRuntimeError("unsupported_project", view.revision);
    const explicit = vi.spyOn(client, "exportProjectV3").mockRejectedValueOnce(refusal);
    await expect(runtime.exportOpaque(witnessOf(view))).rejects.toBe(refusal);
    expect(explicit).toHaveBeenCalledExactlyOnceWith(view.revision);
    expect(client.calls.exportProject).toEqual([]);
  });

  it.each(["stale_revision", "resource_limit", "invalid_project"])("propagates the v3 export refusal %s without retrying or inferring another writer", async (code) => {
    const { runtime, client, view } = await opened();
    const refusal = new FakeDesignerRuntimeError(code, view.revision);
    const explicit = vi.spyOn(client, "exportProjectV3").mockRejectedValue(refusal);
    await expect(runtime.exportOpaque(view)).rejects.toBe(refusal);
    expect(explicit).toHaveBeenCalledExactlyOnceWith(view.revision);
    expect(client.calls.exportProject).toEqual([]);
    expect((await runtime.read()).requiresPortableSave).toBeUndefined();
  });

  it("rejects a mismatched v3 export revision and retains the resident work", async () => {
    const { runtime, client, view } = await opened();
    vi.spyOn(client, "exportProjectV3").mockResolvedValue({ revision: "other", bytes: new ArrayBuffer(4) });
    await expect(runtime.exportOpaque(view)).rejects.toMatchObject({ code: "incoherent-reply" });
    expect(await runtime.read()).toEqual(view);
  });

  it.each([false, true])("keeps an acknowledged import known after projection loss (after reopen=%s)", async afterReopen => {
    const { runtime, client } = await opened();
    Object.assign(client, { importSpreadsheet: async () => ({
      opened: await client.openProject(new ArrayBuffer(4)), metadata: { version: 1, sheets: [] }, ledger: [],
    }) });
    const query = vi.spyOn(client, "queryTable");
    // The first read confirms import; the second observes the acknowledged reopen.
    const original = FakeClient.prototype.queryTable.bind(client);
    if (afterReopen) query.mockImplementationOnce(original);
    query.mockRejectedValue(new Error("lost import projection reply"));
    const error = await failure(runtime.importSpreadsheet(new ArrayBuffer(4), "csv", { delimiter: ",", header: true },
      { column_types: [], extra_columns: [] }));
    expect(error).toBeInstanceOf(OpenedProjectionRecoveryError);
    expect(error).toMatchObject({ operationOutcome: "opened" });
    expect(client.calls.exportProjectV3).toHaveLength(afterReopen ? 1 : 0);
    expect(client.calls.openImportedProjectWorkingSize).toHaveLength(afterReopen ? 1 : 0);
  });

  it.each([false, true])("retains import recovery when the working-size reopen fails (unknown=%s)", async unknown => {
    const { runtime, client } = await opened();
    const cause = unknown ? new Error("lost reopen acknowledgement") : new FakeDesignerRuntimeError("unsupported_project", client.currentRevision);
    Object.assign(client, { importSpreadsheet: async () => ({
      opened: await client.openProject(new ArrayBuffer(4)), metadata: { version: 1, sheets: [] }, ledger: [],
    }) });
    vi.spyOn(client, "openImportedProjectWorkingSize").mockRejectedValueOnce(cause);
    const error = await failure(runtime.importSpreadsheet(new ArrayBuffer(4), "csv", { delimiter: ",", header: true },
      { column_types: [], extra_columns: [] }));
    expect(error).toBeInstanceOf(OpenedProjectionRecoveryError);
    expect(error).toMatchObject({ operationOutcome: unknown ? "unknown" : "opened" });
    expect(client.calls.exportProjectV3).toHaveLength(1);
  });

  it.each(["close", "replacement", "import"])("clears work-file origin at %s after a lost replacement reply", async (boundary) => {
    const { runtime, client } = await opened();
    Object.assign(client, {
      verifyPortableRo: async () => {},
      openPortableRo: (bytes: ArrayBuffer) => client.openProject(bytes),
    });
    expect((await runtime.openWorkFile(new ArrayBuffer(4))).openedFromWorkFile).toBe(true);
    if (boundary === "close") {
      await runtime.close();
      client.hooks.newTable = () => client.openThenLoseReply(new Error("lost acknowledgement"));
      await expect(runtime.newTable("Ordinary", [{ name: "A", field_type: "text" }])).rejects.toBeInstanceOf(OpenedProjectionRecoveryError);
    } else if (boundary === "import") {
      Object.assign(client, { importSpreadsheet: () => client.openThenLoseReply(new Error("lost acknowledgement")) });
      await expect(runtime.importSpreadsheet(new ArrayBuffer(4), "csv", { delimiter: ",", header: true }, { column_types: [], extra_columns: [] })).rejects.toBeInstanceOf(OpenedProjectionRecoveryError);
    } else {
      client.hooks.openProject = () => client.openThenLoseReply(new Error("lost acknowledgement"));
      await expect(runtime.openCanonical(CANONICAL_FILES)).rejects.toBeInstanceOf(OpenedProjectionRecoveryError);
    }
    expect((await runtime.read()).openedFromWorkFile).toBeUndefined();
  });

  it.each(["open", "import"])("preserves work-file origin after a trusted %s refusal", async (operation) => {
    const { runtime, client } = await opened();
    Object.assign(client, {
      verifyPortableRo: async () => {},
      openPortableRo: (bytes: ArrayBuffer) => client.openProject(bytes),
    });
    const original = await runtime.openWorkFile(new ArrayBuffer(4));
    const rejection = new FakeDesignerRuntimeError("invalid_project", client.currentRevision);
    if (operation === "open") {
      client.hooks.openProject = async () => { throw rejection; };
      await expect(runtime.openOpaque(new ArrayBuffer(0))).rejects.toBe(rejection);
    } else {
      Object.assign(client, { importSpreadsheet: vi.fn(async () => { throw rejection; }) });
      await expect(runtime.importSpreadsheet(new ArrayBuffer(0), "csv", { delimiter: ",", header: true }, { column_types: [], extra_columns: [] })).rejects.toBe(rejection);
    }
    const retained = await runtime.read();
    expect(retained).toEqual(original);
    expect(retained.openedFromWorkFile).toBe(true);
    const edited = await runtime.edit(retained, IMPACT, { kind: "number", input: "4" });
    expect(edited.occurrence).toBe(original.occurrence);
    expect(edited.openedFromWorkFile).toBe(true);
  });

  it("refuses oversized buffers before cloning or dispatch and preserves open work", async () => {
    const { runtime, client, view } = await opened();
    const verify = vi.fn(async () => {});
    const open = vi.fn(async (bytes: ArrayBuffer) => client.openProject(bytes));
    Object.assign(client, { verifyPortableRo: verify, openPortableRo: open });
    const bytes = new ArrayBuffer(WORK_FILE_MAX_BYTES + 1);
    const clone = vi.spyOn(bytes, "slice");
    await expect(runtime.openWorkFile(bytes)).rejects.toThrow(/resource_limit/);
    expect(clone).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(await runtime.read()).toEqual(view);
  });

  it("allows exact-limit buffers to reach Work verification and admission", async () => {
    const { runtime, client } = await opened();
    const verify = vi.fn(async (_bytes: ArrayBuffer) => {});
    const open = vi.fn(async (bytes: ArrayBuffer) => client.openProject(bytes));
    Object.assign(client, { verifyPortableRo: verify, openPortableRo: open });
    const bytes = new ArrayBuffer(WORK_FILE_MAX_BYTES);
    const admitted = await runtime.openWorkFile(bytes);
    expect(admitted.openedFromWorkFile).toBe(true);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify.mock.calls[0]?.[0].byteLength).toBe(WORK_FILE_MAX_BYTES);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0]?.[0].byteLength).toBe(WORK_FILE_MAX_BYTES);
  });

  it("verifies before replacement and keeps session origin through reads and edits", async () => {
    const client = new FakeClient();
    const order: string[] = [];
    const verify = vi.fn(async (_bytes: ArrayBuffer) => { order.push("verify"); });
    const open = vi.fn(async (bytes: ArrayBuffer) => { order.push("open"); return client.openProject(bytes); });
    const exportFile = vi.fn(async (revision: string) => ({ revision, bytes: new Uint8Array([80, 75, 3, 4]).buffer }));
    Object.assign(client, { verifyPortableRo: verify, openPortableRo: open, exportPortableRo: exportFile });
    const { kit } = makeKit(client);
    const runtime = createSheetRuntime(async () => kit);
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    const admitted = await runtime.openWorkFile(bytes);
    expect(order).toEqual(["verify", "open"]);
    expect(admitted.openedFromWorkFile).toBe(true);
    expect(verify.mock.calls[0]?.[0]).not.toBe(bytes);
    const edited = await runtime.edit(admitted, IMPACT, { kind: "number", input: "4" });
    expect(edited.openedFromWorkFile).toBe(true);
    const snapshot = await runtime.exportWorkFile(edited);
    expect(exportFile).toHaveBeenCalledWith(edited.revision);
    expect(new Uint8Array(snapshot.bytes)).toEqual(new Uint8Array([80, 75, 3, 4]));
    expect((await runtime.read()).openedFromWorkFile).toBe(true);
    await expect(runtime.exportWorkFile(admitted)).rejects.toMatchObject({ code: "stale-witness" });
    expect(exportFile).toHaveBeenCalledTimes(1);
    expect((await runtime.openCanonical(CANONICAL_FILES)).openedFromWorkFile).toBeUndefined();
  });

  it("keeps open work and its origin on known verification/open refusals", async () => {
    const { runtime, client, view } = await opened();
    const open = vi.fn(async () => { throw new FakeDesignerRuntimeError("constrained work is unavailable", client.currentRevision); });
    const verify = vi.fn(async (): Promise<void> => { throw new FakeDesignerRuntimeError("over the capacity limit", client.currentRevision); });
    Object.assign(client, { verifyPortableRo: verify, openPortableRo: open });
    await expect(runtime.openWorkFile(new ArrayBuffer(4))).rejects.toThrow(/capacity limit/);
    expect(open).not.toHaveBeenCalled();
    expect(await runtime.read()).toEqual(view);
    verify.mockImplementation(async () => {});
    await expect(runtime.openWorkFile(new ArrayBuffer(4))).rejects.toThrow(/constrained/);
    expect(await runtime.read()).toEqual(view);
  });

  it("rejects a mismatched export revision and retains the resident work", async () => {
    const { runtime, client, view } = await opened();
    Object.assign(client, { exportPortableRo: vi.fn(async () => ({ revision: "other", bytes: new ArrayBuffer(1) })) });
    await expect(runtime.exportWorkFile(view)).rejects.toMatchObject({ code: "incoherent-reply" });
    expect(await runtime.read()).toEqual(view);
  });
});

it("does not verify or open a work file after Close invalidates pending kit startup", async () => {
  const client = new FakeClient();
  const verify = vi.fn(async () => {});
  const open = vi.fn(async (bytes: ArrayBuffer) => client.openProject(bytes));
  Object.assign(client, { verifyPortableRo: verify, openPortableRo: open });
  const gate = deferred<CoreKit>();
  const runtime = createSheetRuntime(() => gate.promise);
  const opening = runtime.openWorkFile(new ArrayBuffer(4));
  const refused = expect(opening).rejects.toMatchObject({ code: "session-replaced" });
  await Promise.resolve();
  const closing = runtime.close();
  gate.resolve(makeKit(client).kit);
  await refused;
  await closing;
  expect(verify).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});


describe("native table and row adapter", () => {
  const columns = [{ name: "Amount", field_type: "number" as const }];
  const initializers = [{ field: "f1", input: { kind: "number" as const, input: "" } }];

  it("opens a fresh occurrence and snapshots the declared columns before queueing", async () => {
    const { runtime, client, view } = await opened();
    await runtime.close();
    const inputs = columns.map(column => ({ ...column }));
    const pending = runtime.newTable("Expenses", inputs);
    inputs[0]!.name = "Changed later";
    const next = await pending;
    expect(next.occurrence).not.toBe(view.occurrence);
    expect(client.calls.newTable).toEqual([{ name: "Expenses", columns }]);
    await expect(runtime.edit(witnessOf(view), IMPACT, { kind: "number", input: "5" })).rejects.toMatchObject({ code: "stale-witness" });
  });

  it("refuses resident work before any new-table dispatch", async () => {
    const { runtime, client, view } = await opened();
    await expect(runtime.newTable("Expenses", columns)).rejects.toThrow("Reload");
    expect(client.calls.newTable).toEqual([]);
    expect(await runtime.read()).toEqual(view);
  });

  it("checks the real resident even after a failed Close marked the adapter closed", async () => {
    const { runtime, client } = await opened();
    const closeProject = client.closeProject.bind(client);
    client.closeProject = async () => { throw new Error("lost close"); };
    await expect(runtime.close()).rejects.toBeInstanceOf(UnknownOperationOutcomeError);
    await expect(runtime.newTable("Expenses", columns)).rejects.toThrow("Reload");
    expect(client.calls.newTable).toEqual([]);
    client.closeProject = closeProject;
  });

  it("does not treat an untrusted preflight read as proof of absence", async () => {
    const { runtime, client } = await opened();
    await runtime.close();
    client.hooks.observeOccurrence = async () => { throw new Error("lost preflight"); };
    await expect(runtime.newTable("Expenses", columns)).rejects.toBeInstanceOf(UnknownOperationOutcomeError);
    expect(client.calls.newTable).toEqual([]);
  });

  it("requires recovery for an unknown new-table outcome", async () => {
    const { runtime, client } = await opened();
    await runtime.close();
    client.hooks.newTable = async () => { throw new Error("lost reply"); };
    await expect(runtime.newTable("Expenses", columns)).rejects.toMatchObject({ name: "OpenedProjectionRecoveryError", operationOutcome: "unknown" });
  });

  it("requires recovery after opening with an incoherent projection", async () => {
    const { runtime, client } = await opened();
    await runtime.close();
    client.hooks.bootstrap = async () => ({ title: TITLE, revision: "wrong", default_collection: COLLECTION.key, collections: [COLLECTION] });
    await expect(runtime.newTable("Expenses", columns)).rejects.toMatchObject({ name: "OpenedProjectionRecoveryError", operationOutcome: "opened" });
  });

  it("does not dispatch new table after its queued session was replaced", async () => {
    const client = new FakeClient();
    const gate = deferred<CoreKit>();
    const runtime = createSheetRuntime(() => gate.promise);
    const pending = runtime.newTable("Expenses", columns);
    const refused = expect(pending).rejects.toMatchObject({ code: "session-replaced" });
    await tick();
    const closing = runtime.close();
    gate.resolve(makeKit(client).kit);
    await refused; await closing;
    expect(client.calls.newTable).toEqual([]);
  });

  it("sends one Work command for a counted blank row insert", async () => {
    const { runtime, client, view } = await opened();
    await runtime.insertRow(witnessOf(view), COLLECTION.key, [], "e1", 2);
    expect(client.calls.trackerCommand).toEqual([{
      type: "insert_row", expected_revision: view.revision, collection: COLLECTION.key,
      initializers: [], position: { before: "e1" }, count: 2,
    }]);
  });

  it("snapshots row initializers and removal identities before the serialized dispatch", async () => {
    const { runtime, client, view } = await opened();
    const inputs = [{ field: "f1", input: { kind: "number" as const, input: "" } }];
    const inserted = runtime.insertRow(witnessOf(view), COLLECTION.key, inputs, "e1");
    inputs[0]!.input.input = "0";
    const next = await inserted;
    expect(client.calls.trackerCommand[0]).toMatchObject({ initializers, position: { before: "e1" } });
    const entities = ["e1"];
    const removed = runtime.removeRows(witnessOf(next.view), COLLECTION.key, entities);
    entities[0] = "different-entity";
    await removed;
    expect(client.calls.trackerCommand[1]).toMatchObject({ entities: ["e1"] });
  });

  it("snapshots every column initializer by entity before dispatch", async () => {
    const { runtime, client, view } = await opened();
    const inputs = [{ entity: "e1", input: { kind: "number" as const, input: "4" } }];
    const pending = runtime.addColumn(witnessOf(view), COLLECTION.key, "Extra", "number", inputs);
    inputs[0]!.entity = "other"; inputs[0]!.input.input = "9"; inputs.push(inputs[0]!);
    await pending;
    expect(client.calls.trackerCommand[0]).toMatchObject({ initializers: [{ entity: "e1", input: { kind: "number", input: "4" } }] });
  });

  it("snapshots every paste row before serialized dispatch, including a null append anchor", async () => {
    const { runtime, client, view } = await opened();
    const rows = [["1", "TRUE"], ["2", "FALSE"]];
    const pending = runtime.pasteCells(witnessOf(view), COLLECTION.key, null, "f1", rows);
    rows[0]![0] = "changed"; rows.push(["extra"]);
    await pending;
    expect(client.calls.trackerCommand[0]).toMatchObject({ type: "paste_cells", start_entity: null, rows: [["1", "TRUE"], ["2", "FALSE"]] });
  });

  it("snapshots every edit target and typed input before serialized dispatch", async () => {
    const { runtime, client, view } = await opened();
    const edits = [{ target: { entity: "e1", field: "f1" }, input: { kind: "number" as const, input: "1,300" } }];
    const pending = runtime.editCells(witnessOf(view), edits);
    edits[0]!.target.entity = "other"; edits[0]!.target.field = "other-field";
    edits[0]!.input.input = "9"; edits.push(edits[0]!);
    await pending;
    expect(client.calls.trackerCommand[0]).toEqual({ type: "edit_cells", expected_revision: view.revision,
      edits: [{ target: { entity: "e1", field: "f1" }, input: { kind: "number", input: "1,300" } }] });
  });

  it("dispatches one revision-checked move with stable cell IDs", async () => {
    const { runtime, client, view } = await opened();
    const moves = [{ from: { entity: "e1", field: "f1" }, to: { entity: "e2", field: "f1" } }];
    const pending = runtime.moveCells(witnessOf(view), moves);
    moves[0]!.to.entity = "other";
    const confirmed = await pending;
    expect(client.calls.trackerCommand).toEqual([{
      type: "move_cells", expected_revision: view.revision,
      moves: [{ from: { entity: "e1", field: "f1" }, to: { entity: "e2", field: "f1" } }],
    }]);
    expect(confirmed.view.revision).toBe(confirmed.publication.resulting_revision);
  });

  const edits = [{ target: { entity: "e1", field: "f1" }, input: { kind: "number" as const, input: "1,300" } },
    { target: { entity: "e2", field: "f2" }, input: { kind: "boolean" as const, value: false } }];
  for (const type of ["edit_cells", "insert_row", "paste_cells", "remove_table_rows", "add_column", "set_column_requiredness", "rename_column", "remove_column", "move_column"] as const) {
    const invoke = (runtime: ReturnType<typeof createSheetRuntime>, view: WorkbookView) => type === "insert_row"
      ? runtime.insertRow(witnessOf(view), COLLECTION.key, initializers)
      : type === "edit_cells" ? runtime.editCells(witnessOf(view), edits)
      : type === "paste_cells" ? runtime.pasteCells(witnessOf(view), COLLECTION.key, "e1", "f1", [["", "TRUE"], ["1,300", "10/19/2026"]])
      : type === "add_column" ? runtime.addColumn(witnessOf(view), COLLECTION.key, " New ", "number", [{ entity: "e1", input: { kind: "number", input: "1,300" } }])
      : type === "set_column_requiredness" ? runtime.setColumnRequiredness(witnessOf(view), COLLECTION.key, "f1", false)
      : type === "rename_column" ? runtime.renameColumn(witnessOf(view), COLLECTION.key, "f1", " New ")
      : type === "remove_column" ? runtime.removeColumn(witnessOf(view), COLLECTION.key, "f1")
      : type === "move_column" ? runtime.moveColumn(witnessOf(view), COLLECTION.key, "f1", 1)
      : runtime.removeRows(witnessOf(view), COLLECTION.key, ["e1"]);

    it(`${type}: returns only a coherent publication and passes every explicit input unchanged`, async () => {
      const { runtime, client, view } = await opened();
      const confirmed = await invoke(runtime, view);
      expect(confirmed.publication.base_revision).toBe(view.revision);
      expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
      expect(confirmed.view.occurrence).toBe(view.occurrence);
      expect(confirmed.view.requiresPortableSave).toBe(["add_column", "set_column_requiredness", "rename_column", "remove_column", "move_column"].includes(type) ? true : undefined);
      expect(client.calls.trackerCommand[0]).toEqual({ type, expected_revision: view.revision, ...(type === "edit_cells" ? {} : { collection: COLLECTION.key }),
        ...(type === "edit_cells" ? { edits } : type === "insert_row" ? { initializers } : type === "paste_cells" ? { start_entity: "e1", start_field: "f1", rows: [["", "TRUE"], ["1,300", "10/19/2026"]] } : type === "add_column" ? { name: " New ", field_type: "number", required: true, initializers: [{ entity: "e1", input: { kind: "number", input: "1,300" } }] } : type === "set_column_requiredness" ? { field: "f1", required: false } : type === "rename_column" ? { field: "f1", name: " New " } : type === "remove_column" ? { field: "f1" } : type === "move_column" ? { field: "f1", to_index: 1 } : { entities: ["e1"] }) });
    });

    it(`${type}: refuses stale witnesses without dispatch`, async () => {
      const { runtime, client, view } = await opened();
      await expect(invoke(runtime, { ...view, occurrence: "old" })).rejects.toMatchObject({ code: "stale-witness" });
      await expect(invoke(runtime, { ...view, revision: "old" })).rejects.toMatchObject({ code: "stale-witness" });
      expect(client.calls.trackerCommand).toEqual([]);
    });

    it(`${type}: preserves a live witness after a trusted core refusal`, async () => {
      const { runtime, client, view } = await opened();
      client.hooks.trackerCommand = async () => { throw new FakeDesignerRuntimeError("invalid_number", view.revision); };
      await expect(invoke(runtime, view)).rejects.toBeInstanceOf(FakeDesignerRuntimeError);
      expect(await runtime.read()).toEqual(view);
      await expect(invoke(runtime, view)).resolves.toHaveProperty("publication");
    });

    it(`${type}: invalidates witnesses after an unknown dispatched outcome`, async () => {
      const { runtime, client, view } = await opened();
      client.hooks.trackerCommand = async () => { throw new Error("lost transport"); };
      await expect(invoke(runtime, view)).rejects.toBeInstanceOf(UnknownOperationOutcomeError);
      await expect(invoke(runtime, view)).rejects.toMatchObject({ code: "not-open" });
      expect(client.calls.trackerCommand).toHaveLength(1);
      expect(await runtime.read()).toEqual({ ...view, ...(["add_column", "set_column_requiredness", "rename_column", "remove_column", "move_column"].includes(type) ? { requiresPortableSave: true } : {}) });
    });

    it(`${type}: discards a late reply after close`, async () => {
      const { runtime, client, view } = await opened();
      const gate = deferred<PublicationProjection>();
      client.hooks.trackerCommand = () => gate.promise;
      const pending = invoke(runtime, view);
      const refused = expect(pending).rejects.toBeInstanceOf(SheetSessionError);
      await tick(); await runtime.close();
      gate.resolve({ base_revision: view.revision, resulting_revision: "r2", entities: [], fields: [], affected_calculations: [], schemas: [], schema_fields: [] });
      await refused;
    });

    it(`${type}: rejects a coherent read from a different occurrence after publication`, async () => {
      const { runtime, client, view } = await opened();
      client.hooks.observeOccurrence = async () => ({ scope: "replacement-occurrence", revision: client.currentRevision });
      await expect(invoke(runtime, view)).rejects.toMatchObject({ name: "PublishedProjectionRecoveryError" });
      await expect(invoke(runtime, view)).rejects.toMatchObject({ code: "not-open" });
    });

    it(`${type}: reports a wrong-base publication as unknown without replay`, async () => {
      const { runtime, client, view } = await opened();
      client.hooks.trackerCommand = async () => ({ base_revision: "wrong", resulting_revision: "r2", entities: [], fields: [], affected_calculations: [], schemas: [], schema_fields: [] });
      await expect(invoke(runtime, view)).rejects.toBeInstanceOf(UnknownOperationOutcomeError);
      await expect(invoke(runtime, view)).rejects.toMatchObject({ code: "not-open" });
      expect(client.calls.trackerCommand).toHaveLength(1);
    });

    it(`${type}: separates acknowledged publication from incoherent replacement`, async () => {
      const { runtime, client, view } = await opened();
      client.hooks.trackerCommand = async () => ({ base_revision: view.revision, resulting_revision: "different", entities: [], fields: [], affected_calculations: [], schemas: [], schema_fields: [] });
      await expect(invoke(runtime, view)).rejects.toMatchObject({ name: "PublishedProjectionRecoveryError" });
      await expect(invoke(runtime, view)).rejects.toMatchObject({ code: "not-open" });
    });
  }
});

describe("setColumnConstraint", () => {
  it("publishes the input unchanged and marks the view for portable save", async () => {
    const { runtime, client, view } = await opened();
    const constraint: FieldConstraintInput = { kind: "text_literal_set", values: ["Todo", "Doing", "Done"] };

    const confirmed = await runtime.setColumnConstraint(witnessOf(view), COLLECTION.key, "f1", constraint);

    expect(client.calls.setColumnConstraint[0]).toEqual({ revision: view.revision, collection: COLLECTION.key, field: "f1", constraint });
    expect(confirmed.view.requiresPortableSave).toBe(true);
    expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
  });

  it.each([
    { kind: "none" },
    { kind: "number_inclusive_range", min: 1, max: 5 },
  ] as const)("passes through $kind unchanged", async (constraint) => {
    const { runtime, client, view } = await opened();

    await runtime.setColumnConstraint(witnessOf(view), COLLECTION.key, "f1", constraint);

    expect(client.calls.setColumnConstraint[0]).toEqual({ revision: view.revision, collection: COLLECTION.key, field: "f1", constraint });
  });

  it("refuses a stale witness without dispatch", async () => {
    const { runtime, client, view } = await opened();

    await expect(runtime.setColumnConstraint({ ...witnessOf(view), revision: "old" }, COLLECTION.key, "f1", { kind: "none" }))
      .rejects.toMatchObject({ code: "stale-witness" });
    expect(client.calls.setColumnConstraint).toEqual([]);
  });
});

describe("setColumnWidth", () => {
  it.each([5000, null])("forwards %s and marks portable save", async width => {
    const { runtime, client, view } = await opened();
    const confirmed = await runtime.setColumnWidth(witnessOf(view), COLLECTION.key, "f1", width);
    expect(client.calls.setColumnWidth).toEqual([{ revision: view.revision, collection: COLLECTION.key, field: "f1", width }]);
    expect(confirmed.view.requiresPortableSave).toBe(true);
    expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
  });
  it("does not dispatch with a stale witness", async () => {
    const { runtime, client, view } = await opened();
    await expect(runtime.setColumnWidth({ ...witnessOf(view), revision: "old" }, COLLECTION.key, "f1", 5000)).rejects.toBeDefined();
    expect(client.calls.setColumnWidth).toEqual([]);
  });
});

describe("setColumnAlignment", () => {
  it.each(["left", "center", "right", null] as const)("forwards %s and marks portable save", async alignment => {
    const { runtime, client, view } = await opened();
    const confirmed = await runtime.setColumnAlignment(witnessOf(view), COLLECTION.key, "f1", alignment);
    expect(client.calls.setColumnAlignment).toEqual([{ revision: view.revision, collection: COLLECTION.key, field: "f1", alignment }]);
    expect(confirmed.view.requiresPortableSave).toBe(true);
    expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
  });
  it("does not dispatch with a stale witness", async () => {
    const { runtime, client, view } = await opened();
    await expect(runtime.setColumnAlignment({ ...witnessOf(view), revision: "old" }, COLLECTION.key, "f1", "right")).rejects.toBeDefined();
    expect(client.calls.setColumnAlignment).toEqual([]);
  });
});

describe("setColumnDateFormat", () => {
  it("forwards the format and refreshes the published view", async () => {
    const { runtime, client, view } = await opened();
    const confirmed = await runtime.setColumnDateFormat(witnessOf(view), COLLECTION.key, "f1", "ymd_cjk");
    expect(client.calls.setColumnDateFormat).toEqual([{ revision: view.revision, collection: COLLECTION.key, field: "f1", format: "ymd_cjk" }]);
    expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
    expect(confirmed.view.requiresPortableSave).toBeUndefined();
  });
});

describe("setColumnNumberFormat", () => {
  it("forwards the format, confirms publication, and marks portable save", async () => {
    const { runtime, client, view } = await opened();
    const format: NumberFormat = { decimals: 2, kind: { type: "currency", code: "USD" }, thousands_separator: true };
    const confirmed = await runtime.setColumnNumberFormat(witnessOf(view), COLLECTION.key, "f1", format);
    expect(client.calls.setColumnNumberFormat[0]).toEqual({ revision: view.revision, collection: COLLECTION.key, field: "f1", format });
    expect(confirmed.view.requiresPortableSave).toBe(true);
    expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
  });
});

describe("queryCapacity", () => {
  it("reads Work capacity at the requested revision without publishing a mutation", async () => {
    const { runtime, client, view } = await opened();

    const capacity = await runtime.queryCapacity(view.revision);

    expect(client.calls.queryCapacity).toEqual([view.revision]);
    expect(capacity).toMatchObject({
      revision: view.revision,
      limits: { table_rows: 100 },
      usage: { tables: { [COLLECTION.id]: { rows: 1, fields: 2 } } },
    });
    expect(client.calls.trackerCommand).toEqual([]);
  });

  it("skips a read whose revision is no longer the session's", async () => {
    const { runtime, client } = await opened();

    await expect(runtime.queryCapacity("rev-obsolete")).resolves.toBeNull();
    expect(client.calls.queryCapacity).toEqual([]);
  });

  it("returns null when the installed client lacks the optional query", async () => {
    const { runtime, client, view } = await opened();
    Object.defineProperty(client, "queryCapacity", { value: undefined });

    await expect(runtime.queryCapacity(view.revision)).resolves.toBeNull();
  });
});

describe("querySelectionStatistics", () => {
  const range: SelectionStatisticsRange = { collection: "table", first: "e1", last: "e2", fields: ["impact"] };
  it("forwards a compact range through Work without publication or a view change", async () => {
    const { runtime, client, view } = await opened();
    await expect(runtime.querySelectionStatistics(witnessOf(view), range)).resolves.toEqual({
      revision: view.revision, count: 4, numerical_count: 2, sum: 6, average: 3, min: 2, max: 4, error_count: 0,
    });
    expect(client.calls.querySelectionRangeStatistics).toEqual([{ revision: view.revision, range }]);
    expect(client.calls.querySelectionStatistics).toEqual([]);
    expect(client.calls.trackerCommand).toEqual([]);
    expect(await runtime.read()).toEqual(view);
  });
  it("drops obsolete range witnesses and rejects a range reply at another revision", async () => {
    const { runtime, client, view } = await opened();
    await expect(runtime.querySelectionStatistics({ ...witnessOf(view), revision: "old" }, range)).resolves.toBeNull();
    await expect(runtime.querySelectionStatistics({ ...witnessOf(view), occurrence: "other" }, range)).resolves.toBeNull();
    expect(client.calls.querySelectionRangeStatistics).toEqual([]);
    client.hooks.querySelectionRangeStatistics = async () => ({ revision: "other", count: 0, numerical_count: 0, sum: 0, average: null, min: null, max: null, error_count: 0 });
    await expect(runtime.querySelectionStatistics(witnessOf(view), range)).rejects.toMatchObject({ code: "incoherent-reply" });
  });

  const targets = [{ entity: "e1", field: "impact" }, { entity: "e2", field: "impact" }];
  it("forwards exact targets and revision without publication or a view change", async () => {
    const { runtime, client, view } = await opened();
    const result = await runtime.querySelectionStatistics(witnessOf(view), targets);
    expect(client.calls.querySelectionStatistics).toEqual([{ revision: view.revision, targets }]);
    expect(result).toEqual({ revision: view.revision, count: 4, numerical_count: 2, sum: 6, average: 3, min: 2, max: 4, error_count: 0 });
    expect(client.calls.trackerCommand).toEqual([]);
    expect(await runtime.read()).toEqual(view);
  });
  it("forwards Work's formula-error count and unavailable aggregates unchanged", async () => {
    const { runtime, client, view } = await opened();
    const statistics: SelectionStatisticsProjection = {
      revision: view.revision, count: 4, numerical_count: 1,
      sum: null, average: null, min: null, max: null, error_count: 1,
    };
    client.hooks.querySelectionStatistics = async () => statistics;
    await expect(runtime.querySelectionStatistics(witnessOf(view), targets)).resolves.toEqual(statistics);
    expect(client.calls.trackerCommand).toEqual([]);
    expect(await runtime.read()).toEqual(view);
  });
  it("skips obsolete revisions and occurrences without dispatch", async () => {
    const { runtime, client, view } = await opened();
    await expect(runtime.querySelectionStatistics({ ...witnessOf(view), revision: "old" }, targets)).resolves.toBeNull();
    await expect(runtime.querySelectionStatistics({ ...witnessOf(view), occurrence: "other" }, targets)).resolves.toBeNull();
    expect(client.calls.querySelectionStatistics).toEqual([]);
  });
  it("returns null when the kit does not expose the read", async () => {
    const { runtime, client, view } = await opened();
    Object.defineProperty(client, "querySelectionStatistics", { value: undefined });
    await expect(runtime.querySelectionStatistics(witnessOf(view), targets)).resolves.toBeNull();
  });
  it("rejects a reply at another revision", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.querySelectionStatistics = async () => ({ revision: "other", count: 0, numerical_count: 0, sum: 0, average: null, min: null, max: null, error_count: 0 });
    await expect(runtime.querySelectionStatistics(witnessOf(view), targets)).rejects.toMatchObject({ code: "incoherent-reply" });
  });
  it("leaves a Work request-size refusal to the advisory caller without retrying", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.querySelectionStatistics = async () => { throw new FakeDesignerRuntimeError("request_too_large", view.revision); };
    await expect(runtime.querySelectionStatistics(witnessOf(view), targets)).resolves.toBe("too-large");
    expect(client.calls.querySelectionStatistics).toHaveLength(1);
    expect(await runtime.read()).toEqual(view);
  });
  it("checks the entire UTF-8 request against the active limit before dispatch", async () => {
    const { runtime, client, view } = await opened();
    const request = { type: "query_selection_statistics", expected_revision: view.revision,
      targets: [{ entity: "", field: "impact" }] };
    const overhead = new TextEncoder().encode(JSON.stringify(request)).byteLength;
    request.targets[0]!.entity = "e".repeat(runtime.requestByteLimit - overhead);
    await expect(runtime.querySelectionStatistics(witnessOf(view), request.targets)).resolves.toMatchObject({ count: 4 });
    expect(client.calls.querySelectionStatistics).toHaveLength(1);
    request.targets[0]!.entity = "é" + request.targets[0]!.entity.slice(1);
    expect(new TextEncoder().encode(JSON.stringify(request)).byteLength).toBe(runtime.requestByteLimit + 1);
    await expect(runtime.querySelectionStatistics(witnessOf(view), request.targets)).resolves.toBe("too-large");
    expect(client.calls.querySelectionStatistics).toHaveLength(1);
    expect(client.calls.trackerCommand).toEqual([]);
    expect(await runtime.read()).toEqual(view);
  });
  it("uses the acknowledged working-size budget instead of the ordinary budget", async () => {
    const { runtime, client } = await opened();
    const ordinaryLimit = runtime.requestByteLimit;
    Object.assign(client, { openProjectWorkingSize: async (bytes: ArrayBuffer) => ({
      ...await client.openProject(bytes), profile: "working_size",
    }) });
    const view = await runtime.openOpaque(new ArrayBuffer(4));
    expect(runtime.requestByteLimit).toBeGreaterThan(ordinaryLimit);
    const largeTargets = [{ entity: "e".repeat(ordinaryLimit), field: "impact" }];
    await expect(runtime.querySelectionStatistics(witnessOf(view), largeTargets)).resolves.toMatchObject({ count: 4 });
    expect(client.calls.querySelectionStatistics).toEqual([{ revision: view.revision, targets: largeTargets }]);
    Object.assign(client, {
      importSpreadsheet: async () => { throw new FakeDesignerRuntimeError("capacity_exceeded", client.currentRevision); },
      inspectSpreadsheet: async () => ({ sheets: [], ledger: [] }),
      importSpreadsheetWorkingSize: async () => {
      const opened = { ...await client.openProject(new ArrayBuffer(4)), profile: "working_size" };
      return { opened, metadata: {}, ledger: [] };
    } });
    const imported = await runtime.importSpreadsheet(new ArrayBuffer(4), "csv", { delimiter: ",", header: true },
      { column_types: [], extra_columns: [] });
    expect(runtime.requestByteLimit).toBeGreaterThan(ordinaryLimit);
    await expect(runtime.querySelectionStatistics(witnessOf(imported.view), largeTargets)).resolves.toMatchObject({ count: 4 });
    const reopened = await runtime.openOpaque(new ArrayBuffer(4), { version: 1, sheets: [] });
    expect(runtime.requestByteLimit).toBeGreaterThan(ordinaryLimit);
    await expect(runtime.querySelectionStatistics(witnessOf(reopened), largeTargets)).resolves.toMatchObject({ count: 4 });
    expect(client.calls.querySelectionStatistics).toHaveLength(3);
  });
  it("rejects a late reply after the runtime closes", async () => {
    const { runtime, client, view } = await opened();
    const gate = deferred<SelectionStatisticsProjection>();
    client.hooks.querySelectionStatistics = () => gate.promise;
    const read = runtime.querySelectionStatistics(witnessOf(view), targets);
    const rejected = expect(read).rejects.toBeDefined();
    await tick();
    const close = runtime.close();
    gate.resolve({ revision: view.revision, count: 0, numerical_count: 0, sum: 0, average: null, min: null, max: null, error_count: 0 });
    await rejected;
    await close;
  });
});

describe("queryColumnTotals", () => {
  it("asks Work for the shown entities' totals at the witness revision without publishing", async () => {
    const { runtime, client, view } = await opened();

    const totals = await runtime.queryColumnTotals(witnessOf(view), COLLECTION.key, ["e2", "e1"]);

    expect(client.calls.queryColumnTotals).toEqual([{ revision: view.revision, collection: COLLECTION.key, entities: ["e2", "e1"] }]);
    expect(totals).toEqual({ revision: view.revision, rows: 2, column_totals: { impact: 4 } });
    expect(client.calls.trackerCommand).toEqual([]);
  });

  it("skips a read whose witness is no longer live", async () => {
    const { runtime, client, view } = await opened();

    await expect(runtime.queryColumnTotals({ ...witnessOf(view), revision: "rev-obsolete" }, COLLECTION.key, ["e1"])).resolves.toBeNull();
    expect(client.calls.queryColumnTotals).toEqual([]);
  });

  it("does not send an entity list the wire would refuse", async () => {
    const { runtime, client, view } = await opened();
    const entities = Array.from({ length: 6_000 }, (_, index) => `entity-${index}`);

    await expect(runtime.queryColumnTotals(witnessOf(view), COLLECTION.key, entities)).resolves.toBeNull();
    expect(client.calls.queryColumnTotals).toEqual([]);
  });

  it("returns null when the installed client lacks the query", async () => {
    const { runtime, client, view } = await opened();
    Object.defineProperty(client, "queryColumnTotals", { value: undefined });

    await expect(runtime.queryColumnTotals(witnessOf(view), COLLECTION.key, ["e1"])).resolves.toBeNull();
  });
});

describe("queryGroupTotals", () => {
  const DIMENSIONS: GroupDimension[] = [{ field: "category" }];
  const MEASURES = ["impact"];

  it("asks Work for grouped totals at the witness revision without publishing", async () => {
    const { runtime, client, view } = await opened();

    const outcome = await runtime.queryGroupTotals(witnessOf(view), COLLECTION.key, DIMENSIONS, MEASURES, { kind: "all" });

    expect(client.calls.queryGroupTotals).toEqual([{
      revision: view.revision, collection: COLLECTION.key, dimensions: DIMENSIONS, measures: MEASURES, scope: { kind: "all" },
    }]);
    expect(outcome).toEqual({
      kind: "result",
      projection: {
        revision: view.revision,
        dimensions: DIMENSIONS,
        measures: MEASURES,
        rows: 2,
        totals: [3],
        groups: [{ keys: [{ kind: "text", value: "Food" }], rows: 2, totals: [3] }],
      },
    });
    expect(client.calls.trackerCommand).toEqual([]);
  });

  it("skips a read whose witness is no longer live", async () => {
    const { runtime, client, view } = await opened();

    await expect(runtime.queryGroupTotals({ ...witnessOf(view), revision: "rev-obsolete" }, COLLECTION.key, DIMENSIONS, MEASURES, { kind: "all" })).resolves.toBeNull();
    expect(client.calls.queryGroupTotals).toEqual([]);
  });

  it("returns null when the installed client lacks the query", async () => {
    const { runtime, client, view } = await opened();
    Object.defineProperty(client, "queryGroupTotals", { value: undefined });

    await expect(runtime.queryGroupTotals(witnessOf(view), COLLECTION.key, DIMENSIONS, MEASURES, { kind: "all" })).resolves.toBeNull();
  });

  it("returns Work's grouped-totals refusal as data", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.queryGroupTotals = async () => { throw new FakeDesignerRuntimeError("group_limit_exceeded", client.currentRevision); };

    await expect(runtime.queryGroupTotals(witnessOf(view), COLLECTION.key, DIMENSIONS, MEASURES, { kind: "all" })).resolves.toEqual({
      kind: "refused", code: "group_limit_exceeded", message: "group_limit_exceeded",
    });
  });

  it("rejects a reply at another revision", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.queryGroupTotals = async (_revision, _collection, dimensions, measures) => ({
      revision: "rev-other", dimensions, measures, rows: 0, totals: [], groups: [],
    });

    await expect(failure(runtime.queryGroupTotals(witnessOf(view), COLLECTION.key, DIMENSIONS, MEASURES, { kind: "all" })))
      .resolves.toMatchObject({ name: "SheetSessionError", code: "incoherent-reply" });
  });
});

describe("translateA1Formula", () => {
  const GEOMETRY: A1Geometry = { headerRow: 1, rows: ["e1", "e2"], columns: ["title", "impact"] };
  const REQUEST = { collectionId: COLLECTION.key, rowEntityId: "e1", targetFieldId: "impact", text: "B2*C2", geometry: GEOMETRY };

  it("asks Work to read the A1 text at the witness revision without publishing", async () => {
    const { runtime, client, view } = await opened();

    const outcome = await runtime.translateA1Formula(witnessOf(view), REQUEST);

    expect(client.calls.translateA1Formula).toEqual([{ expectedRevision: view.revision, ...REQUEST }]);
    expect(outcome).toEqual({ kind: "translated", revision: view.revision, source: "B2*C2", notes: [] });
    expect(client.calls.updateFormula).toEqual([]);
  });

  it("returns Work's located refusal as data", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.translateA1Formula = async () => { throw new FakeDesignerRuntimeError("out_of_bounds", client.currentRevision, { start: 0, end: 3 }); };

    await expect(runtime.translateA1Formula(witnessOf(view), REQUEST)).resolves.toEqual({
      kind: "refused", code: "out_of_bounds", message: "out_of_bounds", span: { start: 0, end: 3 },
    });
  });

  it("gives an unlocated refusal an empty span", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.translateA1Formula = async () => { throw new FakeDesignerRuntimeError("formula_syntax", client.currentRevision); };

    await expect(runtime.translateA1Formula(witnessOf(view), REQUEST)).resolves.toEqual({
      kind: "refused", code: "formula_syntax", message: "formula_syntax", span: { start: 0, end: 0 },
    });
  });

  it("returns null when the installed client lacks the translation", async () => {
    const { runtime, client, view } = await opened();
    Object.defineProperty(client, "translateA1Formula", { value: undefined });

    await expect(runtime.translateA1Formula(witnessOf(view), REQUEST)).resolves.toBeNull();
  });

  it("skips a read whose witness is no longer live", async () => {
    const { runtime, client, view } = await opened();

    await expect(runtime.translateA1Formula({ ...witnessOf(view), revision: "rev-obsolete" }, REQUEST)).resolves.toBeNull();
    expect(client.calls.translateA1Formula).toEqual([]);
  });

  it("rejects a reply at another revision", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.translateA1Formula = async (input) => ({ revision: "rev-other", source: input.text, notes: [] });

    await expect(failure(runtime.translateA1Formula(witnessOf(view), REQUEST)))
      .resolves.toMatchObject({ name: "SheetSessionError", code: "incoherent-reply" });
  });
});

describe("copyFormula", () => {
  it("forwards the request unchanged with the witness revision and confirms the publication", async () => {
    const { runtime, client, view } = await opened();
    const request: FormulaCopy = {
      source: IMPACT,
      destinations: [{ entity: "e2", field: "impact" }, { entity: "e3", field: "impact" }],
      fixed_references: [], relative_rows: false, relative_columns: false,
    };

    const confirmed = await runtime.copyFormula(witnessOf(view), request);

    expect(client.calls.copyFormula[0]).toEqual({ revision: view.revision, request });
    expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
  });
});

describe("whole-table display routing", () => {
  it.each([undefined, "iso", "mdy"] as const)("uses display windows only for non-default date format %s", async (format) => {
    const { runtime, client, view } = await opened();
    const table = { ...view.table, columns: [{ ...view.table.columns[0]!, field_type: "date", ...(format ? { date_format: format } : {}) }] };
    client.hooks.queryTable = async () => table;
    client.calls.queryTableWindow.length = 0;
    client.hooks.queryTableWindow = async (revision, _key, start, count) => ({ ...table, revision, columns_revision: "c1", total_rows: table.rows.length, unfiltered_rows: table.rows.length, start, rows: table.rows.slice(start, start + count) });
    await runtime.read();
    expect(client.calls.queryTableWindow).toEqual([{ revision: table.revision, start: 0, count: format === "mdy" ? 256 : 0 }]);
  });
});

describe("whole-table reads above Work's 1,000-row query", () => {
  async function largeTable(rowCount: number) {
    const { runtime, client, view } = await opened();
    const base = view.table;
    const template = base.rows[0]!;
    const all = Array.from({ length: rowCount }, (_, i) => ({ ...template, key: `r${i}` }));
    client.calls.queryTableWindow.length = 0;
    client.hooks.queryTable = async () => { throw new FakeDesignerRuntimeError("use_window_query", client.currentRevision); };
    const windowOf = (revision: string, start: number, count: number): TableWindowProjection => ({
      cell_styling: base.cell_styling,
      revision,
      collection: base.collection,
      columns: base.columns,
      columns_revision: "c1",
      total_rows: all.length,
      unfiltered_rows: all.length,
      start,
      rows: all.slice(start, start + count),
    });
    return { runtime, client, view, all, windowOf };
  }

  it("assembles overlapping pinned windows in Work's order with Work's profile flags", async () => {
    const { runtime, client, view, all, windowOf } = await largeTable(1400);
    let finishSecond!: () => void;
    const second = new Promise<void>(resolve => { finishSecond = resolve; });
    client.hooks.queryTableWindow = async (revision, _collection, start, count) => {
      if (start === 256) await second;
      if (start === 1280) queueMicrotask(finishSecond);
      return { ...windowOf(revision, start, count), native_table_profile: true };
    };

    const read = await runtime.read();

    expect(read.table.rows.map((row) => row.key)).toEqual(all.map((row) => row.key));
    expect(client.calls.queryTableWindow).toEqual([
      { revision: view.revision, start: 0, count: 256 },
      { revision: view.revision, start: 256, count: 256 },
      { revision: view.revision, start: 512, count: 256 },
      { revision: view.revision, start: 768, count: 256 },
      { revision: view.revision, start: 1024, count: 256 },
      { revision: view.revision, start: 1280, count: 256 },
    ]);
    expect(read.table.native_table_profile).toBe(true);
    expect(read.table.tracker_profile).toBeUndefined();
  });

  it("starts a large Open after the first display window already returned by Work", async () => {
    const { runtime, client, all, windowOf } = await largeTable(1100);
    vi.spyOn(client, "openProjectWorkingSize").mockImplementation(async bytes => {
      const { bootstrap } = await client.openProject(bytes);
      return { profile: "working_size", bootstrap, window: { ...windowOf(bootstrap.revision, 0, 100), native_table_profile: true } };
    });
    client.calls.queryTable.length = 0;
    client.calls.bootstrap = 0;
    client.hooks.queryTableWindow = async (revision, _collection, start, count) => windowOf(revision, start, count);

    const present = vi.fn(async (first: WorkbookView, totalRows: number) => {
      expect(client.calls.queryTableWindow).toEqual([]);
      expect(first.table.rows).toEqual(all.slice(0, 32));
      expect(totalRows).toBe(all.length);
    });
    const read = await runtime.openFiles(FILES, present);

    expect(present).toHaveBeenCalledOnce();
    expect(read.table.rows.map(row => row.key)).toEqual(all.map(row => row.key));
    expect(client.calls.bootstrap).toBe(0);
    expect(client.calls.queryTable).toEqual([]);
    expect(client.calls.queryTableWindow.map(({ start }) => start)).toEqual([100, 356, 612, 868]);
  });

  it("carries Work's whole-table column totals from the windows", async () => {
    const { runtime, client, windowOf } = await largeTable(600);
    const totals = { amount: 1234.5, note: null };
    client.hooks.queryTableWindow = async (revision, _collection, start, count) => ({ ...windowOf(revision, start, count), column_totals: { ...totals } });

    const read = await runtime.read();

    expect(read.table.column_totals).toEqual(totals);
  });

  it("never shows totals that differ between windows of one table", async () => {
    const { runtime, client, windowOf } = await largeTable(600);
    client.hooks.queryTableWindow = async (revision, _collection, start, count) =>
      ({ ...windowOf(revision, start, count), column_totals: { amount: start === 0 ? 10 : 11 } });

    await expect(runtime.read()).rejects.toMatchObject({ code: "incoherent-reply" });
  });

  it("asks for fewer rows when a window is over Work's byte cap", async () => {
    const { runtime, client, view, all, windowOf } = await largeTable(300);
    client.hooks.queryTableWindow = async (revision, _collection, start, count) => {
      if (count > 128) throw new FakeDesignerRuntimeError("query_too_large", revision);
      return windowOf(revision, start, count);
    };

    const read = await runtime.read();

    expect(read.table.rows).toHaveLength(all.length);
    expect(client.calls.queryTableWindow.map((call) => [call.start, call.count])).toEqual([[0, 256], [0, 128], [128, 128], [256, 128]]);
    expect(read.revision).toBe(view.revision);
  });

  it("splits a later oversized window without skipping or duplicating neighboring rows", async () => {
    const { runtime, client, all, windowOf } = await largeTable(600);
    client.hooks.queryTableWindow = async (revision, _collection, start, count) => {
      if (start === 256 && count > 128) throw new FakeDesignerRuntimeError("query_too_large", revision);
      return windowOf(revision, start, count);
    };

    const read = await runtime.read();

    expect(read.table.rows.map((row) => row.key)).toEqual(all.map((row) => row.key));
    expect(client.calls.queryTableWindow.map(({ start, count }) => [start, count])).toEqual([
      [0, 256], [256, 256], [512, 256], [256, 128], [384, 128],
    ]);
  });

  it("assembles byte-limited first and later windows without skipping or duplicating rows", async () => {
    const { runtime, client, all, windowOf } = await largeTable(1100);
    client.hooks.queryTableWindow = async (revision, _collection, start, count) =>
      start === 0 || start === 128
        ? { ...windowOf(revision, start, 128), byte_limited: true }
        : windowOf(revision, start, count);

    const read = await runtime.read();

    expect(read.table.rows.map(row => row.key)).toEqual(all.map(row => row.key));
    expect(client.calls.queryTableWindow.map(({ start, count }) => [start, count])).toContainEqual([256, 128]);
  });

  it("never shows a table whose windows overrun the declared total", async () => {
    const { runtime, client, all, windowOf } = await largeTable(300);
    client.hooks.queryTableWindow = async (revision, _collection, start, count) =>
      ({ ...windowOf(revision, start, count), rows: start === 256 ? [...all.slice(256), all[0]!] : all.slice(start, start + count) });

    await expect(runtime.read()).rejects.toMatchObject({ code: "incoherent-reply" });
  });

  it("never shows another table's windows as the requested one", async () => {
    const { runtime, client, view, windowOf } = await largeTable(300);
    client.hooks.queryTableWindow = async (revision, _collection, start, count) =>
      ({ ...windowOf(revision, start, count), ...(start > 0 ? { collection: { ...view.table.collection, key: "other" } } : {}) });

    await expect(runtime.read()).rejects.toMatchObject({ code: "incoherent-reply" });
  });

  it("never shows a partial table as complete", async () => {
    const { runtime, client, windowOf } = await largeTable(300);
    client.hooks.queryTableWindow = async (revision, _collection, start, count) =>
      ({ ...windowOf(revision, start, count), ...(start > 0 ? { unfiltered_rows: 1300 } : {}) });

    await expect(runtime.read()).rejects.toMatchObject({ code: "incoherent-reply" });
  });

  it("never shows a table whose windows disagree", async () => {
    const { runtime, client, windowOf } = await largeTable(300);
    client.hooks.queryTableWindow = async (revision, _collection, start, count) =>
      ({ ...windowOf(revision, start, count), columns_revision: start === 0 ? "c1" : "c2" });

    await expect(runtime.read()).rejects.toMatchObject({ code: "incoherent-reply" });
  });
});

describe("table addition adapter", () => {
  const columns: NewTableColumn[] = [{ name: "A", field_type: "text", required: false }];
  function addedTable(client: FakeClient): void {
    client.hooks.bootstrap = async () => ({
      title: TITLE, revision: client.currentRevision, default_collection: COLLECTION.key,
      collections: [COPY, COLLECTION],
    });
    client.hooks.queryTable = async key => ({
      cell_styling: CELL_STYLING,
      revision: client.currentRevision, collection: key === COPY.key ? COPY : COLLECTION,
      columns: [{ id: "f1", key: "a", display_name: "A", field_type: "text", required: false }], rows: [],
    });
  }

  it("passes the witnessed revision, name and starter columns, selecting Work's new table without reordering", async () => {
    const { runtime, client, view } = await opened();
    addedTable(client);
    const confirmed = await runtime.addTable(witnessOf(view), "Sheet 2", columns);
    expect(client.calls.addTable).toEqual([{ revision: view.revision, name: "Sheet 2", columns }]);
    expect(confirmed.publication.base_revision).toBe(view.revision);
    expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
    expect(confirmed.view.occurrence).toBe(view.occurrence);
    expect(confirmed.view.table.collection.key).toBe(COPY.key);
    expect(confirmed.view.collections).toEqual([COPY, COLLECTION]);
    expect(confirmed.view.requiresPortableSave).toBe(true);
    expect((await runtime.read()).table.collection.key).toBe(COPY.key);
  });

  it("preserves Work's capacity refusal and the current witness", async () => {
    const { runtime, client, view } = await opened();
    const refusal = new FakeDesignerRuntimeError("collection_limit", view.revision);
    client.hooks.addTable = async () => { throw refusal; };
    await expect(runtime.addTable(witnessOf(view), "Sheet 2", columns)).rejects.toBe(refusal);
    expect(await runtime.read()).toEqual(view);
  });

  it("requires refresh after a lost reply without replay and keeps portable saving required", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.addTable = async () => { throw new Error("lost reply"); };
    await expect(runtime.addTable(witnessOf(view), "Sheet 2", columns)).rejects.toBeInstanceOf(UnknownOperationOutcomeError);
    await expect(runtime.addTable(witnessOf(view), "Sheet 2", columns)).rejects.toMatchObject({ code: "not-open" });
    expect(client.calls.addTable).toHaveLength(1);
    expect((await runtime.read()).requiresPortableSave).toBe(true);
  });

  it("recovers to the confirmed new table when its projection read is lost", async () => {
    const { runtime, client, view } = await opened();
    addedTable(client);
    const query = client.hooks.queryTable!;
    let fail = true;
    client.hooks.queryTable = async key => {
      if (key === COPY.key && fail) { fail = false; throw new Error("lost read"); }
      return query(key);
    };
    await expect(runtime.addTable(witnessOf(view), "Sheet 2", columns)).rejects.toHaveProperty("name", "PublishedProjectionRecoveryError");
    expect((await runtime.read()).table.collection.key).toBe(COPY.key);
  });
});

describe("table duplication adapter", () => {
  function twoTables(client: FakeClient): void {
    client.hooks.bootstrap = async () => ({
      title: TITLE,
      revision: client.currentRevision,
      default_collection: COLLECTION.key,
      collections: [COLLECTION, COPY],
    });
    client.hooks.queryTable = async (key) => ({
      cell_styling: CELL_STYLING,
      revision: client.currentRevision,
      collection: key === COPY.key ? COPY : COLLECTION,
      columns: [{ id: "f1", key: "impact", display_name: "impact", field_type: "number", required: true }],
      rows: [],
    });
  }

  it("passes the exact revision, table and name, then makes the copy active", async () => {
    const { runtime, client, view } = await opened();
    twoTables(client);

    const confirmed = await runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy");

    expect(client.calls.duplicateCollection).toEqual([{ revision: view.revision, collection: COLLECTION.key, name: "Tasks copy" }]);
    expect(confirmed.publication.base_revision).toBe(view.revision);
    expect(confirmed.publication.resulting_revision).toBe(confirmed.view.revision);
    expect(confirmed.view.occurrence).toBe(view.occurrence);
    expect(confirmed.view.table.collection.key).toBe(COPY.key);
    // The copy carries an authored name, so local copies stay portable.
    expect(confirmed.view.requiresPortableSave).toBe(true);
    // The active table survives the acknowledgement for later commands.
    expect((await runtime.read()).table.collection.key).toBe(COPY.key);
  });

  it("sends the shown column names only when there are any", async () => {
    const { runtime, client, view } = await opened();
    twoTables(client);

    const confirmed = await runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy", { f1: "Impact score" });
    await runtime.duplicateCollection(witnessOf(confirmed.view), COLLECTION.key, "Tasks copy 2", {});

    expect(client.calls.duplicateCollection).toEqual([
      { revision: view.revision, collection: COLLECTION.key, name: "Tasks copy", columnNames: { f1: "Impact score" } },
      { revision: confirmed.view.revision, collection: COLLECTION.key, name: "Tasks copy 2" },
    ]);
  });

  it("follows Work's bootstrap when Undo removes the duplicated active table", async () => {
    const { runtime, client, view } = await opened();
    twoTables(client);
    const confirmed = await runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy");
    // Work's undo removes the copy; only the original table remains.
    client.hooks.bootstrap = async () => ({
      title: TITLE,
      revision: client.currentRevision,
      default_collection: COLLECTION.key,
      collections: [COLLECTION],
    });
    client.hooks.queryTable = async (key) => {
      if (key === COPY.key) throw new FakeDesignerRuntimeError("missing_collection", client.currentRevision);
      return { cell_styling: CELL_STYLING, revision: client.currentRevision, collection: COLLECTION, columns: [], rows: [] };
    };

    const undone = await runtime.trackerHistory(witnessOf(confirmed.view), "undo");

    expect(undone.publication.base_revision).toBe(confirmed.view.revision);
    expect(undone.publication.resulting_revision).toBe(undone.view.revision);
    expect(undone.view.table.collection.key).toBe(COLLECTION.key);
    // The vanished collection is never retained as the resident selection.
    expect((await runtime.read()).table.collection.key).toBe(COLLECTION.key);
  });

  it("refuses stale witnesses before dispatch", async () => {
    const { runtime, client, view } = await opened();
    await expect(runtime.duplicateCollection({ ...witnessOf(view), occurrence: "old" }, COLLECTION.key, "copy"))
      .rejects.toMatchObject({ code: "stale-witness" });
    await expect(runtime.duplicateCollection({ ...witnessOf(view), revision: "old" }, COLLECTION.key, "copy"))
      .rejects.toMatchObject({ code: "stale-witness" });
    expect(client.calls.duplicateCollection).toEqual([]);
  });

  it("rethrows Work's typed name refusal and keeps the live witness", async () => {
    const { runtime, client, view } = await opened();
    const refusal = new FakeDesignerRuntimeError("duplicate_display_name", view.revision);
    refusal.failure.name_failures = [{ reason: "duplicate_display_name", inputs: [{ kind: "table" }], subjects: [], effective_name: "tasks" }];
    client.hooks.duplicateCollection = async () => { throw refusal; };

    await expect(runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "tasks")).rejects.toBe(refusal);
    expect(await runtime.read()).toEqual(view);
  });

  it("requires recovery for an unknown duplicate outcome without replay", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.duplicateCollection = async () => { throw new Error("lost transport"); };

    await expect(runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy")).rejects.toBeInstanceOf(UnknownOperationOutcomeError);
    await expect(runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy")).rejects.toMatchObject({ code: "not-open" });
    expect(client.calls.duplicateCollection).toHaveLength(1);
    // A lost acknowledgement may already have introduced the named copy.
    expect((await runtime.read()).requiresPortableSave).toBe(true);
  });

  it("recovers to the acknowledged copy when its first read fails", async () => {
    const { runtime, client, view } = await opened();
    twoTables(client);
    const query = client.hooks.queryTable!;
    let failCopyOnce = true;
    client.hooks.queryTable = async (key) => {
      if (key === COPY.key && failCopyOnce) { failCopyOnce = false; throw new Error("lost read"); }
      return query(key);
    };

    await expect(runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy")).rejects.toHaveProperty("name", "PublishedProjectionRecoveryError");
    // Work acknowledged the copy, so Refresh lands on it rather than the source.
    expect((await runtime.read()).table.collection.key).toBe(COPY.key);
  });

  it("falls back to Work's default table when the acknowledged copy is gone", async () => {
    const { runtime, client, view } = await opened();
    twoTables(client);
    const query = client.hooks.queryTable!;
    let copyExists = true;
    client.hooks.queryTable = async (key) => {
      if (key === COPY.key) {
        if (copyExists) { copyExists = false; throw new Error("lost read"); }
        throw new FakeDesignerRuntimeError("missing_collection", client.currentRevision);
      }
      return query(key);
    };

    await expect(runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy")).rejects.toHaveProperty("name", "PublishedProjectionRecoveryError");
    // Refresh never gets stuck on a table Work no longer has.
    expect((await runtime.read()).table.collection.key).toBe(COLLECTION.key);
  });

  it("propagates a resident read error that is not a missing collection", async () => {
    const { runtime, client, view } = await opened();
    twoTables(client);
    await runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy");
    // The resident copy is still there; Work's failure must not be read as
    // "the table vanished" and answered with the default table instead.
    client.hooks.queryTable = async () => {
      throw new FakeDesignerRuntimeError("stale_revision", client.currentRevision);
    };

    const before = client.calls.queryTable.length;
    const readFailure = await failure(runtime.read());
    expect(readFailure).toMatchObject({ failure: { code: "stale_revision" } });
    expect(client.calls.queryTable.slice(before)).toEqual([COPY.key]);
  });

  it("does not fall back without a resident collection", async () => {
    const client = new FakeClient();
    // The open was acknowledged, but its first table read failed before any
    // collection became resident.
    client.hooks.queryTable = async () => {
      throw new FakeDesignerRuntimeError("missing_collection", client.currentRevision);
    };
    const kitParts = makeKit(client);
    const runtime = createSheetRuntime(async () => kitParts.kit);

    await expect(runtime.openFiles(FILES)).rejects.toBeInstanceOf(OpenedProjectionRecoveryError);
    const before = client.calls.queryTable.length;
    const readFailure = await failure(runtime.read());
    // With nothing to fall back from, Refresh reports the failure instead of
    // repeating the same default-table query as a "fallback".
    expect(readFailure).toMatchObject({ failure: { code: "missing_collection" } });
    expect(client.calls.queryTable.slice(before)).toEqual([COLLECTION.key]);
  });

  it("rejects without a view when the fallback query fails too", async () => {
    const { runtime, client, view } = await opened();
    twoTables(client);
    await runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "Tasks copy");
    client.hooks.queryTable = async () => {
      throw new FakeDesignerRuntimeError("missing_collection", client.currentRevision);
    };

    const before = client.calls.queryTable.length;
    const readFailure = await failure(runtime.read());
    expect(readFailure).toMatchObject({ failure: { code: "missing_collection" } });
    // Exactly one fallback, and no view: the copy and Work's default are both gone.
    expect(client.calls.queryTable.slice(before)).toEqual([COPY.key, COLLECTION.key]);
  });

  it("reports a wrong-base duplicate receipt as unknown without replay", async () => {
    const { runtime, client, view } = await opened();
    client.hooks.duplicateCollection = async () => ({
      publication: { base_revision: "wrong", resulting_revision: "r2", entities: [], fields: [], affected_calculations: [], schemas: [], schema_fields: [] },
      collection: COPY,
    });

    await expect(runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "copy")).rejects.toBeInstanceOf(UnknownOperationOutcomeError);
    expect(client.calls.duplicateCollection).toHaveLength(1);
  });

  it("refuses a kit without duplicateCollection before dispatch", async () => {
    const { runtime, client, view } = await opened();
    Object.defineProperty(client, "duplicateCollection", { value: undefined });

    await expect(runtime.duplicateCollection(witnessOf(view), COLLECTION.key, "copy")).rejects.toThrow("does not provide table duplication");
    expect(client.calls.duplicateCollection).toEqual([]);
  });
});

// #189: the application seam must preserve this adapter's evidence vocabulary.
describe("#189 scalar/history completion evidence", () => {
  for (const command of ["scalar", "undo", "redo"] as const) {
    const dispatch = (runtime: ReturnType<typeof createSheetRuntime>, view: WorkbookView) => command === "scalar"
      ? runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "250" })
      : runtime.trackerHistory(witnessOf(view), command);
    for (const outcome of ["refused", "unknown"] as const) it(`${command}: ${outcome} never fabricates publication or replays on read`, async () => {
      const { runtime, view, client } = await opened();
      if (command !== "scalar") {
        // Establish the ordinary history admission tail first.
        const edited = await runtime.editConfirmed(witnessOf(view), IMPACT, { kind: "number", input: "8" });
        if (command === "redo") await runtime.trackerHistory(witnessOf(edited.view), "undo");
      }
      const current = await runtime.read();
      const error = outcome === "refused" ? new FakeDesignerRuntimeError("invalid_number", current.revision) : new Error("lost acknowledgement");
      if (command === "scalar") client.hooks.editNumber = async () => { throw error; };
      else client.hooks.trackerCommand = async () => { throw error; };
      const before = client.calls.editNumber + client.calls.trackerCommand.length;
      await expect(dispatch(runtime, current)).rejects.toBeInstanceOf(outcome === "refused" ? FakeDesignerRuntimeError : UnknownOperationOutcomeError);
      expect(await runtime.read()).toEqual(current);
      expect(client.calls.editNumber + client.calls.trackerCommand.length).toBe(before + 1);
    });
  }
});

describe("confirmed changed-cell patches", () => {
  async function queryTableSession(mismatchedRevision = false) {
    const { client, runtime, view: openedView } = await opened();
    const firstRow = openedView.table.rows[0]!;
    const otherRow = { ...firstRow, id: "e2", key: "e2", fields: firstRow.fields.map(field => ({
      ...field, target: { ...field.target, entity: "e2" }, address: `e2.${field.target.field}`,
    })) };
    let fields = firstRow.fields;
    const fullTable = (): TableProjection => ({ ...openedView.table, revision: client.currentRevision,
      columns: openedView.table.columns.map(column => ({ ...column, id: column.key })),
      rows: [{ ...firstRow, fields }, otherRow] });
    client.hooks.queryTable = async () => fullTable();
    client.hooks.queryTableWindow = async (revision, _key, start, count) => {
      const table = fullTable();
      return { ...table, revision: mismatchedRevision ? "wrong" : revision, columns_revision: "c1",
        total_rows: table.rows.length, unfiltered_rows: table.rows.length, start,
        rows: table.rows.slice(start, start + count) };
    };
    const view = await runtime.read();
    client.hooks.editNumber = async () => {
      const publication = await client.editNumber(view.revision, IMPACT, "12");
      fields = [{ ...fields[0]!, stored: { kind: "number", value: 12 } }, ...fields.slice(1)];
      return { ...publication, changed: [fields[0]!] };
    };
    return { client, runtime, view, fullTable };
  }

  it("patches a queryTable scalar edit without a whole-table read and preserves other rows", async () => {
    const { client, runtime, view, fullTable } = await queryTableSession();
    const before = client.calls.queryTable.length;
    expect(view.table.columns.some(column => column.field_type === "date")).toBe(false);
    const result = await runtime.editConfirmed(view, IMPACT, { kind: "number", input: "12" });
    expect(client.calls.queryTable).toHaveLength(before);
    expect(result.view.table).toEqual(fullTable());
    expect(result.view.table.rows[0]!.fields[0]!.stored).toEqual({ kind: "number", value: 12 });
    expect(result.view.table.rows[1]).toBe(view.table.rows[1]);
    expect(result.view.revision).toBe(result.publication.resulting_revision);
    expect(result.view.table.revision).toBe(result.publication.resulting_revision);
  });

  it("reloads after a queryTable load's zero-row window reports another revision", async () => {
    const { client, runtime, view, fullTable } = await queryTableSession(true);
    const before = client.calls.queryTable.length;
    const result = await runtime.editConfirmed(view, IMPACT, { kind: "number", input: "12" });
    expect(client.calls.queryTable).toHaveLength(before + 1);
    expect(result.view.table).toEqual(fullTable());
    expect(result.view.revision).toBe(result.publication.resulting_revision);
  });

  it("patches without a whole-table read and drops display from a queryTable publication", async () => {
    const { client, runtime, view, fullTable } = await queryTableSession();
    const edit = client.hooks.editNumber!;
    client.hooks.editNumber = async () => {
      const publication = await edit();
      return { ...publication, changed: [{ ...publication.changed![0]!, display: "12.00" }] };
    };
    const before = client.calls.queryTable.length;
    const result = await runtime.editConfirmed(view, IMPACT, { kind: "number", input: "12" });
    expect(client.calls.queryTable).toHaveLength(before);
    const { display, ...field } = result.publication.changed![0]!;
    expect(display).toBe("12.00");
    expect(result.view.table.rows[0]!.fields[0]).toEqual(field);
    expect(result.view.table).toEqual(fullTable());
    expect(result.view.revision).toBe(result.publication.resulting_revision);
  });

  it("updates the native-table view even though the last whole-table reply remains unchanged", async () => {
    const { client, runtime, fullTable } = await queryTableSession();
    const tableReplies: TableProjection[] = [];
    client.hooks.queryTable = async () => {
      const table = { ...fullTable(), native_table_profile: true };
      tableReplies.push(table);
      return table;
    };
    const view = await runtime.read();
    const lastTableReply = tableReplies.at(-1)!;
    const queriesBefore = client.calls.queryTable.length;
    const result = await runtime.editConfirmed(view, IMPACT, { kind: "number", input: "12" });

    expect(client.calls.queryTable).toHaveLength(queriesBefore);
    expect(tableReplies.at(-1)).toBe(lastTableReply);
    expect(lastTableReply.rows[0]!.fields[0]!.stored).toEqual({ kind: "number", value: 5 });
    expect(result.view.table.rows[0]!.fields[0]!.stored).toEqual({ kind: "number", value: 12 });
    expect(result.view.table.rows[1]).toBe(view.table.rows[1]);
    expect(result.view.revision).toBe(result.publication.resulting_revision);
    expect(result.view.table).toEqual((await runtime.read()).table);
    expect(client.calls.queryTable).toHaveLength(queriesBefore + 1);
  });

  async function patchSession(windowed = true, initiallyBlank = false) {
    const { client, runtime, view: openedView } = await opened();
    const initialFields = openedView.table.rows[0]!.fields;
    let fields = initiallyBlank ? initialFields.slice(1) : initialFields;
    const fullTable = (): TableProjection => ({ ...openedView.table, revision: client.currentRevision,
      columns: openedView.table.columns.map(column => ({ ...column, id: column.key })),
      rows: [{ ...openedView.table.rows[0]!, fields, ...(fields.some(field => field.target.field === "impact") ? {} : { blank_fields: ["impact"] }) }], column_totals: { impact: 12 } });
    client.hooks.queryTable = async () => {
      if (windowed) throw new FakeDesignerRuntimeError("use_window_query", client.currentRevision);
      return fullTable();
    };
    const windowOf = (revision: string, start: number, count: number): TableWindowProjection => {
      const table = fullTable();
      return { ...table, revision, columns_revision: "c1", total_rows: table.rows.length,
        unfiltered_rows: table.rows.length, start, rows: table.rows.slice(start, start + count) };
    };
    client.hooks.queryTableWindow = async (revision, _key, start, count) => windowOf(revision, start, count);
    const view = await runtime.read();
    client.hooks.editNumber = async () => {
      const publication = await client.editNumber(view.revision, IMPACT, "12");
      fields = [{ ...initialFields[0]!, stored: { kind: "number", value: 12 }, display: "12.00" }, initialFields[1]!];
      return { ...publication, changed: [{ ...fields[0]!, display: "12.00" }] };
    };
    client.calls.queryTable.length = 0;
    client.calls.queryTableWindow.length = 0;
    return { client, runtime, view, windowOf, fullTable };
  }

  it("uses just one zero-row totals window and equals the fake's full read", async () => {
    const { runtime, client, view, fullTable } = await patchSession();
    const result = await runtime.editConfirmed(view, IMPACT, { kind: "number", input: "12" });
    expect(client.calls.queryTable).toEqual([]);
    expect(client.calls.queryTableWindow).toEqual([{ revision: result.view.revision, start: 0, count: 0 }]);
    expect(result.view).toEqual({ ...view, revision: client.currentRevision, table: fullTable() });
    expect(result.view.table.column_totals).toEqual({ impact: 12 });
    expect(result.view.table.rows[0]!.fields[1]).toBe(view.table.rows[0]!.fields[1]);
    expect(await runtime.read()).toEqual(result.view);
  });

  it.each(["absent", "many", "total_rows", "unfiltered_rows", "columns_revision", "collection", "revision", "unknown"])(
    "%s falls back to the existing full read", async reason => {
      const { runtime, client, view, windowOf, fullTable } = await patchSession();
      const edit = client.hooks.editNumber!;
      client.hooks.editNumber = async () => {
        const publication = await edit();
        if (reason === "absent") delete publication.changed;
        if (reason === "many") publication.many = true;
        if (reason === "unknown") publication.changed = [{ ...publication.changed![0]!, target: { entity: "unknown", field: "impact" } }];
        return publication;
      };
      client.hooks.queryTableWindow = async (revision, _key, start, count) => {
        const window = windowOf(revision, start, count);
        if (count !== 0) return window;
        switch (reason) {
          case "total_rows": return { ...window, total_rows: 2 };
          case "unfiltered_rows": return { ...window, unfiltered_rows: 2 };
          case "columns_revision": return { ...window, columns_revision: "c2" };
          case "collection": return { ...window, collection: { ...window.collection, id: "different" } };
          case "revision": return { ...window, revision: "wrong" };
          default: return window;
        }
      };
      const result = await runtime.editConfirmed(view, IMPACT, { kind: "number", input: "12" });
      expect(client.calls.queryTableWindow.at(-1)).toEqual({ revision: result.view.revision, start: 0, count: 256 });
      expect(result.view).toEqual({ ...view, revision: client.currentRevision, table: fullTable() });
      expect(await runtime.read()).toEqual(result.view);
    });

  it("filling an already blank cell uses one zero-row window and equals a full read", async () => {
    const { runtime, client, view, fullTable } = await patchSession(true, true);
    expect(view.table.rows[0]!.blank_fields).toEqual(["impact"]);
    const result = await runtime.editConfirmed(view, IMPACT, { kind: "number", input: "12" });
    expect(client.calls.queryTable).toEqual([]);
    expect(client.calls.queryTableWindow).toEqual([{ revision: result.view.revision, start: 0, count: 0 }]);
    expect(result.view.table).toEqual(fullTable());
    expect(result.view.table.rows[0]).not.toHaveProperty("blank_fields");
    expect(result.view.table.rows[0]!.fields[0]!.display).toBe("12.00");
    expect(await runtime.read()).toEqual(result.view);
  });

  it("uses the next totals window rather than keeping the old totals", async () => {
    const { runtime, client, view, windowOf } = await patchSession();
    client.hooks.queryTableWindow = async (revision, _key, start, count) => ({
      ...windowOf(revision, start, count), column_totals: { impact: 99 },
    });
    const result = await runtime.editConfirmed(view, IMPACT, { kind: "number", input: "12" });
    expect(view.table.column_totals).toEqual({ impact: 12 });
    expect(result.view.table.column_totals).toEqual({ impact: 99 });
  });
});


describe("working-size entry selection", () => {
  it.each(["files", "canonical", "opaque", "work-file", "new"])("requests working size for %s without an ordinary open", async entry => {
    const client = new FakeClient();
    const runtime = createSheetRuntime(async () => makeKit(client).kit);
    const reply = await client.openProject(new ArrayBuffer(4));
    await client.closeProject();
    const working = vi.fn(async () => reply);
    Object.assign(client, { newTableWorkingSize: working, openProjectWorkingSize: working,
      openPortableRoWorkingSize: working, verifyPortableRo: async () => {} });
    const ordinary = vi.spyOn(client, "openProject").mockRejectedValue(new Error("ordinary open"));
    const ordinaryNew = vi.spyOn(client, "newTable").mockRejectedValue(new Error("ordinary new"));
    const ordinaryPortable = vi.fn(async () => { throw new Error("ordinary portable"); });
    Object.assign(client, { openPortableRo: ordinaryPortable });
    // The reply is intentionally ignored: install a resident occurrence for
    // the subsequent authoritative reads, using the fake's existing helper.
    working.mockImplementation(async () => client.openThenLoseReply(new Error("fake open")).catch(() => reply));
    if (entry === "files") await runtime.openFiles(FILES);
    else if (entry === "canonical") await runtime.openCanonical(CANONICAL_FILES);
    else if (entry === "opaque") await runtime.openOpaque(new ArrayBuffer(4));
    else if (entry === "work-file") await runtime.openWorkFile(new ArrayBuffer(4));
    else await runtime.newTable("Working", [{ name: "A", field_type: "text" }]);
    expect(working).toHaveBeenCalledOnce();
    expect(ordinary).not.toHaveBeenCalled();
    expect(ordinaryNew).not.toHaveBeenCalled();
    expect(ordinaryPortable).not.toHaveBeenCalled();
  });

  it.each(["files", "canonical", "opaque", "work-file"])("preserves resident work when %s lacks the working-size capability", async entry => {
    const { runtime, client, view } = await opened();
    Object.assign(client, { openProjectWorkingSize: undefined, openPortableRoWorkingSize: undefined,
      verifyPortableRo: async () => {} });
    const request = entry === "files" ? runtime.openFiles(FILES)
      : entry === "canonical" ? runtime.openCanonical(CANONICAL_FILES)
      : entry === "opaque" ? runtime.openOpaque(new ArrayBuffer(4))
      : runtime.openWorkFile(new ArrayBuffer(4));
    await expect(request).rejects.toThrow(/installed public core kit does not provide/);
    expect(await runtime.read()).toEqual(view);
  });

  it("requires the working-size New capability", async () => {
    const client = new FakeClient();
    Object.assign(client, { newTableWorkingSize: undefined });
    const runtime = createSheetRuntime(async () => makeKit(client).kit);
    await expect(runtime.newTable("Working", [{ name: "A", field_type: "text" }]))
      .rejects.toThrow(/installed public core kit does not provide/);
    expect(client.calls.newTable).toEqual([]);
  });
});
