// #133: imported data stays recognizable through the normal Home import path.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { launchIsolatedBrowser } from "./isolated-browser.mjs";
import { LOCAL_ORIGIN, installDistRoutes } from "./dist-routes.mjs";
import { homeImportInput, waitForColdHome } from "./home-entry.mjs";

const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const dist = process.env.WORK_DIST ?? path.join(root, "dist-acceptance");
const messyCsv = path.join(root, "acceptance", "j3-interop", "fixtures", "messy.csv");
const launchOptions = { headless: true, ...(process.env.WORK_CHROMIUM ? { executablePath: process.env.WORK_CHROMIUM } : {}), ...(process.env.TACHIKO_TEST_SINGLE_PROCESS === "1" ? { args: ["--single-process"] } : {}) };
const ready = (page) => page.locator('[data-testid="project-ready"][aria-busy="false"]').waitFor();

// A minimal but real XLSX (the same package shape as Work's fixtures): one
// Text sheet, headers in row 1. Text is written literally so a name like
// `_x000D_` reaches Work as the escaped character Excel would store.
function writeXlsx(file, sheetName, headers, rows, options = {}) {
  execFileSync("python3", ["-I", "-c", String.raw`
import json, sys, zipfile
MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL = "http://schemas.openxmlformats.org/package/2006/relationships"
target, sheet_name, headers, options = sys.argv[1], sys.argv[2], json.loads(sys.argv[3]), json.loads(sys.argv[4])
rows = json.load(sys.stdin)
def text(value):
    return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
def column(index):
    name = ""
    while index:
        index, remainder = divmod(index - 1, 26)
        name = chr(65 + remainder) + name
    return name
body = ""
for row_number, row in enumerate([headers, *rows], 1):
    cells = "".join(
        '<c r="%s%d" t="str"><v>%s</v></c>' % (column(index + 1), row_number, text(value))
        for index, value in enumerate(row)
    )
    body += '<row r="%d">%s</row>' % (row_number, cells)
parts = {
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": '<Relationships xmlns="%s"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' % REL,
    "xl/workbook.xml": '<workbook xmlns="%s" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="%s" sheetId="1" r:id="rId1"/></sheets></workbook>' % (MAIN, text(sheet_name)),
    "xl/_rels/workbook.xml.rels": '<Relationships xmlns="%s"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' % REL,
    "xl/worksheets/sheet1.xml": '<worksheet xmlns="%s">%s<sheetData>%s</sheetData></worksheet>' % (
        MAIN,
        ('<cols><col min="1" max="%d" width="%s"/></cols>' % (len(headers), options["width"])) if options.get("width") else "",
        body,
    ),
}
if options.get("excelMetadata"):
    book = "xl/workbook.xml"
    sheet = "xl/worksheets/sheet1.xml"
    if options.get("cachedFormula"):
        parts[sheet] = parts[sheet].replace('<c r="B2" t="str"><v>1</v></c>', '<c r="B2"><v>1</v></c>').replace('<c r="C2" t="str"><v>10</v></c>', '<c r="C2"><v>10</v></c>').replace('<c r="D2" t="str"><v>10</v></c>', '<c r="D2"><f>IF(B2="","",B2*C2)</f><v>10</v></c>')
    parts[book] = parts[book].replace("<sheets>", '<fileVersion appName="xl"/><workbookPr/><bookViews><workbookView/></bookViews><sheets>').replace("</workbook>", '<calcPr calcId="124519"/></workbook>')
    parts[sheet] = parts[sheet].replace("<sheetData>", '<sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>').replace("<row ", '<row spans="1:2" ')
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
    for name, content in sorted(parts.items()):
        entry = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        entry.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(entry, content.encode())
`, file, sheetName, JSON.stringify(headers), JSON.stringify(options)], { input: JSON.stringify(rows) });
  return file;
}

// The raw sheet XML of a downloaded XLSX, to see what Excel will read.
function sheetXml(file) {
  return execFileSync("python3", ["-I", "-c", String.raw`
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    sys.stdout.write("\n".join(
        archive.read(name).decode("utf-8") for name in archive.namelist() if name.endswith(".xml")
    ))
`, file], { encoding: "utf8", maxBuffer: 8 << 20 });
}

