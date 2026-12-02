import { spawn } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createNativeKitLoader } from "../../src/host/native-runtime.ts";
import { createSheetRuntime } from "../../src/runtime/session.ts";
import { detectCsvDelimiter, guessCsvEncoding, toUtf8Bytes, csvSampleLines } from "../../src/ui/csv-text.ts";
import { importColumnTypes, importConfirmationMessage, importRefusalMessage, largeImport, suggestColumnType } from "../../src/ui/import-suggestions.ts";
import { findingMessage } from "../../src/ui/interop-copy.ts";
import { a1ColumnLetter, a1Geometry, a1RowNumber } from "../../src/ui/a1-geometry.ts";
import { cellEditSlot } from "../../src/ui/cell-edit-slot.ts";
import { a1References } from "../../src/ui/a1-formula.ts";
import { formulaBarSource } from "../../src/ui/formula-bar.ts";

const out = join(import.meta.dirname, "out");
const paths = ["corpus", "saved"].map(name => join(out, name));
mkdirSync(paths[1], { recursive: true });
const evidence = join(out, "roundtrip.ndjson");
const entries = JSON.parse(readFileSync(join(out, "corpus.json"), "utf8"));
const onlyArg = process.argv.findIndex(value => value === "--only");
const only = onlyArg >= 0 ? new Set(process.argv[onlyArg + 1].split(",")) : null;
const selectedEntries = only ? entries.filter(entry => only.has(entry.file.slice(0, 2))) : entries;
const languages = (process.env.AUDIT_LANGUAGES ?? "ja-JP,en-US").split(",");

const host = spawn(join(out, "native/target/debug/examples/frame_harness"), [], { stdio: ["pipe", "pipe", "inherit"] });
const exited = once(host, "exit");
let pending;
let buffer = Buffer.alloc(0);
host.stdout.on("data", chunk => {
  buffer = Buffer.concat([buffer, chunk]);
  if (buffer.length < 5 || buffer.length < 5 + buffer.readUInt32LE(1)) return;
  const size = buffer.readUInt32LE(1);
  const reply = Buffer.from(buffer.subarray(5, 5 + size));
  const status = buffer[0];
  buffer = buffer.subarray(5 + size);
  const current = pending;
  pending = null;
  if (status) current.reject(new Error(reply.toString("utf8")));
  else current.resolve(reply);
});
host.on("exit", (code, signal) => pending?.reject(new Error(`Native host exited (${code ?? signal})`)));
host.on("error", error => pending?.reject(error));

function frame(op, bytes) {
  if (pending) throw new Error("Audit sent concurrent native requests");
  const header = Buffer.alloc(5);
  header[0] = op;
  header.writeUInt32LE(bytes.length, 1);
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    host.stdin.write(header);
    host.stdin.write(bytes);
  });
}

const loadKit = createNativeKitLoader({
  attach: async () => Number((await frame(0, Buffer.alloc(0))).readBigUInt64LE()),
  dispatch: async bytes => Uint8Array.from(await frame(1, bytes)).buffer,
});

function ledger(findings) {
  return findings.map(f => ({ ...f, shown: `${f.location}: ${findingMessage(f.message, f.code, f.location)}` }));
}

function summarizeSource(source) {
  return source.sheets.map(sheet => {
    let formulaCount = 0;
    const formulas = [];
    for (const [r, row] of sheet.rows.entries()) {
      for (const [c, cell] of row.entries()) {
        if (cell.formula === null) continue;
        formulaCount++;
        if (formulas.length < 12) formulas.push({ dataRow: r + 1, col: c + 1, formula: cell.formula, value: cell.value });
      }
    }
    return { name: sheet.name, header: sheet.has_header, columns: sheet.columns, rowCount: sheet.rows.length,
      layout: sheet.layout, formulaCount, formulas, sample: sheet.rows.slice(0, 2).map(row => row.map(c => c.value)) };
  });
}

function summarizeTable(table) {
  let formulaCount = 0;
  const formulas = [];
  for (const [r, row] of table.rows.entries()) {
    for (const cell of row.fields) {
      if (!cell.formula) continue;
      formulaCount++;
      if (formulas.length < 12) formulas.push({ dataRow: row.position ?? r + 1, address: cell.address, formula: cell.formula,
        calculated: cell.calculated, display: cell.display, diagnostics: cell.diagnostics });
    }
  }
  return { key: table.collection.key, rowCount: table.rows.length, columns: table.columns.map(c => c.key), formulaCount, formulas,
    sample: table.rows.slice(0, 2).map(row => row.fields.map(cell => ({ value: cell.stored, display: cell.display }))) };
}

