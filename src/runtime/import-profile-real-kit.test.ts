import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { WorkerDesignerClient } from "../../public/core-kit/runtime/worker-client.js";
import { startDesignerWorker } from "../../public/core-kit/runtime/worker-runtime.js";
import * as kit from "../../public/core-kit/experimental-client.js";
import { adaptWorkerCapacityReplies } from "../core-loader.js";
import { importRefusalMessage } from "../ui/import-suggestions.js";
import { confirmHistoryCommand, confirmScalarHistory, historyAfterImport } from "../application/local-history.js";
import type { ConfirmedPublication } from "../contracts.js";
import { createSheetRuntime } from "./session.js";

// Keep the actual public worker protocol, importer and WASM; only the Worker
// transport is in-process, as in a1-real-kit.test.ts.
async function realClient() {
  const wasm = await readFile(new URL("../../public/core-kit/designer_runtime.wasm", import.meta.url));
  const url = `data:application/wasm;base64,${wasm.toString("base64")}`;
  return new WorkerDesignerClient(() => {
    const scopeEvents = new EventTarget();
    const clientEvents = new EventTarget();
    const send = (target: EventTarget, data: unknown, transfer: Transferable[] = []) => {
      const copy = structuredClone(data, { transfer });
      setTimeout(() => target.dispatchEvent(new MessageEvent("message", { data: copy })), 0);
    };
    const global = globalThis as unknown as { self?: unknown };
    const saved = global.self;
    global.self = {
      addEventListener: (type: string, listener: EventListener) => scopeEvents.addEventListener(type, listener),
      postMessage: (data: unknown, transfer?: Transferable[]) => send(clientEvents, data, transfer),
    };
    try { startDesignerWorker(url); } finally { global.self = saved; }
    return adaptWorkerCapacityReplies({
      addEventListener: (type: string, listener: EventListener) => clientEvents.addEventListener(type, listener),
      postMessage: (data: unknown, transfer?: Transferable[]) => send(scopeEvents, data, transfer),
      terminate: () => undefined,
    } as unknown as Worker);
  });
}

const options = { delimiter: ",", header: true };
const selection = { column_types: [["text", "number", "number"]] as ("text" | "number")[][], extra_columns: [[]] };

/** `formula` makes B2 a formula; `excel` adds the row `spans` Excel writes; `unpacked` is over 8 MiB unpacked. */
function largeXlsx(rows: number, columns: number, variant: "plain" | "formula" | "cached" | "excel" | "unpacked" = "plain") {
  const oracle = fileURLToPath(new URL("../../acceptance/mixed-import/oracle.py", import.meta.url));
  const bytes = execFileSync("python3", ["-c", `
import io, runpy, sys, zipfile
oracle = runpy.run_path(sys.argv[1])
data = oracle["xlsx_bytes"](oracle["values"](int(sys.argv[2]), int(sys.argv[3])))
change = {"cached": (b'<c r="B2" t="n"><v>', b'<c r="B2" t="n"><f>IF(B3="","",B3*2)</f><v>'), "formula": (b'<c r="B2" t="n"><v>', b'<c r="B2" t="n"><f>0+1</f><v>'), "excel": (b'<row ', b'<row spans="1:%d" ' % int(sys.argv[3])),
  "unpacked": (b'<sheetData>', b' ' * (9 << 20) + b'<sheetData>')}.get(sys.argv[4])
if change:
  source, output = zipfile.ZipFile(io.BytesIO(data)), io.BytesIO()
  with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
    for name in source.namelist():
      archive.writestr(name, source.read(name).replace(*change))
  data = output.getvalue()
sys.stdout.buffer.write(data)
`, oracle, String(rows), String(columns), variant]);
  return Uint8Array.from(bytes).buffer;
}

