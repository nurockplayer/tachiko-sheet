// G1 (#292 / #246), adapted from the #375 browser journey.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { j4CanaryText } from "../fixtures/j4-catalog-sales.mjs";
import { capacitySnapshot, observeCapacity } from "./capacity-diagnostics.mjs";
import { LOCAL_ORIGIN, installDistRoutes } from "./dist-routes.mjs";
import { fillDraftCell } from "./grid-row-entry-driver.mjs";
import { waitForColdHome } from "./home-entry.mjs";
import { observeWorkWasm, traceEdits, traceOpen } from "./working-size-timing.mjs";

const dist = process.env.WORK_DIST;
assert.ok(dist, "WORK_DIST must name a built product");
const rowCount = Number(process.env.WORKING_SIZE_ROWS ?? 10000);
assert.equal(rowCount, 10000, "G1 measures the working-size limit");
const lastRow = rowCount - 1;
const work = await mkdtemp(path.join(tmpdir(), "sheet-working-size-"));
const columnKey = index => `column_${index}`;

async function writeFixture(folder, rows, types, rowValues) {
  const schema = JSON.parse(j4CanaryText["schemas.json"])[0];
  schema.fields = types.map((type, i) => ({
    id: `10000000-0000-4000-8000-${String(i + 101).padStart(12, "0")}`,
    key: columnKey(i), field_type: { type }, required: false, constraint: { type: "none" },
  }));
  await mkdir(path.join(folder, "entities"), { recursive: true });
  const manifest = { ...JSON.parse(j4CanaryText["manifest.json"]), format_version: 3 };
  await writeFile(path.join(folder, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(path.join(folder, "definitions.json"), "[]\n");
  await writeFile(path.join(folder, "schemas.json"), JSON.stringify([schema], null, 2) + "\n");
  const shards = Object.fromEntries([..."0123456789abcdef"].map(key => [key, ""]));
  for (let i = 0; i < rows; i++) {
    const id = `40000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
    const ref = index => ({ op: "reference", args: { entity: id, field: schema.fields[index].id } });
    const fields = Object.fromEntries(rowValues(i, ref).map((value, index) => [schema.fields[index].id, value]));
    shards[createHash("sha256").update(id).digest("hex")[0]] += JSON.stringify({
      id, key: `r${String(i).padStart(5, "0")}`, schema: schema.id, fields,
    }) + "\n";
  }
  for (const [shard, text] of Object.entries(shards)) await writeFile(path.join(folder, "entities", `${shard}.jsonl`), text);
}

const number = value => ({ kind: "number", value });
const text = value => ({ kind: "text", value });
const add = (left, right) => ({ kind: "formula", value: { op: "add", args: { left, right } } });

async function timed(label, action, budget) {
  const started = performance.now();
  await action();
  const ms = performance.now() - started;
  if (label) measure(label, ms, budget);
  return ms;
}

function measure(label, ms, budget) {
  const result = budget === undefined ? "OK" : ms <= budget ? "WITHIN" : "OVER";
  console.log(`MEASURE ${label} ${ms.toFixed(2)} ms ${result}${budget === undefined ? "" : ` (budget ${budget} ms)`}`);
}

function assertExport(file, edits) {
  // Independent CSV and OOXML readers. Check every row's input and formula values.
  execFileSync("python3", ["-I", "-c", String.raw`
import csv, json, sys, zipfile, xml.etree.ElementTree as E
p, rows, edited = sys.argv[1], int(sys.argv[2]), dict(json.loads(sys.argv[3]))
def expected(i):
 return edited.get(i, i + 1)
def values(i):
 b = expected(i)
 return [b, b * 2, b + 2, 5]
if p.endswith('.csv'):
 with open(p, encoding='utf-8-sig', newline='') as f:
  sheet = list(csv.reader(f))
 assert sheet[0] == [f'column_{i}' for i in range(10)], sheet[0]
 assert len(sheet) == rows + 1, len(sheet)
 for i, row in enumerate(sheet[1:]):
  assert len(row) == 10 and row[0] == f'Row {i + 1}', (i, row)
  assert [float(row[c]) for c in (1, 7, 8, 9)] == values(i), (i, row)
else:
 ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
 with zipfile.ZipFile(p) as z:
  sheet = E.fromstring(z.read('xl/worksheets/sheet1.xml')).findall('s:sheetData/s:row', ns)
 assert len(sheet) == rows + 1, len(sheet)
 for i, row in enumerate(sheet[1:]):
  cells = {c.get('r'): c for c in row.findall('s:c', ns)}
  assert len(cells) == 10, (i, len(cells))
  checked = [cells[f'{c}{i + 2}'] for c in 'BHIJ']
  assert all(c.find('s:f', ns) is not None for c in checked[1:]), i
  assert [float(c.findtext('s:v', namespaces=ns)) for c in checked] == values(i), i
`, file, String(rowCount), JSON.stringify(edits)], { stdio: "inherit" });
}

let context, page;
try {
  const folder = path.join(work, "formula-table");
  await writeFixture(folder, rowCount,
    ["text", "number", "number", "date", "boolean", "text", "number", "number", "number", "number"],
    (i, ref) => [text(`Row ${i + 1}`), number(i + 1), number(2), { kind: "date", value: "2026-10-20" },
      { kind: "boolean", value: true }, text("Filled"), number(3),
      add(ref(1), ref(1)), add(ref(1), ref(2)), add(ref(2), ref(6))]);

  context = await chromium.launchPersistentContext(path.join(work, "profile"), { headless: true,
    ...(process.env.WORK_CHROMIUM ? { executablePath: process.env.WORK_CHROMIUM } : {}),
    ...(process.env.TACHIKO_TEST_SINGLE_PROCESS === "1" ? { args: ["--single-process"] } : {}) });
  await installDistRoutes(context, dist);
  await observeWorkWasm(context);
  await observeCapacity(context);
  page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(LOCAL_ORIGIN);
  await waitForColdHome(page);

  const button = name => page.getByRole("button", { name, exact: true });
  const dialog = name => page.getByRole("dialog", { name, exact: true });
  const grid = page.getByRole("grid", { name: "Table", exact: true });
  const row = index => grid.locator(`tbody tr[aria-rowindex="${index + 2}"]`);
  const cell = (index, column) => row(index).locator("td").nth(column);
  const ready = () => page.getByTestId("project-ready").and(page.locator('[aria-busy="false"]')).waitFor();
  const open = files => page.getByTestId("open-project").setInputFiles(files);
  const gridSize = async () => Number(await grid.getAttribute("aria-rowcount")) - 1
    - await grid.locator(".ts-entry-row").count() - await grid.locator(".ts-totals-row").count();
  const reveal = async index => {
    await grid.evaluate((table, i) => {
      const scroll = table.closest(".ts-grid-scroll");
      // Include virtual spacers in the measurement. A single mounted row can
      // differ from the grid's pitch, which compounds over a distant jump.
      const rows = Number(table.getAttribute("aria-rowcount")) - 1
        - table.querySelectorAll("tfoot tr[aria-rowindex]").length;
      const pitch = table.tBodies[0].offsetHeight / rows;
      scroll.scrollTop = Math.max(0, i * pitch - scroll.clientHeight / 2);
    }, index);
    await row(index).waitFor();
  };
  const cellsAre = (index, pairs, mark) => page.waitForFunction(([i, values, mark]) => {
    const tr = document.querySelector(`table[aria-label="Table"] tbody tr[aria-rowindex="${i + 2}"]`);
    const matches = values.every(([column, value]) => tr?.cells[column + 1]?.textContent.trim() === String(value));
    if (matches && mark) performance.mark(mark);
    return matches;
  }, [index, pairs, mark]);
  const formulaValues = value => [[1, value], [7, value * 2], [8, value + 2], [9, 5]];
  const openAndMeasure = async (label, action, value) => {
    const finish = await traceOpen(context, label);
    await page.evaluate(({ label, expected }) => {
      const observer = new MutationObserver(() => {
        const opening = document.querySelector('[data-testid="opening-window"]');
        const tr = opening?.querySelector("tbody tr.ts-row");
        if (tr?.cells[2]?.getAttribute("aria-readonly") !== "false" ||
          !expected.every(([column, value]) => tr?.cells[column + 1]?.textContent.trim() === String(value))) return;
        observer.disconnect();
        requestAnimationFrame(() => {
          if (opening.isConnected && !opening.inert && tr.getBoundingClientRect().height > 0) {
            performance.mark(`g1:${label}:first-window`);
          }
        });
      });
      observer.observe(document.body, { childList: true, subtree: true });
      performance.mark(`g1:${label}:start`);
    }, { label, expected: formulaValues(value) });
    const ms = await timed(label, async () => {
      await action();
      await page.waitForFunction(label => performance.getEntriesByName(`g1:${label}:first-window`).length > 0, label);
      await cellsAre(0, formulaValues(value), `g1:${label}:visible`);
    }, 3000);
    await ready();
    const { sheetMs, firstWindowMs, firstWindowSheetMs } = await finish(ms);
    measure(`${label}_sheet`, sheetMs);
    measure(`${label}_first_window`, firstWindowMs);
    measure(`${label}_first_window_sheet`, firstWindowSheetMs);
  };

  console.log(`FIXTURE ${rowCount} rows x 10 columns, 3 formula columns, ${new Date().toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" })} JST`);
  await openAndMeasure("open", () => open(folder), 1);
  assert.equal(await gridSize(), rowCount);
  const requests = () => page.evaluate(() => ({ ...window.__capacityEvidence.requests }));
  const openRequests = await requests();
  assert.ok(openRequests.query_table_window > 0, "open reads real Work windows");
  console.log(`PASS open used ${openRequests.query_table_window} Work windows`);

  const finishTrace = await traceEdits(context, process.env.WORKING_SIZE_PROFILE === "1");
  const edits = [], samples = [];
  for (let i = 0; i < 30; i++) {
    const index = Math.round(i * lastRow / 29), value = 20001 + i;
    edits.push([index, value]);
    await reveal(index);
    await cell(index, 1).dblclick();
    const editor = page.getByTestId("cell-editor");
    await editor.fill(String(value));
    await page.evaluate(mark => { performance.mark(mark); }, `g1:edit-${i}:start`);
    samples.push(await timed(null, async () => {
      await editor.press("Enter");
      await cellsAre(index, formulaValues(value), `g1:edit-${i}:visible`);
    }));
  }
  const sorted = [...samples].sort((a, b) => a - b);
  measure("edit_p50", sorted[14]);
  measure("edit_p95", sorted[28], 100);
  measure("edit_max", sorted[29]);
  measure("edit_sheet_p95", await finishTrace(samples), 50);
  assert.equal((await requests()).query_table, openRequests.query_table, "scalar edits never reload the whole table");
  await timed("undo_final_row", async () => {
    await button("Undo").click();
    await ready();
    await reveal(lastRow);
    await cellsAre(lastRow, formulaValues(rowCount));
  });
  edits.pop();

  await timed("save", async () => {
    await button("Save a copy").click();
    const save = dialog("Save a copy");
    await save.getByLabel("Copy name", { exact: true }).fill("Working size copy");
    await save.getByRole("button", { name: "Create copy", exact: true }).click();
    await save.waitFor({ state: "detached" });
    await page.getByTestId("save-status").filter({ hasText: "Saved on this device" }).waitFor();
  });
  await page.reload();
  await waitForColdHome(page);
  await openAndMeasure("reopen", () => button("Open saved Working size copy").click(), edits[0][1]);
  assert.equal(await gridSize(), rowCount);
  for (const [index, value] of [edits[15], [lastRow, rowCount]]) {
    await reveal(index);
    await cellsAre(index, formulaValues(value));
  }

  await page.getByRole("tab", { name: "Import & export", exact: true }).click();
  for (const format of ["csv", "xlsx"]) {
    const file = path.join(work, `working-size.${format}`);
    await timed(`export_${format}`, async () => {
      await button(`Prepare ${format.toUpperCase()}`).click();
      const confirm = dialog("Confirm download");
      await confirm.waitFor();
      const download = page.waitForEvent("download");
      await confirm.getByRole("button", { name: "Download", exact: true }).click();
      await (await download).saveAs(file);
      await confirm.waitFor({ state: "detached" });
    });
    assertExport(file, edits);
  }

  // Clear cannot target formula cells. Use #373's all-stored geometry for the full batch.
  const bulk = path.join(work, "bulk-table");
  await writeFixture(bulk, 4000, Array(25).fill("text"),
    i => Array.from({ length: 25 }, (_, c) => text(`r${i}c${c}`)));
  await page.reload();
  await waitForColdHome(page);
  await open(bulk);
  const firstOpeningCell = page.getByTestId("opening-window").locator('tbody tr[aria-rowindex="2"] td[aria-readonly="false"]').first();
  await firstOpeningCell.press("F2");
  const openingEditor = page.getByTestId("cell-editor");
  await openingEditor.fill("Edited while opening");
  await openingEditor.press("Enter");
  await ready();
  await cellsAre(0, [[0, "Edited while opening"]]);
  await button("Undo").click();
  await ready();
  await cellsAre(0, [[0, "r0c0"]]);
  await reveal(3999);
  await cellsAre(3999, [[24, "r3999c24"]]);
  await reveal(0);
  await cellsAre(0, [[0, "r0c0"]]);
  await cell(0, 0).click();
  await page.keyboard.press("Control+Shift+End");
  const beforeClear = await requests();
  await timed("clear_100000", async () => {
    await page.keyboard.press("Backspace");
    await page.locator(".ts-clipboard-status").filter({ hasText: "Cleared 100000 cells." }).waitFor();
    await ready();
  });
  assert.equal((await requests()).edit_cells, (beforeClear.edit_cells ?? 0) + 1, "one atomic clear request");
  await reveal(0);
  await cellsAre(0, [[0, ""]]);
  await reveal(3999);
  await cellsAre(3999, [[24, ""]]);
  await timed("undo_100000", async () => {
    await button("Undo").click();
    await ready();
    await reveal(0);
    await cellsAre(0, [[0, "r0c0"]]);
    await reveal(3999);
    await cellsAre(3999, [[24, "r3999c24"]]);
  });
  assert.ok(await button("Undo").isDisabled(), "the clear creates exactly one Undo entry");

  await fillDraftCell(page, grid.locator(".ts-entry-row [data-entry-field]").first(), "One cell over");
  const beforeRefusal = await page.evaluate(() => window.__capacityEvidence.replies.published ?? 0);
  await button("Add row").click();
  const refusal = page.getByRole("alert").filter({ hasText: "This workbook can hold up to 100,000 filled cells; this change would make 100,001. Nothing was changed." });
  await refusal.waitFor();
  const receipt = await page.evaluate(() => {
    const { replies, tail } = window.__capacityEvidence;
    const insert = tail.findLast(item => item.direction === "request" && item.type === "insert_row");
    const reply = tail.find(item => item.direction === "reply" && item.id === insert?.id);
    return { published: replies.published ?? 0, revision: insert?.expected_revision, error: reply?.error };
  });
  assert.equal(receipt.error?.code, "capacity_exceeded");
  assert.equal(receipt.error.limit, "populated_cells");
  assert.equal(receipt.error.maximum, 100_000);
  assert.equal(receipt.error.attempted, 100_001);
  assert.equal(receipt.error.current_revision, receipt.revision);
  assert.equal(receipt.published, beforeRefusal);
  await cellsAre(3999, [[24, "r3999c24"]]);
  console.log("PASS typed over-limit refusal: populated_cells maximum=100000 attempted=100001, no publication");

  console.log("PASS: G1 10000 x 10 open, 30 edits, final-row Undo, Save, reopen, CSV/XLSX, typed refusal, and atomic 100000-cell clear/Undo");
} catch (error) {
  if (page) await capacitySnapshot(page, "G1 failure").catch(() => {});
  throw error;
} finally {
  await context?.close();
  await rm(work, { recursive: true, force: true });
}
