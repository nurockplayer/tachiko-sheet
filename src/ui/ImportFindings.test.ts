// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";

import type { SheetShellProps } from "../contracts.js";
import { makeProps, makeView } from "./sheet-shell.test.fixtures.js";
import { SheetShell } from "./SheetShell.js";

describe("Excel import preview findings (#778)", () => {
  type Finding = NonNullable<NonNullable<SheetShellProps["interop"]>["importInspection"]>["source"]["ledger"][number];
  const MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}";
  const BOOK = "Source workbook construct is not represented or emitted; original source retains it";
  const SHEET = "Source worksheet construct is not represented or emitted; original source retains it";
  const GRID = "Source row/column attribute is not represented or emitted; original source retains it";
  const finding = (code: string, location: string, message: string, rest: Partial<Finding> = {}): Finding =>
    ({ category: "unsupported_safe_disabled", code, location, message, blocking: false, ...rest });
  const spans = finding("unmapped_grid_attribute", "Orders:row@spans", GRID);
  const inert = [
    ...["fileVersion", "bookViews", "calcPr"].map(name => finding("workbook_layout_rules", `xl/workbook.xml:${MAIN}${name}`, BOOK)),
    finding("workbook_properties", `xl/workbook.xml:${MAIN}workbookPr`, BOOK),
    ...["sheetViews", "sheetFormatPr", "pageMargins"].map(name => finding("worksheet_layout_rules", `Orders:${MAIN}${name}`, SHEET)),
    ...Array.from({ length: 100 }, () => spans),
    finding("unmapped_grid_attribute", "Orders:row@spans", "300 findings of this kind on Orders:row@spans; the first 100 are listed"),
  ];
  // Work 64f201e2's wording.
  const kept = (cell: string) => finding("unsupported_formula_kept_value", `Orders!${cell}`,
    "Kept Excel's last calculated value of =TODAY(); it will not recalculate in Tachiko, and export writes the value. Tachiko calculates numeric arithmetic, comparisons, binary MIN/MAX, IF, AND, OR, NOT, ROUND, ISBLANK, YEAR, MONTH, DAY, WEEKDAY, DAYS, SUM, AVERAGE or COUNT over one whole column, SUM, AVERAGE, COUNT, MIN or MAX over a supported partial vertical range, SUMIF, SUMIFS, AVERAGEIF, AVERAGEIFS, COUNTIF or COUNTIFS over whole columns with written number or blank criteria or a cell reference, and exact VLOOKUP, XLOOKUP or INDEX/MATCH over aligned data ranges with numeric results (IFNA supplies a missing-key fallback).",
    { category: "lossy_on_export" });
  const unknown = finding("future_code", "Orders!C3", "Something new was not kept.");

  async function withReview(ledger: Finding[], check: (container: HTMLElement) => void | Promise<void>, imported = false): Promise<void> {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const style = { number_format: null, bold: false, fill: null, wrap: false, border: false, alignment: null };
    try {
      await act(async () => root.render(createElement(SheetShell, makeProps({ view: imported ? makeView() : null, interop: {
        importInspection: imported ? null : { name: "orders.xlsx", format: "xlsx", source: {
          sheets: [{ name: "Orders", has_header: true, columns: [{ name: "Item", width: null }],
            rows: [[{ value: { kind: "text", value: "item 1" }, formula: null, style }]] }], ledger,
        } },
        metadata: null, ledger: imported ? ledger : [], cleanupPreview: null, downloadStatus: "idle", downloadError: null,
      } }))));
      await check(container);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  }
  const list = (container: HTMLElement, label: string) => container.querySelector<HTMLElement>(`ul[aria-label="${label}"]`);
  const warnings = (container: HTMLElement) => list(container, "Import preview changes and warnings");
  const more = (container: HTMLElement) => list(container, "More import changes and warnings");
  const jump = (container: HTMLElement) => Array.from(container.querySelectorAll("button")).find(button => /^Review [\d,]+ (more )?warnings?$/.test(button.textContent ?? ""));
  const precedes = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("puts Excel metadata behind Import details with every record available", async () => {
    await withReview([...inert, finding("bounded_workbook", "source", "Read.", { category: "native_equivalent" })], container => {
      expect(warnings(container)).toBeNull();
      expect(jump(container)).toBeUndefined();
      expect(container.textContent).toContain("Nothing in this file needs your attention before import.");
      const details = container.querySelector<HTMLDetailsElement>("details.ts-import-notes")!;
      expect(details.open).toBe(false);
      expect(details.querySelector("summary")!.textContent).toBe("Import details (308)");
      expect(details.querySelectorAll("li")).toHaveLength(inert.length + 1);
      expect(details.textContent).toContain(`xl/workbook.xml:${MAIN}fileVersion`);
    });
  });

  it.each([
    ["an unknown code", unknown],
    ["a similar code", finding("workbook_layout_rules_v2", `xl/workbook.xml:${MAIN}calcPr`, BOOK)],
    ["a sibling element", finding("workbook_layout_rules", `xl/workbook.xml:${MAIN}fileSharing`, BOOK)],
    ["a sibling worksheet element", finding("worksheet_layout_rules", `Orders:${MAIN}sortState`, SHEET)],
    ["another namespace", finding("worksheet_layout_rules", "Orders:{urn:other}sheetViews", SHEET)],
    ["a sibling row attribute", finding("unmapped_grid_attribute", "Orders:row@ht", GRID)],
    ["changed wording", { ...spans, message: `${GRID}. Values were dropped.` }],
    ["another category", { ...spans, category: "lossy_on_export" as const }],
  ])("keeps a finding with %s visible in full next to collapsed metadata", async (_name, visible) => {
    await withReview([...inert, visible], container => {
      expect(Array.from(warnings(container)!.children, item => item.textContent)).toEqual([`${visible.location}: ${visible.message}`]);
      expect(warnings(container)!.closest("details")).toBeNull();
      expect(precedes(warnings(container)!, container.querySelector(".ts-import-columns")!)).toBe(true);
      expect(jump(container)).toBeUndefined();
    });
  });

  // Work's findings for acceptance/j3-interop/fixtures/merged-note.xlsx.
  const merged = finding("merged_cells", `MergedNote:${MAIN}mergeCells`, SHEET);
  const presentation = [
    finding("source_metadata_not_exported", "xl/theme/theme1.xml", "Source metadata/layout is not emitted by this profile", { category: "lossy_on_export" }),
    finding("style_profile", "xl/styles.xml", "Basic bold/italic/RGB solid fill/wrap/border sides/alignment/number format retained; font family, theme colors and other layout details are source-only", { category: "lossy_on_export" }),
    ...["A1", "B1", "C1"].map(cell => finding("header_style_not_preserved", `Messy!${cell}`, "Header text is retained; source header styling remains in original source bytes", { category: "lossy_on_export" })),
  ];

  it("shows a merged-cells loss before the column types with no tab stop between them", async () => {
    await withReview([...presentation, merged], container => {
      const columns = container.querySelector(".ts-import-columns")!;
      expect(Array.from(warnings(container)!.children, item => item.textContent)).toEqual(["MergedNote: Merged cells are not imported or included in downloads."]);
      expect(precedes(warnings(container)!, columns)).toBe(true);
      expect(container.querySelector(".ts-import-review")!.textContent).toContain("5 more changes and warnings are listed after the data.");
      expect(container.querySelector(".ts-dialog-scroll")!.querySelector("button, input, select, summary, [tabindex='0']")).toBe(columns.querySelector("select"));
      expect(more(container)!.children).toHaveLength(5);
      expect(precedes(columns, more(container)!)).toBe(true);
      expect(more(container)!.textContent).not.toContain("Merged cells");
    });
  });

  it("names actionable Excel losses in plain words, each once, and keeps the jump for a long list", async () => {
    const many = Array.from({ length: 40 }, (_, index) => finding("future_code", `Orders!A${index + 2}`, "Changed."));
    await withReview([
      ...inert, ...many,
      finding("merged_cells", `Orders:${MAIN}mergeCells`, SHEET),
      finding("conditional_formats", `Orders:${MAIN}conditionalFormatting`, SHEET),
      finding("worksheet_protection", `Orders:${MAIN}sheetProtection`, SHEET),
    ], container => {
      expect(Array.from(warnings(container)!.children, item => item.textContent)).toEqual([
        "Orders: Merged cells are not imported or included in downloads.",
        "Orders: Conditional formatting is not imported or included in downloads.",
      ]);
      expect(jump(container)!.textContent).toBe("Review 41 more warnings");
      expect(more(container)!.children).toHaveLength(41);
      expect(more(container)!.lastElementChild!.textContent).toBe("Orders: Sheet protection is not imported or included in downloads.");
    });
  });

  it("shows blocking import findings first and expanded, even with a metadata code", async () => {
    const blocking = { ...inert[0]!, blocking: true };
    await withReview([unknown, ...inert, blocking, finding("invalid_header", "Orders!A1", "Header needed.", { blocking: true })], container => {
      const problems = list(container, "Problems that prevent import")!;
      expect(Array.from(problems.children, item => item.textContent)).toEqual([`${blocking.location}: ${blocking.message}`, "Orders!A1: Header needed."]);
      expect(problems.closest("details")).toBeNull();
      expect(container.querySelector(".ts-dialog-scroll")!.firstElementChild!.contains(problems)).toBe(true);
      expect(precedes(problems, warnings(container)!)).toBe(true);
      expect(warnings(container)!.children).toHaveLength(1);
    });
  });

  it("counts numerous findings once and jumps by keyboard to the full list after the data", async () => {
    const many = Array.from({ length: 100 }, (_, index) => finding("future_code", `Orders!A${index + 2}`, "Changed."));
    await withReview([...many, finding("future_code", "Orders", "250 findings of this kind on Orders; the first 100 are listed"), kept("B2"), kept("B9")], async container => {
      const button = jump(container)!;
      const full = warnings(container)!;
      expect(button.textContent).toBe("Review 252 warnings");
      expect(full.children).toHaveLength(103);
      const columns = container.querySelector(".ts-import-columns")!;
      expect(precedes(button, columns)).toBe(true);
      expect(precedes(columns, full)).toBe(true);
      // A native, focusable button: Enter and Space activate it.
      button.focus();
      expect(document.activeElement).toBe(button);
      await act(async () => button.click());
      expect(document.activeElement!.textContent).toBe("Changes and warnings (252)");
      expect(document.activeElement!.nextElementSibling).toBe(full);
    });
  });

  it("states the retained Excel formula risk before the data and names each cell", async () => {
    await withReview([kept("B2"), kept("B9")], container => {
      const risk = container.querySelector(".ts-import-review p")!;
      expect(risk.textContent).toBe("2 formulas kept Excel’s last value and won’t recalculate. A new Excel download writes the value. Saving in place can preserve the original formula.");
      expect(precedes(risk, container.querySelector(".ts-import-columns")!)).toBe(true);
      expect(Array.from(warnings(container)!.children, item => item.textContent)).toEqual(["B2", "B9"].map(cell =>
        `Orders!${cell}: Tachiko kept the value Excel last calculated for =TODAY(). It will not recalculate in Tachiko. A new Excel download writes the value. Saving in place can preserve the original formula. Importing does not change the original Excel file.`));
    });
  });

  it("names the cell of a formula Work kept as a value only after import", async () => {
    const late = finding("unsupported_formula_kept_value", "Orders!D2",
      kept("D2").message.replace("=TODAY()", '=IF(B2="","",B2*C2)').replace("writes the value. ", "writes the value. formula operands are incompatible with the selected import field types. "),
      { category: "lossy_on_export" });
    await withReview([late, unknown], async container => {
      await act(async () => container.querySelector<HTMLElement>("#ts-tab-interop")!.click());
      const region = container.querySelector('[aria-label="Import & export changes and warnings"]')!;
      expect(Array.from(region.querySelectorAll("li"), item => item.textContent)).toEqual([
        'Export limitations: Orders!D2: Tachiko kept the value Excel last calculated for =IF(B2="","",B2*C2). It will not recalculate in Tachiko. A new Excel download writes the value. Saving in place can preserve the original formula. Importing does not change the original Excel file.',
        "Unsupported — disabled: Something new was not kept.",
      ]);
    }, true);
  });
});
