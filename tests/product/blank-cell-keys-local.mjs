import { expect } from "@playwright/test";
import { chromium } from "playwright-core";
import { LOCAL_ORIGIN, installDistRoutes } from "./dist-routes.mjs";
import { waitForColdHome } from "./home-entry.mjs";

const dist = process.env.WORK_DIST;
if (!dist) { console.error("BLOCKED: WORK_DIST must name a built product."); process.exit(78); }

const browser = await chromium.launch({ headless: true,
  ...(process.env.WORK_CHROMIUM ? { executablePath: process.env.WORK_CHROMIUM } : {}),
  ...(process.env.TACHIKO_TEST_SINGLE_PROCESS === "1" ? { args: ["--single-process"] } : {}),
});

async function tabAcrossRow(page, cell, row, start, next) {
  await start.click();
  for (const [index, value] of ["x", "y", "z"].entries()) {
    await page.keyboard.press(value);
    await page.keyboard.press(index === 2 ? "Enter" : "Tab");
    await expect(cell(row, index + 1)).toHaveText(value);
    await expect(index === 2 ? next : cell(row, index + 2)).toBeFocused();
  }
}

const cases = [
  ["A: Shift+A, Apple, Enter advances down", async ({ page, editor, cell, draft, blank }) => {
    await blank.click();
    await page.keyboard.press("Shift+A");
    await expect(editor).toHaveValue("A");
    await page.keyboard.type("pple");
    await page.keyboard.press("Enter");
    await expect(cell(3, 0)).toHaveText("Apple");
    await expect(draft(0)).toBeFocused();
  }],
  ["B: Shift+5 starts editing with %", async ({ page, editor, blank }) => {
    await blank.click();
    await page.keyboard.press("Shift+Digit5");
    await expect(editor).toHaveValue("%");
    await page.keyboard.press("5");
    await expect(editor).toHaveValue("%5");
  }],
  ["C: Tab commits and advances right", async ({ page, editor, cell, blank }) => {
    await blank.click();
    await page.keyboard.press("x");
    await expect(editor).toHaveValue("x");
    await page.keyboard.press("Tab");
    await expect(cell(3, 0)).toHaveText("x");
    await expect(cell(3, 1)).toBeFocused();
  }],
  ["D: allocated cell keyboard behavior", async ({ page, editor, cell }) => {
    await cell(0, 0).click();
    await page.keyboard.press("Shift+A");
    await expect(editor).toHaveValue("A");
    await page.keyboard.type("pple");
    await page.keyboard.press("Enter");
    await expect(cell(0, 0)).toHaveText("Apple");
    await expect(cell(1, 0)).toBeFocused();

    await page.keyboard.press("Shift+Digit5");
    await expect(editor).toHaveValue("%");
    await page.keyboard.press("5");
    await expect(editor).toHaveValue("%5");
    await page.keyboard.press("Escape");

    await cell(0, 0).click();
    await page.keyboard.press("x");
    await expect(editor).toHaveValue("x");
    await page.keyboard.press("Tab");
    await expect(cell(0, 0)).toHaveText("x");
    await expect(cell(0, 1)).toBeFocused();
  }],
  ["E: Tab sequence starts in a blank row", async ({ page, cell, draft }) => {
    await tabAcrossRow(page, cell, 3, page.getByTestId("table-space:B5"), draft(1));
  }, 4],
  ["F: Tab sequence starts in an allocated row", async ({ page, cell }) => {
    await tabAcrossRow(page, cell, 0, cell(0, 1), cell(1, 1));
  }, 4],
  ["G: Tab sequence crosses into an unallocated column", async ({ page, cell, draft }) => {
    await page.getByTestId("table-space:B5").click();
    await page.keyboard.press("x");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("table-space:C5")).toBeFocused();
    await page.keyboard.press("y");
    await page.keyboard.press("Enter");
    await expect(cell(3, 1)).toHaveText("x");
    await expect(cell(3, 2)).toHaveText("y");
    await expect(draft(1)).toBeFocused();
  }],
  // #753: a Tab run that allocates two more columns still returns to its start column.
  ["H: Tab sequence allocating two columns returns Enter to its start column", async ({ page, cell, draft }) => {
    await page.getByTestId("table-space:B5").click();
    await page.keyboard.press("x");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("table-space:C5")).toBeFocused();
    await page.keyboard.press("y");
    await page.keyboard.press("Tab");
    await page.keyboard.press("z");
    await page.keyboard.press("Enter");
    await expect(cell(3, 1)).toHaveText("x");
    await expect(cell(3, 2)).toHaveText("y");
    await expect(cell(3, 3)).toHaveText("z");
    await expect(draft(1)).toBeFocused();
  }],
  // #756: keys typed after Enter while the Tab allocation is still pending are not dropped.
  ["I: keys typed after Enter during a pending Tab allocation land in the next row", async ({ page, cell }) => {
    await page.getByTestId("table-space:B5").click();
    await page.keyboard.press("x");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("table-space:C5")).toBeFocused();
    await page.keyboard.press("y");
    await page.keyboard.press("Tab");
    await page.keyboard.press("z");
    await page.keyboard.press("Enter");
    await page.keyboard.press("q");
    await page.keyboard.press("Enter");
    await expect(cell(3, 1)).toHaveText("x");
    await expect(cell(3, 2)).toHaveText("y");
    await expect(cell(3, 3)).toHaveText("z");
    await expect(cell(4, 1)).toHaveText("q");
  }],
];

try {
  for (const [name, run, columnCount = 2] of cases) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      await installDistRoutes(context, dist);
      const page = await context.newPage();
      await page.goto(LOCAL_ORIGIN);
      await waitForColdHome(page);
      await page.getByRole("button", { name: "New table", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "New table", exact: true });
      await dialog.getByLabel("Table name", { exact: true }).fill("Keyboard test");
      await dialog.getByLabel("Column 1 name", { exact: true }).fill("First");
      for (let column = 2; column <= columnCount; column++) {
        await dialog.getByRole("button", { name: "Add column", exact: true }).click();
        await dialog.getByLabel(`Column ${column} name`, { exact: true }).fill(["Second", "Third", "Fourth"][column - 2]);
      }
      await dialog.getByRole("button", { name: "Create table", exact: true }).click();
      await dialog.waitFor({ state: "detached" });
      const rows = page.locator("tbody tr.ts-row");
      const cell = (row, column) => rows.nth(row).locator("td[data-work-field]").nth(column);
      const draft = (column) => page.locator(".ts-entry-row td[data-entry-field]").nth(column);
      const editor = page.getByTestId("cell-editor");
      for (const [index, value] of ["seed", "other"].entries()) {
        await draft(0).click();
        await page.keyboard.type(value);
        await page.keyboard.press("Tab");
        await page.keyboard.type("value");
        await page.keyboard.press("Enter");
        await expect(cell(index, 0)).toHaveText(value);
      }
      await run({ page, editor, cell, draft, blank: page.getByTestId("table-space:A5") });
      console.log(`PASS ${name}`);
    } catch (error) {
      console.error(`FAIL ${name}\n${error.message}`);
      process.exitCode = 1;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