describe("working-size imported sessions with the vendored kit", () => {
  it("checks same-value publication for a retained Excel result", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    try {
      const bytes = largeXlsx(2, 2, "cached");
      const source = await runtime.inspectSpreadsheet(bytes, "xlsx", options);
      const imported = await runtime.importSpreadsheet(bytes, "xlsx", options, { column_types: [["text", "number"]], extra_columns: [[]] });
      const target = imported.view.table.rows[0]!.fields[1]!.target;
      expect(imported.ledger).toContainEqual(expect.objectContaining({ location: "Mixed!B2", code: "unsupported_formula_kept_value" }));
      await expect(runtime.editConfirmed(imported.view, target, { kind: "number", input: "1" })).rejects.toThrow("nothing was published");
      const key = imported.view.table.collection.key;
      let history = historyAfterImport(imported, source);
      let current = imported.view;
      expect(history.retainedExcel?.cells).toEqual([{ ...target, schema: current.table.collection.id, formula: '=IF(B3="","",B3*2)' }]);
      function publish({ view, publication }: ConfirmedPublication, count: number) {
        history = confirmScalarHistory(history, view, publication, true, current);
        current = view;
        expect(history.retainedExcel?.cells).toHaveLength(count);
      }
      async function move(direction: "undo" | "redo", count: number) {
        const { view, publication } = await runtime.trackerHistory(current, direction);
        history = confirmHistoryCommand(history, view, publication, direction);
        current = view;
        expect(history.retainedExcel?.cells).toHaveLength(count);
      }
      publish(await runtime.setCellStyle(current, key, { entities: [target.entity] }, [target.field], [{ kind: "bold", value: true }]), 1);
      const pasted = await runtime.pasteCells(current, key, target.entity, target.field, [["1"], ["12"]]);
      expect(pasted.publication.fields).toEqual([current.table.rows[1]!.fields[1]!.target]);
      publish(pasted, 1);
      publish(await runtime.editConfirmed(current, target, { kind: "number", input: "55" }), 0);
      await move("undo", 1);
      await move("redo", 0);
      await move("undo", 1);
      publish(await runtime.editCells(current, [{ target, input: { kind: "clear" } }]), 0);
      await move("undo", 1);
      publish(await runtime.pasteCells(current, key, target.entity, target.field, [["55"]]), 0);
      await move("undo", 1);
      publish(await runtime.editConfirmed(current, target, { kind: "formula", source: "1+0" }), 0);
      await move("undo", 1);
    } finally { client.close(); }
  });

  it.each([[20_000, 3], [20_001, 2]])("inspects a plain XLSX with %i rows and %i columns", async (rows, columns) => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    try {
      await client.newTracker();
      const before = await client.observeOccurrence();
      const inspection = runtime.inspectSpreadsheet(largeXlsx(rows, columns), "xlsx", options);
      if (rows === 20_001) {
        const error: unknown = await inspection.catch((failure: unknown) => failure);
        if (!(error instanceof kit.DesignerRuntimeError) || !kit.isCapacityFailure(error.failure)) throw error;
        expect(error.failure).toMatchObject({ limit: "table_rows", maximum: 20_000, attempted: 20_001 });
        expect(importRefusalMessage(error)).toMatch(/This file is outside what this beta can open: .*at least 20,001 rows.*The workbook was not imported\./);
      } else {
        expect((await inspection).sheets[0]!.rows).toHaveLength(20_000);
      }
      expect(await client.observeOccurrence()).toEqual(before);
    } finally { client.close(); }
  }, 30_000);

  it("exports the renamed CSV worksheet and retains its name when the addition is undone", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    try {
      const bytes = new TextEncoder().encode("Name,Qty,Total\nCoffee,2,20\n").buffer;
      const imported = await runtime.importSpreadsheet(bytes, "csv", options, selection);
      const renamed = await runtime.renameTable(imported.view, imported.view.table.collection.key, "sales");
      const added = await runtime.addTable(renamed.view, "Summary", [{ name: "Note", field_type: "text" }]);
      const metadata = added.publication.import_metadata!;
      expect(metadata.sheets.map(sheet => sheet.name)).toEqual(["sales", "Summary"]);
      await expect(runtime.exportSpreadsheet(added.view, metadata, "xlsx")).resolves.toHaveProperty("bytes");
      const undone = await runtime.trackerHistory(added.view, "undo");
      expect(undone.publication.import_metadata?.sheets.map(sheet => sheet.name)).toEqual(["sales"]);
    } finally { client.close(); }
  }, 30_000);

  it.each([
    [".ro", "exportWorkFile", "openWorkFile"],
    ["v3", "exportOpaque", "openOpaque"],
  ] as const)("round-trips %s host metadata and uses Work's mapping after a worksheet rename", async (_format, exportFile, openFile) => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    try {
      const bytes = new TextEncoder().encode("Name,Qty,Total\nCoffee,2,20\n").buffer;
      const imported = await runtime.importSpreadsheet(bytes, "csv", options, selection);
      const added = await runtime.addTable(imported.view, "Second", [{ name: "Note", field_type: "text" }]);
      const seed = await runtime[exportFile](added.view);
      await runtime.close();
      const view = await runtime[openFile](seed.bytes, seed.importMetadata);

      const hostMetadata = structuredClone(view.importMetadata);
      if (hostMetadata?.version !== 1) throw new Error("Expected full-fidelity metadata");
      hostMetadata.sheets[0]!.name = "Host name";
      hostMetadata.sheets[0]!.columns[0]!.width = 24;
      hostMetadata.sheets.reverse();
      const snapshot = await runtime[exportFile](view, hostMetadata);
      await runtime.close();
      const reopened = await runtime[openFile](snapshot.bytes, snapshot.importMetadata);
      expect(reopened.importMetadata).toEqual(hostMetadata);

      const { key, id } = reopened.table.collection;
      const field = reopened.table.columns[0]!.id;
      const renamed = await runtime.renameTable(reopened, key, "Work name");
      const resized = await runtime.setColumnWidth(renamed.view, key, field, 4096);
      const updated = await runtime[exportFile](resized.view, hostMetadata);
      expect(updated.importMetadata).toEqual(renamed.publication.import_metadata);
      await runtime.close();
      const after = await runtime[openFile](updated.bytes, updated.importMetadata);
      expect(after.collections.find(collection => collection.id === id)?.display_name).toBe("Work name");
      const selected = await runtime.selectCollection(after, key);
      expect(selected.table.columns.find(column => column.id === field)?.width).toBe(4096);
    } finally { client.close(); }
  }, 30_000);

  it("exports the published worksheet mapping after rename, undo and redo", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    try {
      const bytes = new TextEncoder().encode("Name,Qty,Total\nCoffee,2,20\n").buffer;
      const imported = await runtime.importSpreadsheet(bytes, "csv", options, selection);
      expect(imported.metadata.sheets[0]?.name).toBe("Imported table");
      await expect(runtime.trackerHistory(imported.view, "undo")).rejects.toThrow(/no operation is available in this history direction/);
      let view = await runtime.read();
      let metadata = imported.metadata;
      const renamed = await runtime.renameTable(view, view.table.collection.key, "Renamed");
      expect(renamed.publication.import_metadata).toBeDefined();
      await expect(runtime.exportSpreadsheet(renamed.view, metadata, "xlsx")).rejects.toThrow(/metadata is stale/i);
      view = renamed.view;
      metadata = renamed.publication.import_metadata!;
      await expect(runtime.exportSpreadsheet(view, metadata, "xlsx")).resolves.toHaveProperty("bytes");
      const undone = await runtime.trackerHistory(view, "undo");
      view = undone.view;
      metadata = undone.publication.import_metadata!;
      expect(metadata.sheets[0]?.name).toBe("Imported table");
      await expect(runtime.exportSpreadsheet(view, metadata, "xlsx")).resolves.toHaveProperty("bytes");
      const redone = await runtime.trackerHistory(view, "redo");
      expect(redone.publication.import_metadata).toBeDefined();
      await expect(runtime.exportSpreadsheet(redone.view, redone.publication.import_metadata!, "xlsx")).resolves.toHaveProperty("bytes");
      const refreshed = await runtime.read();
      expect(refreshed.importMetadata).toEqual(redone.publication.import_metadata);
      const saved = await runtime.exportWorkFile(refreshed);
      expect(saved.importMetadata).toEqual(redone.publication.import_metadata);
      await runtime.close();
      const reopened = await runtime.openWorkFile(saved.bytes, saved.importMetadata);
      expect(reopened.collections.map(sheet => sheet.display_name)).toEqual(["Renamed"]);
      await expect(runtime.exportSpreadsheet(reopened, reopened.importMetadata!, "xlsx")).resolves.toHaveProperty("bytes");
      expect((await runtime.read()).importMetadata).toEqual(saved.importMetadata);
      expect((await runtime.exportWorkFile(reopened)).importMetadata).toEqual(saved.importMetadata);
    } finally { client.close(); }
  }, 30_000);

  it("keeps full-fidelity metadata while imported edits reach Work's stored-text bound", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    try {
      const bytes = new TextEncoder().encode("Name,Qty,Total\nCoffee,2,20\nBus,3,40\n").buffer;
      const imported = await runtime.importSpreadsheet(bytes, "csv", options, selection);
      expect(imported.metadata.version).toBe(1);
      expect(imported.metadata.sheets[0]!.columns[0]).toHaveProperty("width", null);
      expect(imported.metadata.sheets[0]!).toHaveProperty("rows");
      expect(runtime.requestByteLimit).toBeGreaterThan(69_000);
      const before = await runtime.read();
      const occurrence = await client.observeOccurrence();
      await expect(runtime.editCells(before, [{
        target: { entity: before.table.rows[0]!.id, field: before.table.columns[0]!.id },
        input: { kind: "text", value: "雪".repeat(23_000) },
      }])).rejects.toThrow("stored text exceeds the bounded 65536-byte projection maximum");
      expect(await runtime.read()).toEqual(before);
      expect(await client.observeOccurrence()).toEqual(occurrence);
      // Original producer metadata remains usable for export after reopening.
      await expect(client.exportSpreadsheet(before.revision, imported.metadata, "xlsx", before.table.collection.id))
        .resolves.toHaveProperty("bytes");
    } finally { client.close(); }
  }, 30_000);

  it("retains XLSX overwrite proof and the working-size editing limit", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    try {
      const source = await readFile(new URL("../../tests/fixtures/excel/n24-original.xlsx", import.meta.url));
      const bytes = Uint8Array.from(source).buffer;
      const types = { column_types: [["text", "text", "date"] as ("text" | "date")[]], extra_columns: [[]] };
      const imported = await runtime.importSpreadsheet(bytes, "xlsx", options, types, true);
      expect(imported.metadata.version).toBe(1);
      expect(runtime.requestByteLimit).toBeGreaterThan(70_000);
      const { table } = imported.view;
      const edited = await runtime.editCells(imported.view, table.columns.slice(0, 2).map(column => ({
        target: { entity: table.rows[0]!.id, field: column.id },
        input: { kind: "text" as const, value: "雪".repeat(12_000) },
      })));
      await expect(runtime.exportSpreadsheetOverwrite(edited.view)).resolves.toMatchObject({
        revision: edited.view.revision,
      });
    } finally { client.close(); }
  }, 30_000);

  it("admits a 129-row XLSX with a formula through application inspection and import", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    try {
      // Produce a real XLSX with the kit, including a formula so ordinary
      // inspection cannot admit it through the special text-only profile.
      const csv = new TextEncoder().encode("Name,Qty,Total\n" + Array.from({ length: 129 }, (_, i) => `Item ${i},2,0`).join("\n"));
      const seed = await client.importSpreadsheetWorkingSize(csv.buffer, "csv", options, selection);
      const table = seed.opened.window;
      const formula = await client.updateFormula(table.revision, { entity: table.rows[0]!.id, field: table.columns[2]!.id }, "1 + 1");
      const xlsx = await client.exportSpreadsheet(formula.resulting_revision, seed.metadata, "xlsx", table.collection.id);
      await expect(client.inspectSpreadsheet(xlsx.bytes.slice(0), "xlsx", options)).rejects.toThrow(/capacity|limit|128/i);

      const preview = await runtime.inspectSpreadsheet(xlsx.bytes, "xlsx", options);
      expect(preview.sheets[0]!.rows).toHaveLength(129);
      expect(preview.sheets[0]!.rows.some(row => row.some(cell => cell.formula !== null))).toBe(true);
      const imported = await runtime.importSpreadsheet(xlsx.bytes, "xlsx", options, selection);
      expect(imported.metadata.sheets[0]!.schema_id).toBe(imported.view.table.collection.id);
      expect(imported.view.table.collection.entity_count).toBe(129);
    } finally { client.close(); }
  }, 30_000);

  it("opens styled XLSX files over the ordinary size and keeps their formatting", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    const textSelection = { column_types: [["text" as const]], extra_columns: [[]] };
    try {
      const csv = new TextEncoder().encode("Name\n" + Array.from({ length: 200 }, (_, i) => `Item ${i}`).join("\n")).buffer;
      const imported = await runtime.importSpreadsheet(csv, "csv", options, textSelection);
      expect(imported.metadata.version).toBe(1);
      if (imported.metadata.version !== 1) throw new Error("Expected full-fidelity metadata");
      expect(imported.metadata.sheets[0]!.columns[0]).toHaveProperty("width", null);
      expect(imported.metadata.sheets[0]!.rows).toHaveLength(200);
      expect(imported.metadata.sheets[0]!.rows[0]!.styles).toHaveLength(1);
      for (const kind of ["width", "style", "format", "header", "plain"] as const) {
        // Build the source directly: capacity-profile export refuses
        // presentation, so it cannot produce these files.
        const file = execFileSync("python3", ["-I", "-c", String.raw`
import io, sys, zipfile
kind = sys.argv[1]
ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
rel = "http://schemas.openxmlformats.org/package/2006/relationships"
width = '<cols><col min="1" max="1" width="12"/></cols>' if kind == "width" else ""
xf = 'fontId="1" applyFont="1"' if kind in ("style", "header") else 'numFmtId="2" applyNumberFormat="1"'
rows = ''.join('<row r="%d"><c r="A%d" t="str" s="%d"><v>%s</v></c></row>' % (i + 1, i + 1, int((i == 0 and kind == "header") or (i > 0 and kind in ("style", "format"))), "Name" if i == 0 else "Item %d" % i) for i in range(201))
parts = {
  "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>',
  "_rels/.rels": '<Relationships xmlns="%s"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' % rel,
  "xl/workbook.xml": '<workbook xmlns="%s" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Orders" sheetId="1" r:id="rId1"/></sheets></workbook>' % ns,
  "xl/_rels/workbook.xml.rels": '<Relationships xmlns="%s"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' % rel,
  "xl/worksheets/sheet1.xml": '<worksheet xmlns="%s">%s<sheetData>%s</sheetData></worksheet>' % (ns, width, rows),
  "xl/styles.xml": '<styleSheet xmlns="%s"><fonts count="2"><font/><font><b/></font></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellXfs count="2"><xf numFmtId="0" fontId="0"/><xf %s/></cellXfs></styleSheet>' % (ns, xf),
}
if kind == "plain":
  del parts["xl/styles.xml"]
  parts["xl/_rels/workbook.xml.rels"] = '<Relationships xmlns="%s"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' % rel
  # A formula forces the ordinary 128-row profile without adding presentation.
  rows = '<row r="1"><c r="A1" t="str"><v>Name</v></c></row>' + ''.join('<row r="%d"><c r="A%d">%s<v>%d</v></c></row>' % (i + 1, i + 1, '<f>1+1</f>' if i == 1 else '', 2 if i == 1 else i) for i in range(1, 201))
  parts["xl/worksheets/sheet1.xml"] = '<worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (ns, rows)
output = io.BytesIO()
with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
  for name, content in parts.items(): archive.writestr(name, content)
sys.stdout.buffer.write(output.getvalue())
`, kind]);
        const bytes = Uint8Array.from(file).buffer;
        const preview = await client.inspectSpreadsheet(bytes, "xlsx", options, "working_size");
        expect(preview.sheets[0]!.rows).toHaveLength(200);
        await expect(client.inspectSpreadsheet(bytes, "xlsx", options)).rejects.toMatchObject({ failure: { code: "capacity_exceeded" } });
        if (kind === "plain") {
          expect(preview.ledger.some(finding => finding.category === "lossy_on_export")).toBe(false);
          expect(await runtime.inspectSpreadsheet(bytes, "xlsx", options)).toEqual(preview);
          const plain = await runtime.importSpreadsheet(bytes, "xlsx", options,
            { column_types: [["number"]], extra_columns: [[]] });
          expect(plain.metadata.version).toBe(2);
          expect(plain.view.table.collection.entity_count).toBe(200);
          continue;
        }
        if (kind === "width") expect(preview.sheets[0]!.columns[0]!.width).toBe(12);
        if (kind === "style") expect(preview.sheets[0]!.rows[0]![0]!.style.bold).toBe(true);
        if (kind === "format") expect(preview.sheets[0]!.rows[0]![0]!.style.number_format).toBe("0.00");
        if (kind === "header") {
          expect(preview.sheets[0]!.rows.every(row => row.every(cell => !cell.style.bold))).toBe(true);
          expect(preview.ledger).toContainEqual(expect.objectContaining({ code: "header_style_not_preserved" }));
        }
        expect(await runtime.inspectSpreadsheet(bytes, "xlsx", options)).toEqual(preview);
        const styled = await runtime.importSpreadsheet(bytes, "xlsx", options, textSelection, true);
        const { columns, rows, collection } = styled.view.table;
        expect(collection.entity_count).toBe(200);
        if (kind === "width") expect(columns[0]!.width).toBe(12 * 256);
        if (kind === "style") expect(rows.every(row => row.styles?.[0]?.bold)).toBe(true);
        // A number format on Text has no Work equivalent, and header styling stays
        // in the original file: both open, and both are named in the findings.
        if (kind === "format") expect(styled.ledger).toContainEqual(expect.objectContaining({ code: "presentation_not_kept" }));
        if (kind === "header") expect(styled.ledger).toContainEqual(expect.objectContaining({ code: "header_style_not_preserved" }));
      }
    } finally { client.close(); }
  }, 30_000);

  // 67 x 10 is the median workbook size (#292). These pass every ordinary limit
  // but not its 64 KiB reply bound, which Work reports under other codes.
  // The last file is small but passes the ordinary 8 MiB unpacked limit.
  it.each([
    [60, 5, "formula", "accepted", "unsupported_project"],
    [67, 10, "formula", "query_too_large", "unsupported_project"],
    [67, 10, "excel", "query_too_large", "invalid_tracker_operation"],
    [40, 5, "unpacked", "invalid_project", "invalid_project"],
  ] as const)("opens a %i x %i %s XLSX that an ordinary import refuses", async (rows, columns, variant, inspected, refused) => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    const file = largeXlsx(rows, columns, variant);
    const types = { column_types: [Array.from({ length: columns }, (_, column) => column % 2 === 0 ? "text" as const : "number" as const)], extra_columns: [[]] };
    const codeOf = (work: Promise<unknown>) => work.then(() => "accepted", (error: { failure?: { code: string } }) => error.failure?.code);
    try {
      expect(await codeOf(client.inspectSpreadsheet(file.slice(0), "xlsx", options))).toBe(inspected);
      expect(await codeOf(client.importSpreadsheet(file.slice(0), "xlsx", options, types))).toBe(refused);
      expect((await runtime.inspectSpreadsheet(file, "xlsx", options)).sheets[0]!.rows).toHaveLength(rows);
      const imported = await runtime.importSpreadsheet(file, "xlsx", options, types, true);
      expect(imported.view.table.collection.entity_count).toBe(rows);
      expect(imported.view.table.columns).toHaveLength(columns);
      if (variant === "formula") expect(imported.view.table.rows[0]!.fields[1]!.formula).not.toBeNull();
    } finally { client.close(); }
  }, 30_000);

  it("shows a table of under 1,000 rows whose whole-table reply is over Work's 16 MiB limit", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    const row = Array.from({ length: 16 }, () => "x".repeat(1_020)).join(",");
    const header = Array.from({ length: 16 }, (_, column) => `C${column}`).join(",");
    const csv = new TextEncoder().encode([header, ...Array.from({ length: 950 }, () => row)].join("\n")).buffer;
    try {
      const imported = await runtime.importSpreadsheet(csv, "csv", options,
        { column_types: [Array.from({ length: 16 }, () => "text" as const)], extra_columns: [[]] });
      expect(imported.view.table.rows).toHaveLength(950);
      expect((await runtime.read()).table.rows).toHaveLength(950);
    } finally { client.close(); }
  }, 60_000);

  it("admits 20,000 rows and preserves resident work after a 20,001-row refusal", async () => {
    const client = await realClient();
    const runtime = createSheetRuntime(async () => ({ ...kit, createExperimentalDesignerClient: () => client }));
    const source = "Name\n" + Array.from({ length: 20_000 }, (_, index) => `Item ${index + 1}\n`).join("");
    const textSelection = { column_types: [["text" as const]], extra_columns: [[]] };
    try {
      const admitted = new TextEncoder().encode(source).buffer;
      expect((await runtime.inspectSpreadsheet(admitted, "csv", options)).sheets[0]!.rows).toHaveLength(20_000);
      const imported = await runtime.importSpreadsheet(admitted, "csv", options, textSelection);
      expect(imported.view.table.rows).toHaveLength(20_000);
      expect(imported.view.table.collection.entity_count).toBe(20_000);
      const before = await runtime.read();
      const occurrence = await client.observeOccurrence();
      const bytes = new TextEncoder().encode(source + "Item 20001\n").buffer;
      await expect(runtime.inspectSpreadsheet(bytes, "csv", options)).rejects.toMatchObject({ failure: { code: "capacity_exceeded" } });
      await expect(runtime.importSpreadsheet(bytes, "csv", options, textSelection)).rejects.toMatchObject({ failure: { code: "capacity_exceeded" } });
      expect(await client.observeOccurrence()).toEqual(occurrence);
      expect(await runtime.read()).toEqual(before);
    } finally { client.close(); }
  }, 30_000);

  it.each(["csv", "xlsx"] as const)("qualifies %s import, changed cells, save and imported reopen", async format => {
    const client = await realClient();
    try {
      const source = await readFile(new URL(`../../acceptance/j3-interop/fixtures/messy.${format}`, import.meta.url));
      const imported = await client.importSpreadsheetWorkingSize(Uint8Array.from(source).buffer, format, options, selection);
      expect(imported.opened.profile).toBe("working_size");
      const metadata = imported.metadata;
      const retainedMetadata = structuredClone(metadata);
      expect(metadata.sheets).toHaveLength(1);
      expect(metadata.sheets[0]!.columns).toHaveLength(3);
      const table = imported.opened.window;
      const collection = table.collection.key;
      const target = { entity: table.rows[0]!.id, field: table.columns[1]!.id };
      const edited = await client.editNumber(table.revision, target, "42");
      expect(edited.base_revision).toBe(table.revision);
      expect(edited.many).toBeUndefined();
      expect(edited.changed).toHaveLength(1);
      expect(edited.changed![0]).toMatchObject({ target, stored: { kind: "number", value: 42 } });

      const saved = await client.exportProjectV3(edited.resulting_revision);
      expect(saved.revision).toBe(edited.resulting_revision);
      expect(saved.bytes.byteLength).toBeGreaterThan(0);
      await client.closeProject();
      const inspected = await client.inspectImportedProjectWorkingSize(saved.bytes.slice(0), metadata);
      expect(inspected.profile).toBe("working_size");
      expect(inspected.window.rows[0]!.fields).toContainEqual(expect.objectContaining({ target, stored: { kind: "number", value: 42 } }));
      const reopened = await client.openImportedProjectWorkingSize(saved.bytes.slice(0), metadata);
      expect(reopened.profile).toBe("working_size");
      const reedited = await client.editNumber(reopened.window.revision, target, "43");
      expect(reedited.many).toBeUndefined();
      expect(reedited.changed).toHaveLength(1);
      expect(reedited.changed![0]).toMatchObject({ target, stored: { kind: "number", value: 43 } });
      const exported = await client.exportSpreadsheet(reedited.resulting_revision, metadata, format, table.collection.id);
      expect(exported.bytes.byteLength).toBeGreaterThan(0);
      expect(metadata).toEqual(retainedMetadata);

      // A parser refusal must leave both the occurrence and its edited data intact.
      const before = await client.observeOccurrence();
      const beforeTable = await client.queryTableWindow(before.revision, collection, {}, 0, 10);
      await expect(client.importSpreadsheetWorkingSize(new Uint8Array([1, 2, 3]).buffer, "xlsx", options, selection)).rejects.toBeDefined();
      expect(await client.observeOccurrence()).toEqual(before);
      expect(await client.queryTableWindow(before.revision, collection, {}, 0, 10)).toEqual(beforeTable);
    } finally { client.close(); }
  }, 30_000);
});
