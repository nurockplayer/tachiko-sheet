// Read-only evidence: copy actual public Worker table replies. Never dispatch a
// command or replace a reply; ordinary UI actions remain the only writer.
export async function observeTableProjections(context) {
  await context.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", event => {
          const response = event.data.response;
          if (response?.type === "table") {
            this.__windowTable = null;
            window.__observedTable = structuredClone(response.payload);
          }
          // Open can supply the first rows. Later replies can arrive out of order
          // when a byte-limited window needs a continuation.
          const projection = response?.type === "opened_window" ? response.payload.window :
            response?.type === "table_window" ? response.payload : undefined;
          if (projection && (projection.rows.length > 0 || projection.total_rows === 0)) {
            const w = structuredClone(projection);
            if (w.start === 0 || this.__windowTable?.revision !== w.revision ||
                this.__windowTable.collection.key !== w.collection.key) {
              this.__windowTable = {
                ...(w.tracker_profile ? { tracker_profile: true } : {}),
                ...(w.native_table_profile ? { native_table_profile: true } : {}),
                revision: w.revision, collection: w.collection, columns: w.columns, rows: Array(w.total_rows),
              };
            }
            const table = this.__windowTable;
            w.rows.forEach((row, index) => { table.rows[w.start + index] = row; });
            if (response.type === "table_window" && !table.rows.includes(undefined)) {
              window.__observedTable = table;
              this.__windowTable = null;
            }
          }
        });
      }
    };
  });
}

export async function observedTable(page) {
  await page.waitForFunction(() => Boolean(window.__observedTable));
  return page.evaluate(() => window.__observedTable);
}