const browser = await launchIsolatedBrowser(chromium, launchOptions);
try {
  const context = await browser.newContext();
  await installDistRoutes(context, dist);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(LOCAL_ORIGIN);
  await waitForColdHome(page);
  await (await homeImportInput(page)).setInputFiles(messyCsv);
  const dialog = page.getByRole("dialog", { name: "Review import preview", exact: true });
  await dialog.waitFor();

  const preview = dialog.getByRole("table", { name: /^First rows of / });
  assert.deepEqual(await preview.locator("thead th").allTextContents(), ["item", "quantity", "price"]);
  assert.deepEqual(
    await preview.locator("tbody tr").evaluateAll((rows) => rows.map((row) => Array.from(row.cells, (cell) => cell.textContent))),
    [[" PEN ", "3", "200"], ["NOTE", "2", "500"], [" PEN ", "3", "200"]],
    "the review shows the user's actual first rows, whitespace included",
  );
  assert.equal(await preview.locator("tbody td").first().evaluate((cell) => getComputedStyle(cell).whiteSpace), "pre", "leading/trailing spaces stay visible");
  const types = dialog.locator(".ts-import-column select");
  assert.deepEqual(await types.evaluateAll((selects) => selects.map((select) => select.value)), ["text", "number", "number"],
    "plain numeric columns are suggested as Number; other text stays Text");
  assert.equal(await dialog.getByText("Number suggested from its values").count(), 2);
  // Notes that only confirm faithful reading are tucked away, not shown as warnings.
  assert.equal(await dialog.getByText(/Numbers are not guessed from regional formatting/).isVisible(), false);
  assert.equal(await dialog.getByText("Nothing in this file needs your attention before import.").isVisible(), true);
  const details = dialog.locator("summary", { hasText: /^Import details \(\d+\)$/ });
  await details.click();
  assert.equal(await dialog.getByText(/Numbers are not guessed from regional formatting/).isVisible(), true);
  // The disclosure is part of the modal focus trap in both directions.
  for (const key of ["Tab", "Shift+Tab"]) {
    await details.focus();
    for (let step = 0; step < 12; step++) {
      await page.keyboard.press(key);
      assert.equal(await dialog.evaluate((root) => root.contains(document.activeElement)), true, `${key} stays inside the import review`);
    }
  }

  await dialog.getByRole("button", { name: "Import file", exact: true }).click();
  await page.locator('[data-testid="project-ready"][aria-busy="false"]').waitFor();
  assert.equal(await page.locator("h1.ts-title").textContent(), "messy.csv", "the work is named after the file");
  assert.equal(await page.locator("#ts-active-table option:checked").textContent(), "messy", "the table is named after the file");
  const grid = page.getByRole("grid", { name: "Table", exact: true });
  assert.deepEqual(await grid.locator("thead th").allTextContents(), ["Row", "item", "quantity", "price"], "the grid uses source headers");
  await context.close();

  // Large lossless numeric columns still suggest Number; the user confirms.
  const work = await mkdtemp(path.join(tmpdir(), "tachiko-recognizable-"));
  try {
    const large = path.join(work, "orders-65.csv");
    await writeFile(large, ["item,qty,price", ...Array.from({ length: 65 }, (_, index) => `item ${index},${index + 1},${(index + 1) * 10}`)].join("\r\n") + "\r\n");
    const largeContext = await browser.newContext();
    await installDistRoutes(largeContext, dist);
    const largePage = await largeContext.newPage();
    largePage.setDefaultTimeout(15_000);
    await largePage.goto(LOCAL_ORIGIN);
    await waitForColdHome(largePage);
    await (await homeImportInput(largePage)).setInputFiles(large);
    const largeDialog = largePage.getByRole("dialog", { name: "Review import preview", exact: true });
    await largeDialog.waitFor();
    assert.deepEqual(await largeDialog.locator(".ts-import-column select").evaluateAll((selects) => selects.map((select) => select.value)), ["text", "number", "number"]);
    assert.equal(await largeDialog.getByText("First 5 of 65 rows").count(), 1);
    await largeDialog.getByRole("button", { name: "Import file", exact: true }).click();
    await largePage.locator('[data-testid="project-ready"][aria-busy="false"]').waitFor();
    assert.equal(await largePage.locator("h1.ts-title").textContent(), "orders-65.csv");
    await largeContext.close();
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  console.log(JSON.stringify({ case: "#133 recognizable CSV import: preview, suggestions, names, 65-row mixed types", status: "PASS" }));

  // #772: an Excel file with a declared column width and more rows than an
  // ordinary import takes still opens, and keeps the width.
  // #778: Excel's repeated worksheet metadata must not bury the user's data.
  const previewWork = await mkdtemp(path.join(tmpdir(), "tachiko-import-preview-"));
  try {
    const file = writeXlsx(path.join(previewWork, "orders.xlsx"), "Orders", ["Item", "Note"],
      Array.from({ length: 300 }, (_, i) => [`item ${i + 1}`, "in stock"]), { excelMetadata: true });
    const ordersContext = await browser.newContext({ viewport: { width: 1200, height: 700 } });
    await installDistRoutes(ordersContext, dist);
    const ordersPage = await ordersContext.newPage();
    await ordersPage.goto(LOCAL_ORIGIN);
    await waitForColdHome(ordersPage);
    await (await homeImportInput(ordersPage)).setInputFiles(file);
    const review = ordersPage.getByRole("dialog", { name: "Review import preview" });
    await review.waitFor();
    const first = review.getByRole("cell", { name: "item 1", exact: true });
    const type = review.locator(".ts-import-column select").first();
    for (const target of [first, type]) {
      assert.ok(await target.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), "first data cell and column type are visible before scrolling");
    }
    assert.doesNotMatch(await review.innerText(), /}fileVersion|}sheetViews|row@spans/);
    const metadata = review.locator("details").filter({ hasText: "}fileVersion" });
    await metadata.locator("summary").press("Enter");
    assert.match(await metadata.innerText(), /}sheetViews/);
    assert.match(await metadata.innerText(), /row@spans/);
    await review.getByRole("button", { name: "Import file", exact: true }).click();
    await ready(ordersPage);
    const ordersGrid = ordersPage.getByRole("grid", { name: "Table", exact: true });
    await ordersGrid.getByText("item 1", { exact: true }).click();
    await ordersPage.keyboard.press("Control+End");
    await ordersGrid.getByText("item 300", { exact: true }).waitFor();
    await ordersContext.close();

    // The core may only identify a kept formula after the user confirms types.
    const cached = writeXlsx(path.join(previewWork, "cached.xlsx"), "Orders", ["Item", "Qty", "Price", "Total"],
      [["PEN", "1", "10", "10"]], { excelMetadata: true, cachedFormula: true });
    const cachedContext = await browser.newContext();
    await installDistRoutes(cachedContext, dist);
    const cachedPage = await cachedContext.newPage();
    await cachedPage.goto(LOCAL_ORIGIN);
    await waitForColdHome(cachedPage);
    await (await homeImportInput(cachedPage)).setInputFiles(cached);
    await cachedPage.getByRole("dialog", { name: "Review import preview" }).getByRole("button", { name: "Import file", exact: true }).click();
    await ready(cachedPage);
    await cachedPage.getByRole("tab", { name: "Import & export", exact: true }).click();
    const warning = cachedPage.getByRole("region", { name: "Import & export changes and warnings" })
      .getByRole("listitem").filter({ hasText: "Orders!D2" });
    assert.equal(await warning.count(), 1, "kept value names the actual Excel cell");
    assert.match(await warning.innerText(), /(?:not|n’t|n't) recalculate/i);
    assert.match(await warning.innerText(), /IF\(B2/);
    // #773: a cached formula result and an ordinary number both read 10.
    await cachedPage.getByRole("tab", { name: "Table", exact: true }).click();
    const cells = cachedPage.getByRole("grid", { name: "Table", exact: true }).locator("tbody tr").first().locator("td[data-work-field]");
    const qty = cells.nth(1), price = cells.nth(2), total = cells.nth(3);
    const reason = /(?:not|n’t|n't) recalculate/i;
    const description = async cell => cell.evaluate(el => [
      el.getAttribute("aria-description"),
      ...(el.getAttribute("aria-describedby") ?? "").split(/\s+/).map(id => document.getElementById(id)?.textContent),
    ].join(" "));
    await total.click();
    assert.equal((await total.innerText()).trim(), "10");
    assert.match(await description(total), reason, "the grid explains why the retained total is static");
    assert.doesNotMatch(await description(price), reason, "a matching price is not a cached formula");
    assert.ok((await cachedPage.locator("body").innerText()).includes('=IF(B2="","",B2*C2)'), "the selected cell exposes its original Excel formula");
    assert.equal(await cachedPage.getByTestId("formula-bar-input").inputValue(), "10", "the original formula is not editable as a live calculation");

    async function replaceNumber(cell, value) {
      await cell.dblclick();
      const input = cachedPage.getByTestId("cell-editor");
      await input.fill(value);
      await input.press("Enter");
      await cell.filter({ hasText: value }).waitFor();
      await ready(cachedPage);
    }
    await replaceNumber(qty, "999");
    assert.equal((await total.innerText()).trim(), "10");
    assert.match(await description(total), reason);
    await replaceNumber(total, "55");
    assert.doesNotMatch(await description(total), reason, "an explicit replacement removes the mark");
    await total.click();
    await cachedPage.keyboard.press("Control+z");
    await total.filter({ hasText: "10" }).waitFor();
    assert.match(await description(total), reason, "Undo restores the mark");
    await cachedPage.keyboard.press("Control+y");
    await total.filter({ hasText: "55" }).waitFor();
    assert.doesNotMatch(await description(total), reason, "Redo removes it again");
    console.log(JSON.stringify({ case: "#773 retained value in the grid, edit and history", status: "PASS" }));
    // After a local restart only historical findings are available. Never
    // retarget one at a replaced cell, even if it once held the cached value.
    const action = name => cachedPage.getByRole("button", { name, exact: true });
    await action("Save a copy").click();
    await cachedPage.getByRole("textbox", { name: "Copy name", exact: true }).fill("Kept results");
    await action("Create copy").click();
    await cachedPage.getByTestId("save-status").filter({ hasText: "Saved on this device" }).waitFor();
    await cachedPage.reload();
    await waitForColdHome(cachedPage);
    await action("Open saved Kept results").click();
    await ready(cachedPage);
    assert.equal((await total.innerText()).trim(), "55");
    assert.doesNotMatch(await description(total), reason, "a historical finding cannot mark the replacement");
    const notice = cachedPage.locator(".ts-retained-excel");
    assert.equal(await notice.count(), 1, "the saved copy discloses the historical Excel risk in Table");
    assert.match(await notice.innerText(), /1 formula/i);
    assert.match(await notice.innerText(), reason);
    assert.equal(await action("Next retained Excel result").count(), 0);
    console.log(JSON.stringify({ case: "#773 saved import history does not mark a replacement", status: "PASS" }));
    await cachedContext.close();
    console.log(JSON.stringify({ case: "#778 Excel preview shows data and types before scrolling", status: "PASS" }));
  } finally {
    await rm(previewWork, { recursive: true, force: true });
  }

  // Work #638/#639: a sheet over the import limit is refused with its own
  // name and the limit, before any preview or work opens.
  const sizeWork = await mkdtemp(path.join(tmpdir(), "tachiko-import-size-"));
  try {
    const orders = (count) => writeXlsx(path.join(sizeWork, `orders-${count}.xlsx`), "Orders", ["Item", "Note"],
      Array.from({ length: count }, (_, index) => [`item ${index + 1}`, `note ${index + 1}`]), { width: 40 });
    const sizeContext = await browser.newContext();
    await installDistRoutes(sizeContext, dist);
    const sizePage = await sizeContext.newPage();
    sizePage.setDefaultTimeout(15_000);
    await sizePage.goto(LOCAL_ORIGIN);
    await waitForColdHome(sizePage);
    await (await homeImportInput(sizePage)).setInputFiles(orders(20_001));
    const refusal = sizePage.locator('p.ts-dialog-error[role="alert"]');
    await refusal.waitFor();
    assert.match(await refusal.textContent(), /^This file is outside what this beta can open: the sheet “Orders” has at least 20,001 rows; Tachiko can import up to 20,000 rows per sheet\. The workbook was not imported\./,
      "the refusal names the sheet, says how much was found and the limit, and that nothing was imported");
    const review = sizePage.getByRole("dialog", { name: "Review import preview", exact: true });
    assert.equal(await review.count(), 0, "an over-limit workbook opens no preview");
    assert.equal(await sizePage.locator('[data-testid="project-ready"]').count(), 0, "an over-limit workbook opens no work");
    console.log(JSON.stringify({ case: "#638/#639 over-limit import: names the sheet and the 20,000-row limit, imports nothing", status: "PASS" }));

    await (await homeImportInput(sizePage)).setInputFiles(orders(200));
    await review.waitFor();
    assert.equal(await review.getByText("First 5 of 200 rows").count(), 1);
    await review.getByRole("button", { name: "Import file", exact: true }).click();
    await ready(sizePage);
    const table = sizePage.getByRole("grid", { name: "Table", exact: true });
    await table.getByText("item 1", { exact: true }).waitFor();
    assert.equal(await table.getByText("item 200", { exact: true }).count(), 1, "the last row is in the table");
    const width = await table.locator("thead th").filter({ hasText: "Item" }).evaluate((header) => header.getBoundingClientRect().width);
    assert.ok(width > 250, `the 40-character Excel column width is kept, not the 160 px default (${width} px)`);
    await sizeContext.close();
    console.log(JSON.stringify({ case: "#772 formatted 200-row XLSX: previews, opens and keeps its column width", status: "PASS" }));
  } finally {
    await rm(sizeWork, { recursive: true, force: true });
  }

  // Work #639/#640: a literal SpreadsheetML escape in cell text decodes to the
  // character on import, downloads as the same escape, and re-imports unchanged.
  const escapeWork = await mkdtemp(path.join(tmpdir(), "tachiko-escape-"));
  try {
    const escaped = writeXlsx(path.join(escapeWork, "escapes.xlsx"), "Escapes", ["Item", "Note"], [["Cr", "Line1_x000D_Line2"]]);
    const escapeContext = await browser.newContext();
    await installDistRoutes(escapeContext, dist);
    const escapePage = await escapeContext.newPage();
    escapePage.setDefaultTimeout(15_000);
    await escapePage.goto(LOCAL_ORIGIN);
    await waitForColdHome(escapePage);
    await (await homeImportInput(escapePage)).setInputFiles(escaped);
    const escapePreview = escapePage.getByRole("dialog", { name: "Review import preview", exact: true });
    await escapePreview.waitFor();
    await escapePreview.getByRole("button", { name: "Import file", exact: true }).click();
    await ready(escapePage);
    const escapeGrid = escapePage.getByRole("grid", { name: "Table", exact: true });
    const note = () => escapeGrid.locator("tbody tr.ts-row").first().locator("td").nth(1).textContent();
    assert.equal(await note(), "Line1\rLine2", "the escaped character arrives as one cell value with a real line break");
    await escapePage.getByRole("tab", { name: "Import & export", exact: true }).click();
    await escapePage.getByRole("button", { name: "Prepare XLSX", exact: true }).click();
    const consent = escapePage.getByRole("dialog", { name: "Confirm download", exact: true });
    await consent.waitFor();
    const downloaded = escapePage.waitForEvent("download");
    await consent.getByRole("button", { name: "Download", exact: true }).click();
    const exported = path.join(escapeWork, "escapes-export.xlsx");
    await (await downloaded).saveAs(exported);
    await consent.waitFor({ state: "detached" });
    const xml = sheetXml(exported);
    assert.ok(xml.includes("Line1_x000D_Line2"), "the download writes the character as the _x000D_ escape again");
    assert.ok(!xml.includes("Line1\rLine2"), "no raw control character is written into the XML");
    await escapePage.getByRole("button", { name: "Close project", exact: true }).click();
    const unsaved = escapePage.getByRole("dialog", { name: "Unsaved work", exact: true });
    if (await unsaved.count()) await unsaved.getByRole("button", { name: "Close without saving", exact: true }).click();
    await waitForColdHome(escapePage);
    await (await homeImportInput(escapePage)).setInputFiles(exported);
    const reimportPreview = escapePage.getByRole("dialog", { name: "Review import preview", exact: true });
    await reimportPreview.waitFor();
    await reimportPreview.getByRole("button", { name: "Import file", exact: true }).click();
    await ready(escapePage);
    assert.equal(await note(), "Line1\rLine2", "the downloaded file imports with the same cell text");
    await escapeContext.close();
    console.log(JSON.stringify({ case: "#639/#640 SpreadsheetML escape: import decodes, download re-escapes, re-import keeps the text", status: "PASS" }));
  } finally {
    await rm(escapeWork, { recursive: true, force: true });
  }
} finally {
  await browser.close();
}