function selectDefault(source, format) {
  const large = largeImport(source.sheets);
  const suggestions = source.sheets.map(s => s.columns.map((_, i) => suggestColumnType(s.rows, i, large)));
  return { column_types: importColumnTypes(format, null, suggestions),
    extra_columns: source.sheets.map(() => []) };
}

async function inspect(runtime, bytes, format, options, delimiterFallback) {
  try {
    return await runtime.inspectSpreadsheet(bytes, format, options);
  } catch (error) {
    if (format !== "csv" || options.delimiter === "," || !delimiterFallback) throw error;
    options.delimiter = ",";
    return runtime.inspectSpreadsheet(bytes, format, options).catch(() => { throw error; });
  }
}

function scalarEdit(table) {
  const candidates = [];
  for (const [r, row] of table.rows.slice(0, 24).entries()) {
    for (const cell of row.fields) {
      if (!cell.formula && cell.stored?.kind === cell.editable_scalar && ["text", "number", "date", "boolean"].includes(cell.editable_scalar)) {
        const c = table.columns.findIndex(column => column.id === cell.target.field);
        candidates.push({ r, c, cell });
      }
    }
  }
  const selected = ["text", "number", "date", "boolean"].map(type => candidates.find(({ cell }) => cell.editable_scalar === type)).find(Boolean);
  if (!selected) throw new Error("Audit could not find a populated editable scalar in the first 24 projected rows");
  const { r, c, cell } = selected;
  const before = cell.stored;
  const after = before.kind === "text" ? `${before.value} [audit edit]` : before.kind === "number" ? 812.375 : before.kind === "date" ? "2026-12-02" : !before.value;
  return { r, c, target: cell.target, address: cell.address, before, after, input: before.kind === "number" ? { kind: "number", input: String(after) } : { kind: before.kind, value: after } };
}

function refusal(error, stage, findings) {
  const message = error.message;
  const diagnostic = error.failure?.diagnostics?.[0];
  let shown = message;
  if (stage === "inspect" || stage === "reopen inspect") shown = importRefusalMessage(error);
  if (stage === "import" || stage === "reopen import") {
    shown = importConfirmationMessage(`The import was not applied. (Details: ${message})`, findings);
  }
  if (stage === "save") {
    const detail = diagnostic ? [diagnostic.path, findingMessage(diagnostic.message, diagnostic.code, diagnostic.path)].filter(Boolean).join(": ") : message;
    shown = `Could not save to the original XLSX. ${detail} Use Save a copy to keep your changes.`;
  }
  if (stage === "prepare XLSX" && error.failure?.code === "imported_spreadsheet_export_refused") {
    shown = "This table changed in ways the original workbook layout can't represent, so it can't be downloaded in that layout. Your work is unchanged.";
  }
  return { stage, name: error.name, message, shown, failure: error.failure ?? error.cause?.failure, stack: error.stack };
}

function cellAt(table, edit) {
  return table.rows[edit.r]?.fields.find(cell => cell.target.field === table.columns[edit.c]?.id);
}

function blankDataEdit(table) {
  for (const [r, row] of table.rows.entries()) {
    for (const [c, column] of table.columns.entries()) {
      const slot = cellEditSlot(row, column);
      if (!slot?.blank) continue;
      const { kind } = slot;
      const target = { r, c, target: slot.target, address: `${a1ColumnLetter(c)}${a1RowNumber(r)}` };
      if (kind === "auto" || kind === "text") {
        const after = "[audit blank edit]";
        return { ...target, after, input: kind === "auto" ? { kind, input: after } : { kind, value: after } };
      }
      if (kind === "number") return { ...target, after: 963.625, input: { kind, input: "963.625" } };
      if (kind === "date") return { ...target, after: "2026-12-03", input: { kind, value: "2026-12-03" } };
      if (kind === "boolean") return { ...target, after: true, input: { kind, value: true } };
    }
  }
}

