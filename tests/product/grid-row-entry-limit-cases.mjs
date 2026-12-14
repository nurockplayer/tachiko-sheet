import assert from "node:assert/strict";
import { draftActions } from "./grid-row-entry-driver.mjs";

// Ordinary import and real Worker publications. Delay only actual replies to
// prove that an asynchronous completion respects a newer user focus choice.
export async function runInsertionLimitFocusCases({ page, ready, projection, checks }) {
  const action = name => page.getByRole("button", { name, exact: true });
  const settle = async () => {
    await ready(page);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  try {
    if (await action("Close project").count()) await action("Close project").click();
    const closing = page.getByRole("dialog", { name: "Unsaved work", exact: true });
    if (await closing.count()) await closing.getByRole("button", { name: "Close without saving", exact: true }).click();
    await action("New table").waitFor();
    await action("New table").click();
    const setup = page.getByRole("dialog", { name: "New table", exact: true });
    await setup.getByLabel("Table name", { exact: true }).fill("Limit focus");
    await setup.getByLabel("Column 1 name", { exact: true }).fill("Item");
    await setup.getByRole("button", { name: "Add column", exact: true }).click();
    await setup.getByLabel("Column 2 name", { exact: true }).fill("Note");
    await setup.getByRole("button", { name: "Create table", exact: true }).click();
    await settle();
    const firstDraft = page.locator('.ts-entry-row [data-entry-field]').first();
    await firstDraft.evaluate(node => {
      const data = new DataTransfer();
      data.setData("text/plain", Array.from({ length: 9999 }, (_, i) => `item-${i}\tnote-${i}`).join("\n"));
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await page.locator('.ts-clipboard-status').filter({ hasText: "Added 9999 rows" }).waitFor();
    await settle();
    // A plain table follows Work's 20,000-row working-size bound (#281 corpus 25);
    // one more 10,000-row paste brings it to one row below that bound.
    await page.locator('.ts-entry-row [data-entry-field]').first().evaluate(node => {
      const data = new DataTransfer();
      data.setData("text/plain", Array.from({ length: 10000 }, (_, i) => `more-${i}\tnote-${i}`).join("\n"));
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await page.locator('.ts-clipboard-status').filter({ hasText: "Added 10000 rows" }).waitFor();
    await settle();
    const before = await projection(page);
    assert.equal(before.native_table_profile, true, "real working-size table is native");
    assert.equal(before.rows.length, 19999, "stored records exclude the draft");
    const column = before.columns[1];
    assert.ok(column, "use a non-first column to verify same-column focus");
    const beforeIds = new Set(before.rows.map(row => row.id));
    for (const submit of ["Enter", "Add row"]) {
      for (const newer of [null, "reply", "frame"]) {
        const entry = page.locator(`.ts-entry-row [data-entry-field="${column.id}"]`);
        // Keyboard entry avoids a second pointer click racing the long grid's
        // focus-reveal scroll after Undo restores the draft at the bottom.
        await entry.focus();
        await entry.press("F2");
        await page.getByTestId("cell-editor").fill(`${submit}-${newer}`);
        await entry.focus();
        if (newer === "reply") await page.evaluate(() => { window.__rowEvidence.holdNextMutationReply = "insert_row"; });
        if (newer === "frame") await page.evaluate(() => {
          window.__rowEvidence.insertPublished = false;
          window.__rowEvidence.holdInsertFrames = true;
        });
        if (submit === "Enter") await entry.press("Enter");
        else await draftActions(page).getByRole("button", { name: "Add row", exact: true }).click();
        const destination = page.getByTestId(`cell:${before.rows[0].id}:${before.columns[0].id}`);
        if (newer === "reply") {
          await page.waitForFunction(() => window.__rowEvidence.heldReplies?.length > 0);
          await destination.focus();
          await page.evaluate(() => {
            const evidence = window.__rowEvidence;
            for (const data of evidence.heldReplies.splice(0)) evidence.liveWorker.dispatchEvent(new MessageEvent("message", { data }));
          });
        }
        if (newer === "frame") {
          await page.waitForFunction(() => window.__rowEvidence.insertFrames?.length > 0 && !document.querySelector(".ts-entry-row"), null, { polling: 20 });
          await destination.focus();
          await page.evaluate(() => {
            const evidence = window.__rowEvidence;
            evidence.holdInsertFrames = false;
            for (const callback of evidence.insertFrames.splice(0)) callback(performance.now());
          });
        }
        await settle();
        const after = await projection(page);
        assert.equal(after.rows.length, 20000);
        const inserted = after.rows.filter(row => !beforeIds.has(row.id));
        assert.equal(inserted.length, 1, "one inserted record");
        assert.equal(inserted[0].fields.find(field => field.target.field === column.id).stored.value, `${submit}-${newer}`);
        assert.equal(await page.locator(".ts-entry-row").count(), 0);
        assert.equal(await action("Add row").count(), 0);
        const limit = page.locator('.ts-native-insertion-limit[role="status"]');
        assert.equal(await limit.textContent(), "This table has reached the 20,000-row limit for adding rows here. Nothing was changed.");
        const target = newer ? destination : page.getByTestId(`cell:${inserted[0].id}:${column.id}`);
        assert.equal(await target.evaluate(node => document.activeElement === node), true,
          `${submit}: ${newer ? "preserve newer focus" : "focus inserted cell in the same column"}`);
        assert.equal(await page.evaluate(() => document.activeElement?.matches('td[data-work-field]') ?? false), true);
        await action("Undo").click(); await settle();
        assert.deepEqual((await projection(page)).rows, before.rows, "one Undo restores all 19,999 original records");
        assert.equal(await page.locator(".ts-entry-row").count(), 1);
        checks.push(`insertion-limit-19999-to-20000-${submit === "Enter" ? "enter" : "button"}-${newer ? `newer-${newer}-focus-preserved` : "inserted-cell-focused"}`);
      }
    }
    // #715: a refused keyboard Insert Rows near the top of a long table must be
    // visible where the user acted, not in the draft footer below the grid.
    const headers = page.locator("tbody tr.ts-row th");
    await headers.nth(0).click();
    await headers.nth(1).click({ modifiers: ["Shift"] });
    const anchor = page.getByTestId(`cell:${before.rows[0].id}:${before.columns[0].id}`);
    await anchor.focus();
    const rowsBefore = (await projection(page)).rows;
    await anchor.press("Control+=");
    await settle();
    const refusal = page.locator('[role="alert"]').filter({ hasText: "Nothing was changed." });
    await refusal.waitFor();
    const box = await refusal.boundingBox();
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    assert.ok(box && box.y >= 0 && box.y + box.height <= viewport.height && box.x >= 0 && box.x < viewport.width,
      `keyboard Insert Rows refusal is inside the viewport (box ${JSON.stringify(box)}, viewport ${JSON.stringify(viewport)})`);
    assert.deepEqual((await projection(page)).rows, rowsBefore, "refused insert changes nothing");
    assert.equal(await anchor.evaluate(node => document.activeElement === node), true, "focus stays where the user acted");
    checks.push("insertion-limit-keyboard-insert-rows-refusal-visible-in-viewport");
    await action("Close project").click();
    const unsaved = page.getByRole("dialog", { name: "Unsaved work", exact: true });
    if (await unsaved.count()) await unsaved.getByRole("button", { name: "Close without saving", exact: true }).click();
    await action("New table").waitFor();
  } finally { /* The caller owns the browser and project lifecycle. */ }
}
