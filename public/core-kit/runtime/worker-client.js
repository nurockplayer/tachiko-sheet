import { projectTransferFromEntries } from "../host/project-transfer.js";
import { isCapacityFailure } from "./protocol.js";
import { DesignerRuntimeError, } from "./client.js";
function a1WireGeometry(geometry) {
    return {
        header_row: geometry.headerRow,
        rows: geometry.rows,
        columns: geometry.columns,
        ...(geometry.sheets === undefined ? {} : {
            sheets: Object.fromEntries(Object.entries(geometry.sheets).map(([name, sheet]) => [
                name,
                { collection_id: sheet.collectionId, header_row: sheet.headerRow, rows: sheet.rows, columns: sheet.columns },
            ])),
        }),
    };
}
export class WorkerDesignerClient {
    #worker;
    #pending = new Map();
    #nextId = 1;
    constructor(createWorker) {
        this.#worker = createWorker();
        this.#worker.addEventListener("message", (event) => {
            const pending = this.#pending.get(event.data.id);
            if (pending === undefined)
                return;
            this.#pending.delete(event.data.id);
            if (event.data.status === "error") {
                if (event.data.error.code === "capacity_exceeded" && !isCapacityFailure(event.data.error)) {
                    pending.reject(new Error("Invalid Worker capacity failure."));
                    return;
                }
                pending.reject(new DesignerRuntimeError(event.data.error));
            }
            else {
                pending.resolve(event.data);
            }
        });
        this.#worker.addEventListener("error", (event) => {
            const error = new Error(event.message || "The Designer Worker stopped unexpectedly.");
            for (const pending of this.#pending.values())
                pending.reject(error);
            this.#pending.clear();
        });
    }
    async newTracker() {
        return expectResponse("opened", await this.#command({ type: "new_tracker", occurrence_id: freshOccurrenceId() }));
    }
    /** Create a Tracker whose session profile is the working-size one. */
    async newTrackerWorkingSize() {
        return expectResponse("opened_window", await this.#command({ type: "new_tracker", occurrence_id: freshOccurrenceId(), profile: "working_size" }));
    }
    async #spreadsheet(operation, bytes = new ArrayBuffer(0)) {
        const copy = bytes.slice(0);
        return this.#send({ id: this.#claimId(), kind: "spreadsheet", operation, bytes: copy }, [copy]);
    }
    async inspectSpreadsheet(bytes, format, csvOptions, profile) {
        const reply = await this.#spreadsheet({ type: "inspect", format, csv_options: csvOptions, ...(profile === undefined ? {} : { profile }) }, bytes);
        if (reply.status !== "ok")
            throw new Error("Expected spreadsheet inspection.");
        return expectResponse("import_preview", reply.response);
    }
    async importSpreadsheet(bytes, format, csvOptions, selection, validate) {
        const occurrence_id = freshOccurrenceId();
        // Read the selection at each phase: validate may change it before install.
        const operation = (install) => {
            const { worksheet_name, source_filename, ...columns } = selection;
            return { type: "import", format, csv_options: csvOptions, selection: columns, worksheet_name, source_filename, occurrence_id, install };
        };
        const preview = await this.#spreadsheet(operation(false), bytes);
        if (preview.status !== "ok")
            throw new Error("Expected spreadsheet import preview.");
        const candidate = expectResponse("imported", preview.response);
        validate?.(candidate);
        const reply = await this.#spreadsheet(operation(true), bytes);
        if (reply.status !== "ok")
            throw new Error("Expected spreadsheet import.");
        return expectResponse("imported", reply.response);
    }
    async importSpreadsheetWorkingSize(bytes, format, csvOptions, selection, validate) {
        const occurrence_id = freshOccurrenceId();
        // Read the selection at each phase: validate may change it before install.
        const operation = (install) => {
            const { worksheet_name, source_filename, ...columns } = selection;
            return { type: "import", format, csv_options: csvOptions, selection: columns, worksheet_name, source_filename, occurrence_id, install, profile: "working_size" };
        };
        const preview = await this.#spreadsheet(operation(false), bytes);
        if (preview.status !== "ok")
            throw new Error("Expected spreadsheet import preview.");
        const candidate = expectResponse("imported_window", preview.response);
        validate?.(candidate);
        const reply = await this.#spreadsheet(operation(true), bytes);
        if (reply.status !== "ok")
            throw new Error("Expected spreadsheet import.");
        return expectResponse("imported_window", reply.response);
    }
    async inspectImportedProject(bytes, metadata) {
        const reply = await this.#spreadsheet({ type: "inspect_project", metadata }, bytes);
        if (reply.status !== "ok")
            throw new Error("Expected imported project inspection.");
        return expectResponse("opened", reply.response);
    }
    async openImportedProject(bytes, metadata) {
        const reply = await this.#spreadsheet({ type: "open_project", occurrence_id: freshOccurrenceId(), metadata }, bytes);
        if (reply.status !== "ok")
            throw new Error("Expected imported project open.");
        return expectResponse("opened", reply.response);
    }
    async inspectImportedProjectWorkingSize(bytes, metadata) {
        const reply = await this.#spreadsheet({ type: "inspect_project", metadata, profile: "working_size" }, bytes);
        if (reply.status !== "ok")
            throw new Error("Expected imported project inspection.");
        return expectResponse("opened_window", reply.response);
    }
    async openImportedProjectWorkingSize(bytes, metadata) {
        const reply = await this.#spreadsheet({ type: "open_project", occurrence_id: freshOccurrenceId(), metadata, profile: "working_size" }, bytes);
        if (reply.status !== "ok")
            throw new Error("Expected imported project open.");
        return expectResponse("opened_window", reply.response);
    }
    async reopenImportedXlsxWorkingSize(expected) {
        const reply = await this.#spreadsheet({
            type: "reopen_imported_xlsx_working_size", expected, occurrence_id: freshOccurrenceId(),
        });
        if (reply.status !== "ok")
            throw new Error("Expected working-size XLSX reopen.");
        return expectResponse("opened_window", reply.response);
    }
    async exportSpreadsheet(expectedRevision, metadata, format, collection) {
        const reply = await this.#spreadsheet({ type: "export", expected_revision: expectedRevision, metadata, format, collection });
        if (reply.status !== "spreadsheet_exported")
            throw new Error("Expected spreadsheet export.");
        return reply.export;
    }
    async exportSpreadsheetOverwrite(expected) {
        const reply = await this.#spreadsheet({ type: "export_xlsx_overwrite", expected });
        if (reply.status !== "spreadsheet_exported")
            throw new Error("Expected XLSX overwrite export.");
        return reply.export;
    }
    async exportNativeTablesSpreadsheet(expectedRevision, collection, format) {
        const reply = await this.#spreadsheet({ type: "export_native_tables", expected_revision: expectedRevision, collection, format });
        if (reply.status !== "spreadsheet_exported")
            throw new Error("Expected native tables spreadsheet export.");
        return reply.export;
    }
    async exportNativeTrackerSpreadsheet(expectedRevision, presentation, format) {
        const reply = await this.#spreadsheet({ type: "export_native_tracker", expected_revision: expectedRevision, presentation, format });
        if (reply.status !== "spreadsheet_exported")
            throw new Error("Expected native Tracker spreadsheet export.");
        return reply.export;
    }
    async exportNativeBudgetSpreadsheet(expectedRevision, presentation, format) {
        const reply = await this.#spreadsheet({ type: "export_native_budget", expected_revision: expectedRevision, presentation, format });
        if (reply.status !== "spreadsheet_exported")
            throw new Error("Expected native Budget spreadsheet export.");
        return reply.export;
    }
    async translateA1Formula(input) {
        return expectResponse("a1_translation", await this.#command({ type: "translate_a1_formula",
            expected_revision: input.expectedRevision, collection_id: input.collectionId,
            row_entity_id: input.rowEntityId, target_field_id: input.targetFieldId,
            text: input.text, geometry: a1WireGeometry(input.geometry),
        }));
    }
    async renderA1Formula(input) {
        return expectResponse("a1_translation", await this.#command({ type: "render_a1_formula",
            expected_revision: input.expectedRevision, collection_id: input.collectionId,
            row_entity_id: input.rowEntityId, target_field_id: input.targetFieldId,
            geometry: a1WireGeometry(input.geometry),
        }));
    }
    async previewCleanup(expectedRevision, operation) {
        return expectResponse("cleanup_preview", await this.#command({ type: "preview_cleanup", expected_revision: expectedRevision, operation }));
    }
    async commitCleanup(expectedRevision, previewId) {
        return expectResponse("published", await this.#command({ type: "commit_cleanup", expected_revision: expectedRevision, preview_id: previewId }));
    }
    async newBudget() {
        return expectResponse("opened", await this.#command({ type: "new_budget", occurrence_id: freshOccurrenceId() }));
    }
    /** Create a Budget whose session profile is the working-size one. */
    async newBudgetWorkingSize() {
        return expectResponse("opened_window", await this.#command({ type: "new_budget", occurrence_id: freshOccurrenceId(), profile: "working_size" }));
    }
    async newBlankWorkbook() {
        return expectResponse("opened_window", await this.#command({ type: "new_blank_workbook", occurrence_id: freshOccurrenceId(), profile: "working_size" }));
    }
    async promoteFirstRowToHeaders(expectedRevision, collection) {
        return this.trackerCommand({ type: "promote_first_row_to_headers", expected_revision: expectedRevision, collection });
    }
    async writeCellAt(expectedRevision, collection, row, column, input) {
        return this.trackerCommand({ type: "write_cell_at", expected_revision: expectedRevision, collection, row, column, input });
    }
    async pasteCellsAt(expectedRevision, collection, row, column, rows) {
        return this.trackerCommand({ type: "paste_cells_at", expected_revision: expectedRevision, collection, row, column, rows });
    }
    async moveCellsAt(expectedRevision, collection, moves) {
        return this.trackerCommand({ type: "move_cells_at", expected_revision: expectedRevision, collection, moves });
    }
    async autoSum(expectedRevision, selection) {
        return expectResponse("auto_sum", await this.#command({ ...selection, type: "auto_sum", expected_revision: expectedRevision }));
    }
    async newTable(name, columns) {
        return expectResponse("opened", await this.#command({ type: "new_table", occurrence_id: freshOccurrenceId(), name, columns }));
    }
    /** Create a table whose session profile is the working-size one. */
    async newTableWorkingSize(name, columns) {
        return expectResponse("opened_window", await this.#command({ type: "new_table", occurrence_id: freshOccurrenceId(), name, columns, profile: "working_size" }));
    }
    async rangeToTable(expectedRevision, range, name, hasHeader) {
        return expectResponse("duplicated", await this.#command({ type: "range_to_table", expected_revision: expectedRevision, range, name, has_header: hasHeader }));
    }
    async duplicateCollection(expectedRevision, collection, name, columnNames, toIndex) {
        const columns = columnNames === undefined ? {} : { column_names: columnNames };
        const copy = { expected_revision: expectedRevision, collection, name, ...columns };
        return expectResponse("duplicated", await this.#command(toIndex === undefined
            ? { type: "duplicate_collection", ...copy }
            : { type: "duplicate_collection_at", ...copy, to_index: toIndex }));
    }
    async moveCollection(expectedRevision, collection, toIndex) {
        return this.trackerCommand({ type: "move_collection", expected_revision: expectedRevision, collection, to_index: toIndex });
    }
    async deleteTable(expectedRevision, collection) {
        return expectResponse("published", await this.#command({ type: "delete_table", expected_revision: expectedRevision, collection }));
    }
    async addTable(expectedRevision, name, columns) {
        return expectResponse("duplicated", await this.#command({ type: "add_table", expected_revision: expectedRevision, name, columns }));
    }
    async renameTable(expectedRevision, collection, name) {
        return this.trackerCommand({ type: "rename_table", expected_revision: expectedRevision, collection, name });
    }
    /** Forward typed commands, including insert_row position, unchanged to Rust. */
    async trackerCommand(request) {
        return expectResponse("published", await this.#command(request));
    }
    async editAuto(expectedRevision, target, input, dateOrder) {
        return expectResponse("published", await this.#command({ type: "edit_scalar", expected_revision: expectedRevision, target, input: { kind: "auto", input, ...(dateOrder === undefined ? {} : { date_order: dateOrder }) } }));
    }
    async clearField(expectedRevision, target) {
        return expectResponse("published", await this.#command({ type: "edit_scalar", expected_revision: expectedRevision, target, input: { kind: "clear" } }));
    }
    async changeColumnType(expectedRevision, collection, field, fieldType) {
        return this.trackerCommand({ type: "change_column_type", expected_revision: expectedRevision, collection, field, field_type: fieldType });
    }
    async setColumnRequiredness(expectedRevision, collection, field, required) {
        return this.trackerCommand({ type: "set_column_requiredness", expected_revision: expectedRevision, collection, field, required });
    }
    async setColumnConstraint(expectedRevision, collection, field, constraint) {
        return this.trackerCommand({ type: "set_column_constraint", expected_revision: expectedRevision, collection, field, constraint });
    }
    async setColumnNumberFormat(expectedRevision, collection, field, numberFormat) {
        return this.trackerCommand({ type: "set_column_number_format", expected_revision: expectedRevision, collection, field, number_format: numberFormat });
    }
    async setColumnDateFormat(expectedRevision, collection, field, dateFormat) {
        return this.trackerCommand({ type: "set_column_date_format", expected_revision: expectedRevision, collection, field, date_format: dateFormat });
    }
    async setColumnAlignment(expectedRevision, collection, field, alignment) {
        return this.trackerCommand({ type: "set_column_alignment", expected_revision: expectedRevision, collection, field, alignment });
    }
    async setColumnWrap(expectedRevision, collection, field, wrap) {
        return this.trackerCommand({ type: "set_column_wrap", expected_revision: expectedRevision, collection, field, wrap });
    }
    async setCellStyle(expectedRevision, collection, entities, fields, changes) {
        return this.trackerCommand({ type: "set_cell_style", expected_revision: expectedRevision, collection, entities, fields, changes });
    }
    async setCellStyleRange(expectedRevision, collection, row, rowCount, fields, changes) {
        return this.trackerCommand({ type: "set_cell_style_range", expected_revision: expectedRevision, collection, row, row_count: rowCount, fields, changes });
    }
    async setTableVisibility(expectedRevision, collection, entities, fields, hidden) {
        return this.trackerCommand({ type: "set_table_visibility", expected_revision: expectedRevision, collection, entities, fields, hidden });
    }
    async setColumnWidth(expectedRevision, collection, field, width) {
        return this.trackerCommand({ type: "set_column_width", expected_revision: expectedRevision, collection, field, width });
    }
    async moveColumn(expected, collection, field, toIndex) {
        return this.trackerCommand({ type: "move_column", expected_revision: expected, collection, field, to_index: toIndex });
    }
    async bootstrap() {
        return expectResponse("bootstrap", await this.#command({
            type: "bootstrap",
            occurrence_id: freshOccurrenceId(),
        }));
    }
    /** Recover the current imported mapping without reopening saved bytes. */
    async inspectCurrentProject() {
        return expectResponse("project_inspected", await this.#command({ type: "inspect_project" }));
    }
    async queryCapacity(expectedRevision) {
        return expectResponse("capacity", await this.#command(expectedRevision === undefined
            ? { type: "query_capacity" }
            : { type: "query_capacity", expected_revision: expectedRevision }));
    }
    async inspectProject(bytes) {
        // Inspection preserves the caller's bytes for the subsequent accepted open.
        const candidateBytes = bytes.slice(0);
        const reply = await this.#send({ id: this.#claimId(), kind: "inspect_project", bytes: candidateBytes }, [candidateBytes]);
        if (reply.status !== "ok") {
            throw new Error(`Expected project inspection response, received '${reply.status}'.`);
        }
        return expectResponse("opened", reply.response);
    }
    async inspectProjectWorkingSize(bytes) {
        // Inspection preserves the caller's bytes for the subsequent accepted open.
        const candidateBytes = bytes.slice(0);
        const reply = await this.#send({ id: this.#claimId(), kind: "inspect_project", profile: "working_size", bytes: candidateBytes }, [candidateBytes]);
        if (reply.status !== "ok") {
            throw new Error(`Expected project inspection response, received '${reply.status}'.`);
        }
        return expectResponse("opened_window", reply.response);
    }
    async openProject(bytes) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "open_project",
            occurrence_id: freshOccurrenceId(),
            bytes,
        }, [bytes]);
        if (reply.status !== "ok") {
            throw new Error(`Expected project open response, received '${reply.status}'.`);
        }
        return expectResponse("opened", reply.response);
    }
    async openProjectWorkingSize(bytes) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "open_project",
            occurrence_id: freshOccurrenceId(),
            profile: "working_size",
            bytes,
        }, [bytes]);
        if (reply.status !== "ok") {
            throw new Error(`Expected project open response, received '${reply.status}'.`);
        }
        return expectResponse("opened_window", reply.response);
    }
    async openCanonicalTree(files) {
        return this.openProject(projectTransferFromEntries(files));
    }
    async openCanonicalTreeWorkingSize(files) {
        return this.openProjectWorkingSize(projectTransferFromEntries(files));
    }
    async openLocalDocument(bytes) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "open_local_document",
            occurrence_id: freshOccurrenceId(),
            bytes,
        }, [bytes]);
        if (reply.status !== "ok") {
            throw new Error(`Expected local document open response, received '${reply.status}'.`);
        }
        return expectResponse("opened", reply.response);
    }
    async openLocalDocumentWorkingSize(bytes) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "open_local_document",
            occurrence_id: freshOccurrenceId(),
            profile: "working_size",
            bytes,
        }, [bytes]);
        if (reply.status !== "ok") {
            throw new Error(`Expected local document open response, received '${reply.status}'.`);
        }
        return expectResponse("opened_window", reply.response);
    }
    async exportProject(expectedRevision, metadata) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "export_project",
            expected_revision: expectedRevision,
            ...(metadata === undefined ? {} : { metadata }),
        });
        if (reply.status !== "project_exported") {
            throw new Error(`Expected project export, received '${reply.status}'.`);
        }
        return reply.export;
    }
    async exportProjectV3(expectedRevision, metadata) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "export_project_v3",
            expected_revision: expectedRevision,
            ...(metadata === undefined ? {} : { metadata }),
        });
        if (reply.status !== "project_exported") {
            throw new Error(`Expected project export, received '${reply.status}'.`);
        }
        return reply.export;
    }
    async exportCanonicalTree(expectedRevision) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "export_canonical_tree",
            expected_revision: expectedRevision,
        });
        if (reply.status !== "canonical_tree_exported") {
            throw new Error(`Expected canonical tree export, received '${reply.status}'.`);
        }
        return reply.export;
    }
    async exportPortableRo(expectedRevision, metadata) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "export_portable_ro",
            expected_revision: expectedRevision,
            ...(metadata === undefined ? {} : { metadata }),
        });
        if (reply.status !== "portable_ro_exported") {
            throw new Error(`Expected portable .ro export, received '${reply.status}'.`);
        }
        return reply.export;
    }
    async verifyPortableRo(bytes) {
        const copy = bytes.slice(0);
        const reply = await this.#send({ id: this.#claimId(), kind: "verify_portable_ro", bytes: copy }, [copy]);
        if (reply.status !== "ok" || reply.response.type !== "portable_ro_verified" || !reply.response.payload.accepted) {
            throw new Error(`Expected portable .ro verification, received '${reply.status}'.`);
        }
    }
    async openPortableRo(bytes) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "open_portable_ro",
            occurrence_id: freshOccurrenceId(),
            bytes,
        }, [bytes]);
        if (reply.status !== "ok") {
            throw new Error(`Expected portable .ro open response, received '${reply.status}'.`);
        }
        return expectResponse("opened", reply.response);
    }
    async openPortableRoWorkingSize(bytes) {
        const reply = await this.#send({
            id: this.#claimId(),
            kind: "open_portable_ro",
            occurrence_id: freshOccurrenceId(),
            profile: "working_size",
            bytes,
        }, [bytes]);
        if (reply.status !== "ok") {
            throw new Error(`Expected portable .ro open response, received '${reply.status}'.`);
        }
        return expectResponse("opened_window", reply.response);
    }
    async observeOccurrence() {
        const reply = await this.#send({ id: this.#claimId(), kind: "observe_occurrence" });
        if (reply.status !== "ok") {
            throw new Error(`Expected occurrence observation, received '${reply.status}'.`);
        }
        return expectResponse("occurrence_observed", reply.response);
    }
    async closeProject() {
        const reply = await this.#send({ id: this.#claimId(), kind: "close_project" });
        if (reply.status !== "closed") {
            throw new Error(`Expected project close, received '${reply.status}'.`);
        }
    }
    async queryTable(collection) {
        return expectResponse("table", await this.#command({ type: "query_table", collection }));
    }
    async queryTableWindow(expectedRevision, collection, view, start, count, options) {
        return expectResponse("table_window", await this.#command({
            type: "query_table_window",
            expected_revision: expectedRevision,
            collection,
            view,
            start,
            count,
            ...(options?.display === undefined ? {} : { display: options.display }),
        }));
    }
    async locateInView(expectedRevision, collection, view, entity) {
        return expectResponse("located_in_view", await this.#command({
            type: "locate_in_view",
            expected_revision: expectedRevision,
            collection,
            view,
            entity,
        }));
    }
    async queryDistinctValues(expectedRevision, collection, view, field, limit) {
        return expectResponse("distinct_values", await this.#command({
            type: "query_distinct_values",
            expected_revision: expectedRevision,
            collection,
            view,
            field,
            limit,
        }));
    }
    async findInView(expectedRevision, collection, view, query, fields, from, direction) {
        return expectResponse("found_in_view", await this.#command({
            type: "find_in_view",
            expected_revision: expectedRevision,
            collection,
            view,
            query,
            fields,
            ...(from === undefined ? {} : { from }),
            direction,
        }));
    }
    async querySelectionStatistics(expectedRevision, targets) {
        return expectResponse("selection_statistics", await this.#command({
            type: "query_selection_statistics",
            expected_revision: expectedRevision,
            targets,
        }));
    }
    async querySelectionRangeStatistics(expectedRevision, range) {
        return expectResponse("selection_statistics", await this.#command({
            type: "query_selection_statistics",
            expected_revision: expectedRevision,
            range,
        }));
    }
    async queryColumnTotals(expectedRevision, collection, entities) {
        return expectResponse("column_totals", await this.#command({
            type: "query_column_totals",
            expected_revision: expectedRevision,
            collection,
            entities,
        }));
    }
    async queryViewTotals(expectedRevision, collection, view) {
        return expectResponse("column_totals", await this.#command({
            type: "query_view_totals",
            expected_revision: expectedRevision,
            collection,
            view,
        }));
    }
    async queryGroupTotals(expectedRevision, collection, dimensions, measures, scope) {
        return expectResponse("group_totals", await this.#command({
            type: "query_group_totals",
            expected_revision: expectedRevision,
            collection,
            dimensions,
            measures,
            scope,
        }));
    }
    async queryFields(expectedRevision, fields) {
        return expectResponse("fields", await this.#command({
            type: "query_fields",
            expected_revision: expectedRevision,
            fields,
        }));
    }
    async explainField(expectedRevision, target) {
        return expectResponse("field_explanation", await this.#command({
            type: "explain_field",
            expected_revision: expectedRevision,
            target,
        }));
    }
    async createKeyedGroupedSum(expectedRevision, definition) {
        return expectResponse("keyed_grouped_sum_published", await this.#command({ type: "create_keyed_grouped_sum", expected_revision: expectedRevision, definition }));
    }
    async queryKeyedGroupedSum(definitionId) {
        return expectResponse("keyed_grouped_sum", await this.#command({ type: "query_keyed_grouped_sum", definition_id: definitionId }));
    }
    async editNumber(expectedRevision, target, input) {
        return expectResponse("published", await this.#command({
            type: "edit_scalar",
            expected_revision: expectedRevision,
            target,
            input: { kind: "number", input },
        }));
    }
    async editText(expectedRevision, target, value) {
        return expectResponse("published", await this.#command({
            type: "edit_scalar",
            expected_revision: expectedRevision,
            target,
            input: { kind: "text", value },
        }));
    }
    async editBoolean(expectedRevision, target, value) {
        return expectResponse("published", await this.#command({
            type: "edit_scalar",
            expected_revision: expectedRevision,
            target,
            input: { kind: "boolean", value },
        }));
    }
    async editDate(expectedRevision, target, value) {
        return expectResponse("published", await this.#command({
            type: "edit_scalar",
            expected_revision: expectedRevision,
            target,
            input: { kind: "date", value },
        }));
    }
    async copyFormula(expectedRevision, request) {
        return expectResponse("published", await this.#command({ ...request, type: "copy_formula", expected_revision: expectedRevision }));
    }
    async copyFormulaAt(expectedRevision, request) {
        return expectResponse("published", await this.#command({ ...request, type: "copy_formula_at", expected_revision: expectedRevision }));
    }
    async updateFormula(expectedRevision, target, source, authored) {
        return expectResponse("published", await this.#command({
            type: "formula_update", expected_revision: expectedRevision, target, source,
            ...(authored === undefined ? {} : { authored: { text: authored.text, geometry: a1WireGeometry(authored.geometry) } }),
        }));
    }
    close() {
        this.#worker.terminate();
        const error = new Error("The Designer runtime was closed.");
        for (const pending of this.#pending.values())
            pending.reject(error);
        this.#pending.clear();
    }
    async #command(request) {
        const reply = await this.#send({ id: this.#claimId(), kind: "command", request });
        if (reply.status !== "ok") {
            throw new Error(`Expected command response, received '${reply.status}'.`);
        }
        return reply.response;
    }
    #claimId() {
        const id = this.#nextId;
        this.#nextId += 1;
        return id;
    }
    #send(message, transfer = []) {
        return new Promise((resolve, reject) => {
            this.#pending.set(message.id, { resolve, reject });
            this.#worker.postMessage(message, transfer);
        });
    }
}
export function freshOccurrenceId() {
    if (typeof crypto.randomUUID === "function")
        return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function expectResponse(type, response) {
    if (response.type !== type) {
        throw new Error(`Expected '${type}' response, received '${response.type}'.`);
    }
    // Validate the additive optional-field metadata without normalizing the
    // sparse Rust payload (or fabricating empty Text for absent slots).
    switch (response.type) {
        case "project_inspected":
            if (response.payload.import_metadata !== undefined)
                validateImportMetadata(response.payload.import_metadata);
            break;
        case "table":
            validateTablePresence(response.payload);
            break;
        case "table_window":
            validateTablePresence(response.payload);
            break;
        case "located_in_view":
            validateLocatedInView(response.payload);
            break;
        case "selection_statistics":
            validateSelectionStatistics(response.payload);
            break;
        case "column_totals":
            validateColumnTotals(response.payload);
            break;
        case "group_totals":
            validateGroupTotals(response.payload);
            break;
        case "opened":
            validateTablePresence(response.payload.table);
            break;
        case "opened_window":
            validateTablePresence(response.payload.window);
            break;
        case "imported":
            validateTablePresence(response.payload.opened.table);
            break;
        case "imported_window":
            validateTablePresence(response.payload.opened.window);
            break;
        case "fields":
            response.payload.fields.forEach(validateFieldPresence);
            break;
        case "published":
            validatePublication(response.payload);
            break;
        case "auto_sum":
        case "duplicated":
        case "keyed_grouped_sum_published":
            validatePublication(response.payload.publication);
            break;
        case "field_explanation":
            validateFieldPresence(response.payload.value);
            response.payload.direct_dependencies.forEach(dependency => validateFieldPresence(dependency.value));
            break;
        case "cleanup_preview":
            response.payload.changes.forEach(change => { if (change.before !== null)
                validateFieldPresence(change.before); });
            break;
        case "capacity":
            validateCapacity(response.payload);
            break;
    }
    return "payload" in response ? response.payload : undefined;
}
function validatePublication(publication) {
    publication.changed?.forEach(validateFieldPresence);
    if (publication.import_metadata !== undefined)
        validateImportMetadata(publication.import_metadata);
}
function validateImportMetadata(metadata) {
    const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
    const nullableString = (value) => value === null || typeof value === "string";
    const style = (value) => record(value) &&
        nullableString(value.number_format) && nullableString(value.fill) && nullableString(value.alignment) &&
        typeof value.bold === "boolean" && typeof value.wrap === "boolean" && typeof value.border === "boolean";
    if (!record(metadata) || (metadata.version !== 1 && metadata.version !== 2) || !Array.isArray(metadata.sheets)) {
        throw new Error("Invalid Worker import metadata.");
    }
    const version = metadata.version;
    for (const sheet of metadata.sheets) {
        if (!record(sheet) || typeof sheet.schema_id !== "string" || typeof sheet.name !== "string" ||
            typeof sheet.has_header !== "boolean" || !Array.isArray(sheet.columns)) {
            throw new Error("Invalid Worker import metadata.");
        }
        const columns = sheet.columns;
        if (!columns.every(column => record(column) &&
            typeof column.field_id === "string" && typeof column.name === "string" &&
            (version === 2 || column.width === null || (typeof column.width === "number" && Number.isFinite(column.width)))) ||
            (version === 1 && (!Array.isArray(sheet.rows) || !sheet.rows.every((row) => record(row) && typeof row.entity_id === "string" && Array.isArray(row.styles) &&
                row.styles.length === columns.length && row.styles.every(style))))) {
            throw new Error("Invalid Worker import metadata.");
        }
    }
}
const CAPACITY_LIMITS = [
    "collections", "table_fields", "table_rows", "total_entities", "populated_cells",
    "formulas", "formula_ast_nodes", "dependency_edges",
];
function validateCapacity(capacity) {
    const nonnegativeInteger = (value) => Number.isSafeInteger(value) && value >= 0;
    if (capacity === null || typeof capacity !== "object" ||
        typeof capacity.revision !== "string" ||
        capacity.usage === null || typeof capacity.usage !== "object" ||
        capacity.limits === null || typeof capacity.limits !== "object") {
        throw new Error("Invalid Worker capacity projection.");
    }
    const usage = capacity.usage;
    const limits = capacity.limits;
    const usageCounts = [usage.collections, usage.total_entities, usage.populated_cells, usage.formulas,
        usage.formula_ast_nodes, usage.dependency_edges];
    if (!usageCounts.every(nonnegativeInteger) || !CAPACITY_LIMITS.every(limit => nonnegativeInteger(limits[limit])) ||
        usage.tables === null || typeof usage.tables !== "object" || Array.isArray(usage.tables)) {
        throw new Error("Invalid Worker capacity projection.");
    }
    for (const table of Object.values(usage.tables)) {
        if (table === null || typeof table !== "object" ||
            !nonnegativeInteger(table.rows) || !nonnegativeInteger(table.fields)) {
            throw new Error("Invalid Worker capacity projection.");
        }
    }
}
function validateCalculatedResult(result) {
    if (result !== null && typeof result === "object" && !Array.isArray(result)) {
        const tagged = result;
        switch (tagged.kind) {
            case "number":
                if (typeof tagged.value === "number" && Number.isFinite(tagged.value))
                    return;
                break;
            case "text":
                if (typeof tagged.value === "string")
                    return;
                break;
            case "boolean":
                if (typeof tagged.value === "boolean")
                    return;
                break;
            case "reference":
                if (typeof tagged.entity === "string")
                    return;
                break;
            case "date": {
                if (typeof tagged.value !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(tagged.value))
                    break;
                const date = new Date(`${tagged.value}T00:00:00Z`);
                if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === tagged.value)
                    return;
                break;
            }
        }
    }
    throw new Error("Invalid Worker calculated result.");
}
function validateFieldPresence(field) {
    // An absent result means Number; preserve the compact numeric wire payload.
    if (field.calculated?.status === "value" && field.calculated.result !== undefined) {
        validateCalculatedResult(field.calculated.result);
    }
    if (field.blank !== undefined && typeof field.blank !== "boolean") {
        throw new Error("Invalid Worker field blank flag.");
    }
    if (field.blank === true && (field.stored !== null || field.formula !== null || field.calculated !== null)) {
        throw new Error("Invalid Worker blank field payload.");
    }
    // Presence is the stored literal/reference or formula definition, independent
    // of whether calculation succeeded. Absence must be explicit blank:true.
    if (field.blank !== true && field.stored == null && field.formula == null) {
        throw new Error("Invalid Worker non-blank field payload.");
    }
}
const byteOrder = new TextEncoder();
function compareBytes(left, right) {
    const length = Math.min(left.length, right.length);
    for (let index = 0; index < length; index += 1) {
        if (left[index] !== right[index])
            return left[index] < right[index] ? -1 : 1;
    }
    return Math.sign(left.length - right.length);
}
/** Mirrors the semantic declaration: unique literals in strict byte order. */
function strictlyByteOrdered(values) {
    let previous;
    for (const value of values) {
        const bytes = byteOrder.encode(value);
        if (previous !== undefined && compareBytes(previous, bytes) >= 0)
            return false;
        previous = bytes;
    }
    return true;
}
function validateColumnConstraint(column) {
    const constraint = column.constraint;
    if (constraint === undefined)
        return;
    if (constraint.kind === "text_literal_set") {
        if (column.field_type !== "text" ||
            !Array.isArray(constraint.values) || constraint.values.length === 0 ||
            !constraint.values.every(value => typeof value === "string") ||
            !strictlyByteOrdered(constraint.values) ||
            !Array.isArray(column.dropdown_options) ||
            column.dropdown_options.length !== constraint.values.length ||
            column.dropdown_options.some((value, index) => value !== constraint.values[index])) {
            throw new Error("Invalid Worker column constraint.");
        }
        return;
    }
    if (constraint.kind === "number_inclusive_range") {
        if (column.field_type !== "number" ||
            !Number.isFinite(constraint.min) || !Number.isFinite(constraint.max) ||
            constraint.min > constraint.max) {
            throw new Error("Invalid Worker column constraint.");
        }
        return;
    }
    throw new Error("Invalid Worker column constraint.");
}
function validateColumnNumberFormat(column) {
    const format = column.number_format;
    if (format === undefined)
        return;
    if (format === null || typeof format !== "object") {
        throw new Error("Invalid Worker column number format.");
    }
    const kind = format.kind;
    // Mirror Rust's closed wire: exact member sets on the format and each kind.
    const exactKeys = (value, keys) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
    const validKind = kind !== null && typeof kind === "object" && (((kind.type === "plain" || kind.type === "percent") && exactKeys(kind, ["type"])) ||
        (kind.type === "currency" && exactKeys(kind, ["type", "code"]) &&
            typeof kind.code === "string" && /^[A-Z]{3}$/.test(kind.code)) ||
        (kind.type === "time" && exactKeys(kind, ["type", "pattern"]) &&
            typeof kind.pattern === "string" && ["h:mm", "hh:mm", "hh:mm:ss", "[h]:mm", "[h]:mm:ss"].includes(kind.pattern) &&
            format.decimals === 0 && format.thousands_separator === false));
    if ((column.field_type !== "number" && column.field_type !== "auto") ||
        !exactKeys(format, ["decimals", "kind", "thousands_separator"]) ||
        !Number.isInteger(format.decimals) ||
        format.decimals < 0 || format.decimals > 10 || typeof format.thousands_separator !== "boolean" || !validKind) {
        throw new Error("Invalid Worker column number format.");
    }
}
function validateSelectionStatistics(stats) {
    for (const count of [stats.count, stats.numerical_count, stats.error_count]) {
        if (!Number.isInteger(count) || count < 0) {
            throw new Error("Invalid Worker selection statistics count.");
        }
    }
    for (const value of [stats.sum, stats.average, stats.min, stats.max]) {
        if (value !== null && !Number.isFinite(value)) {
            throw new Error("Invalid Worker selection statistic.");
        }
    }
}
function validateColumnTotals(totals) {
    if (!Number.isInteger(totals.rows) || totals.rows < 0) {
        throw new Error("Invalid Worker column totals row count.");
    }
    for (const total of Object.values(totals.column_totals)) {
        if (total !== null && !Number.isFinite(total)) {
            throw new Error("Invalid Worker column total.");
        }
    }
}
function validateGroupTotals(totals) {
    if (!Number.isInteger(totals.rows) || totals.rows < 0) {
        throw new Error("Invalid Worker group totals row count.");
    }
    validateGroupTotalValues(totals.totals, totals.measures.length);
    for (const group of totals.groups) {
        if (!Number.isInteger(group.rows) || group.rows < 0) {
            throw new Error("Invalid Worker group row count.");
        }
        if (group.keys.length !== totals.dimensions.length) {
            throw new Error("Invalid Worker group key count.");
        }
        group.keys.forEach(validateGroupKey);
        validateGroupTotalValues(group.totals, totals.measures.length);
    }
}
function validateGroupTotalValues(values, measures) {
    if (values.length !== measures) {
        throw new Error("Invalid Worker group total count.");
    }
    for (const total of values) {
        if (total !== null && !Number.isFinite(total)) {
            throw new Error("Invalid Worker group total.");
        }
    }
}
function validateGroupKey(key) {
    if (key === null || typeof key !== "object") {
        throw new Error("Invalid Worker group key.");
    }
    switch (key.kind) {
        case "boolean":
            if (typeof key.value !== "boolean")
                throw new Error("Invalid Worker group key value.");
            return;
        case "date":
        case "month":
        case "year":
        case "text":
            if (typeof key.value !== "string")
                throw new Error("Invalid Worker group key value.");
            return;
        case "blank":
            if (Object.hasOwn(key, "value"))
                throw new Error("Invalid Worker group key value.");
            return;
        default:
            throw new Error("Invalid Worker group key kind.");
    }
}
function validateLocatedInView(located) {
    if (located.result === "found") {
        if (!Number.isInteger(located.index) || located.index < 0) {
            throw new Error("Invalid Worker located-in-view position.");
        }
        return;
    }
    if (located.result !== "filtered_out" || located.index !== undefined) {
        throw new Error("Invalid Worker located-in-view result.");
    }
}
function validateTablePresence(table) {
    const columns = new Map(table.columns.map((column, index) => {
        if (typeof column.required !== "boolean")
            throw new Error("Invalid Worker column requiredness.");
        if (column.display_name_explicit !== undefined && column.display_name_explicit !== true) {
            throw new Error("Invalid Worker column display_name_explicit.");
        }
        validateColumnConstraint(column);
        validateColumnNumberFormat(column);
        if (column.date_format !== undefined && (column.field_type !== "date" || !["iso", "mdy", "dmy", "ymd_slash", "ymd_cjk", "month_day_year", "day_month_year"].includes(column.date_format))) {
            throw new Error("Invalid Worker column date format.");
        }
        return [column.id, { required: column.required, index }];
    }));
    if (columns.size !== table.columns.length)
        throw new Error("Invalid Worker duplicate column identity.");
    for (const row of table.rows) {
        if (row.blank_fields !== undefined && (!Array.isArray(row.blank_fields) ||
            !row.blank_fields.every(field => typeof field === "string"))) {
            throw new Error("Invalid Worker row blank_fields.");
        }
        // Every Rust table producer partitions all declared columns into present
        // fields and absent IDs, including capacity tables and opened/imported tables.
        const covered = new Set();
        let lastBlankIndex = -1;
        for (const id of row.blank_fields ?? []) {
            const column = columns.get(id);
            if (column === undefined || column.required || column.index <= lastBlankIndex) {
                throw new Error("Invalid Worker sparse row presence.");
            }
            covered.add(id);
            lastBlankIndex = column.index;
        }
        for (const field of row.fields) {
            validateFieldPresence(field);
            const id = field.target.field;
            if (field.blank === true || field.target.entity !== row.id || !columns.has(id) || covered.has(id)) {
                throw new Error("Invalid Worker sparse row presence.");
            }
            covered.add(id);
        }
        if (covered.size !== columns.size) {
            throw new Error("Invalid Worker sparse row presence.");
        }
    }
}