async function auditBlankDataEdit(runtime, view, savedFile) {
  const collections = view.collections.map(collection => collection.key);
  for (const [index, key] of collections.entries()) {
    if (view.table.collection.key !== key) view = await runtime.selectCollection(view, key);
    const edit = blankDataEdit(view.table);
    if (!edit) continue;
    const confirmed = await runtime.editConfirmed(view, edit.target, edit.input);
    if (cellAt(confirmed.view.table, edit)?.stored?.value !== edit.after) {
      throw new Error(`Blank-cell edit at ${edit.address} was not observed in the confirmed Sheet view`);
    }
    let saved;
    try {
      saved = await runtime.exportSpreadsheetOverwrite(confirmed.view);
    } catch (error) {
      if (error.failure?.code !== "xlsx_overwrite_refused") throw error;
      return { address: edit.address, refusal: refusal(error, "save", []) };
    }
    const file = join(paths[1], `blank-${savedFile}`);
    writeFileSync(file, new Uint8Array(saved.bytes));
    const bytes = Uint8Array.from(readFileSync(file)).buffer;
    const options = { delimiter: ",", header: true };
    const source = await inspect(runtime, bytes, "xlsx", options, false);
    const reopened = await runtime.importSpreadsheet(bytes, "xlsx", options, selectDefault(source, "xlsx"), true);
    const collection = reopened.view.collections[index].key;
    const reopenedView = reopened.view.table.collection.key === collection
      ? reopened.view : await runtime.selectCollection(reopened.view, collection);
    if (cellAt(reopenedView.table, edit)?.stored?.value !== edit.after) {
      throw new Error(`Blank-cell edit at ${edit.address} was missing after Save and reopen`);
    }
    return { address: edit.address, found: true };
  }
  return { noBlank: true };
}

async function formulaProbes(runtime) {
  const names = ["Item", "Qty", "Price", "Region", "Month", "Total East", "Legacy lookup", "Modern lookup", "Band", "Net", "Period", "Month start"];
  const kinds = ["text", "number", "number", "text", "text", "number", "number", "number", "text", "number", "text", "date"];
  let view = await runtime.newTable("Sales formula entry", names.map((name, i) => ({ name, field_type: kinds[i] })));
  for (const inputs of [
    ["Paper", 4, 35.7, "East", "Nov"], ["Pens", 3, 42.5, "East", "Nov"], ["Folders", 2, 50.5, "West", "Nov"],
  ]) {
    const values = [...inputs, 0, 0, 0, "", 0, "", "2026-11-01"];
    const initializers = values.map((value, i) => ({ field: view.table.columns[i].id, input: kinds[i] === "number"
      ? { kind: "number", input: String(value) } : { kind: kinds[i], value } }));
    view = (await runtime.insertRow(view, view.table.collection.key, initializers)).view;
  }
  const checks = [
    ["SUMIFS text criteria", "=SUMIFS(C2:C4,D2:D4,\"East\",E2:E4,\"Nov\")", 5],
    ["VLOOKUP whole columns", "=VLOOKUP(A2,A2:C4,3,FALSE)", 6],
    ["VLOOKUP partial range", "=VLOOKUP(A2,A2:C3,3,FALSE)", 6],
    ["XLOOKUP whole columns", "=XLOOKUP(A2,A2:A4,C2:C4)", 7],
    ["XLOOKUP partial range", "=XLOOKUP(A2,A2:A3,C2:C3)", 7],
    ["IF text result", "=IF(B2>=4,\"Bulk\",\"Retail\")", 8],
    ["ROUND", "=ROUND(B2*C2,0)", 9],
    ["TEXT", "=TEXT(L2,\"mmm yyyy\")", 10],
    ["DATE", "=DATE(2026,11,1)", 11],
  ];
  const results = [];
  for (const [label, text, col] of checks) {
    const { table } = view;
    const geometry = a1Geometry(table.rows, table.columns);
    const target = { entity: geometry.rows[0], field: geometry.columns[col] };
    const result = { label, text };
    try {
      const { source } = formulaBarSource(text);
      const refs = a1References(source);
      if (refs.rows.length || refs.range) {
        result.translated = await runtime.translateA1Formula(view, { collectionId: table.collection.id,
          rowEntityId: target.entity, targetFieldId: target.field, text: source, geometry });
      }
      if (!result.translated || result.translated.kind === "translated") {
        view = (await runtime.editConfirmed(view, target, { kind: "formula", source: result.translated?.source ?? source })).view;
        result.calculated = view.table.rows[0].fields.find(cell => cell.target.field === target.field)?.calculated;
      }
    } catch (error) {
      result.error = refusal(error, "formula probe", []);
    }
    results.push(result);
  }
  return results;
}

