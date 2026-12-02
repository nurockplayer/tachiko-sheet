import { expect, it } from "vitest";
import type { SourceCell, SourceValue, SourceWorkbook } from "../../public/core-kit/runtime/interop-protocol.js";
import { selectDefault } from "../../tools/excel-corpus/select-default.js";

it("selects import types from the native contacts XLSX inspection", () => {
  // First data row returned by native inspect for 07-work-contacts.xlsx.
  const values: SourceValue[] = [
    { kind: "text", value: "王小明" },
    { kind: "text", value: "0901234567" },
    { kind: "date", value: "2025-01-15" },
    { kind: "number", value: 0.05 },
    { kind: "number", value: 80 },
  ];
  const source: SourceWorkbook = {
    ledger: [],
    sheets: [{
      name: "Contacts",
      has_header: true,
      columns: ["Name", "Phone", "Joined", "Discount", "Score"].map(name => ({ name, width: null })),
      rows: [values.map(value => ({ value, formula: null, style: {} as SourceCell["style"] }))],
    }],
  };
  expect(selectDefault(source, "xlsx")).toEqual({
    column_types: [["text", "text", "date", "number", "number"]],
    extra_columns: [[]],
  });
});
