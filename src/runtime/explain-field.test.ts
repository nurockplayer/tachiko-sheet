import { expect, it, vi } from "vitest";
import type { PublicationProjection, TableProjection } from "../../public/core-kit/experimental-client.js";
import type { CoreKit } from "../contracts.js";
import { createSheetRuntime } from "./session.js";

it("refuses to explain a stale revision without dispatching or retrying", async () => {
  const target = { entity: "e1", field: "impact" };
  const collection = { id: "col-1", key: "items", display_name: "Items", headerless: false, data_start_row: 2, entity_count: 1 };
  const column = { id: target.field, key: target.field, display_name: "Impact", field_type: "number", required: true };
  let revision = "r1";
  let value = 2;
  const client = {
    observeOccurrence: async () => ({ scope: "work", revision }),
    openProjectWorkingSize: async () => ({}),
    bootstrap: async () => ({ title: "Workbook", revision, default_collection: collection.key, collections: [collection] }),
    queryTable: async (): Promise<TableProjection> => ({
      revision, collection, columns: [column], cell_styling: { status: "supported" },
      rows: [{ id: target.entity, key: target.entity, fields: [{
        target, address: "items.e1.impact", stored: { kind: "number", value }, editable_scalar: "number",
        formula: null, calculated: null, diagnostics: [],
      }] }],
    }),
    queryTableWindow: async () => ({ revision, collection, columns_revision: "c1" }),
    editNumber: async (baseRevision: string, editedTarget: typeof target, input: string): Promise<PublicationProjection> => {
      revision = "r2";
      value = Number(input);
      return {
        base_revision: baseRevision, resulting_revision: revision, schemas: [], schema_fields: [],
        entities: [editedTarget.entity], fields: [editedTarget], affected_calculations: [],
      };
    },
    explainField: vi.fn(),
  };
  const kit = {
    createExperimentalDesignerClient: () => client,
    projectTransferFromFiles: async () => new ArrayBuffer(0),
  } as unknown as CoreKit;
  const runtime = createSheetRuntime(async () => kit);
  const view = await runtime.openFiles({} as FileList);
  const edit = runtime.edit(view, target, { kind: "number", input: "3" });
  const stale = expect(runtime.explainField(view, target)).rejects.toMatchObject({ code: "stale-witness" });
  const live = await edit;
  await stale;
  expect(client.explainField).not.toHaveBeenCalled();

  const explanation = { revision: live.revision, target };
  client.explainField.mockResolvedValueOnce(explanation);
  expect(await runtime.explainField(live, target)).toBe(explanation);
  expect(client.explainField).toHaveBeenCalledExactlyOnceWith(live.revision, target);
});