async function audit(entry) {
  const file = entry.file;
  const format = file.endsWith(".xlsx") ? "xlsx" : "csv";
  const savePath = format === "xlsx" ? "overwrite" : "prepare XLSX";
  const original = Uint8Array.from(readFileSync(join(paths[0], file))).buffer;
  const row = { file, format, savePath, opened: false };
  const runtime = createSheetRuntime(loadKit);
  let source;
  let stage = "inspect";
  try {
    let bytes = original;
    const options = { delimiter: ",", header: true };
    if (format === "csv") {
      const encoding = guessCsvEncoding(bytes, languages);
      bytes = toUtf8Bytes(bytes, encoding);
      const text = new TextDecoder().decode(bytes.slice(0, 65_536));
      options.delimiter = detectCsvDelimiter(text, ",");
      row.csv = { languages, encoding, samples: encoding === "utf-8" ? [] : csvSampleLines(text) };
    }
    source = await inspect(runtime, bytes, format, options, true);
    row.options = options;
    row.inspection = { ledger: ledger(source.ledger), sheets: summarizeSource(source) };
    row.selection = selectDefault(source, format);

    stage = "import";
    const opened = await runtime.importSpreadsheet(bytes, format, options, row.selection, format === "xlsx");
    row.opened = true;
    row.import = { ledger: ledger(opened.ledger), metadataVersion: opened.metadata.version, collections: opened.view.collections.map(c => c.key), tables: [summarizeTable(opened.view.table)] };
    const first = opened.view.table.collection.key;
    let view = opened.view;
    stage = "read other sheets";
    for (const key of row.import.collections.filter(key => key !== first)) {
      view = await runtime.selectCollection(view, key);
      row.import.tables.push(summarizeTable(view.table));
    }
    if (view.table.collection.key !== first) view = await runtime.selectCollection(view, first);

    stage = "edit";
    row.edit = scalarEdit(view.table);
    const confirmed = await runtime.editConfirmed(view, row.edit.target, row.edit.input);
    row.edit.confirmedValue = cellAt(confirmed.view.table, row.edit)?.stored;
    if (row.edit.confirmedValue?.value !== row.edit.after) throw new Error("Audit edit was not observed in the confirmed Sheet view");

    let saved;
    if (format === "xlsx") {
      stage = "save";
      try {
        saved = await runtime.exportSpreadsheetOverwrite(confirmed.view);
      } catch (error) {
        if (!error.failure) throw error;
        row.saveRefusal = refusal(error, "save", []);
      }
    }
    stage = "prepare XLSX";
    if (!saved) {
      saved = await runtime.exportSpreadsheet(confirmed.view, opened.metadata, "xlsx");
      row.savePath = "prepare XLSX";
    }
    const savedFile = file.replace(/\.csv$/, ".xlsx");
    const savedBytes = new Uint8Array(saved.bytes);
    writeFileSync(join(paths[1], savedFile), savedBytes);
    row.saved = { file: savedFile, byteLength: savedBytes.length, sha256: createHash("sha256").update(savedBytes).digest("hex"), ledger: ledger(saved.ledger) };

    stage = "reopen inspect";
    const reopenBytes = Uint8Array.from(readFileSync(join(paths[1], savedFile))).buffer;
    const reopenOptions = { delimiter: ",", header: true };
    source = await inspect(runtime, reopenBytes, "xlsx", reopenOptions, false);
    row.reopenInspection = { ledger: ledger(source.ledger), sheets: summarizeSource(source) };

    stage = "reopen import";
    const reopened = await runtime.importSpreadsheet(reopenBytes, "xlsx", reopenOptions, selectDefault(source, "xlsx"), true);
    const observed = cellAt(reopened.view.table, row.edit)?.stored;
    const found = reopened.view.table.rows.some(r => r.fields.some(cell => cell.stored?.value === row.edit.after));
    row.reopened = { opened: true, editedCell: observed, editFound: found, collections: reopened.view.collections.map(c => c.key), first: summarizeTable(reopened.view.table) };
    if (format === "xlsx") {
      stage = "blank-cell round trip";
      const blankView = row.savePath === "overwrite" ? reopened.view
        : (await runtime.importSpreadsheet(original, "xlsx", options, row.selection, true)).view;
      row.blankEdit = await auditBlankDataEdit(runtime, blankView, savedFile);
    }
  } catch (error) {
    row.refusal = refusal(error, stage, source?.ledger ?? []);
  } finally {
    await runtime.close();
  }
  return row;
}

try {
  if (!process.argv.includes("--formula-probes")) {
    writeFileSync(evidence, "");
    for (const entry of selectedEntries) {
      const row = await audit(entry);
      appendFileSync(evidence, JSON.stringify(row) + "\n");
      console.log(`${row.file}: ${row.opened ? "opened" : "refused"}; ${row.saved ? "wrote XLSX" : "no XLSX"}; ${row.reopened ? `reopened, edit ${row.reopened.editFound ? "found" : "missing"}` : row.refusal?.stage ?? "not reopened"}`);
    }
  }
  const runtime = createSheetRuntime(loadKit);
  try {
    const formulas = await formulaProbes(runtime);
    writeFileSync(join(out, "formula-probes.json"), JSON.stringify(formulas, null, 2) + "\n");
    console.log(`${formulas.length} native formula-entry probes recorded`);
  } finally {
    await runtime.close();
  }
} finally {
  host.stdin.end();
  const [status, signal] = await exited;
  if (status !== 0) throw new Error(`Native host exit ${status ?? signal}`);
}
