// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SheetShellProps } from "../contracts.js";
import type { TableColumn, TableRow } from "./projection-access.js";
import { useSelectionStatistics, type SelectionStatisticsResult, type StatisticsSelection } from "./use-selection-statistics.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

function selection(revision: string): StatisticsSelection {
  return {
    witness: { occurrence: "occ-1", revision },
    area: { top: 0, left: 0, bottom: 1, right: 0 },
    rows: [{ id: "r1", fields: [] }, { id: "r2", fields: [] }] as unknown as TableRow[],
    columns: [{ id: "c-amount" }] as unknown as TableColumn[],
    collection: "items",
    storedOrder: false,
  };
}

type Query = NonNullable<SheetShellProps["onQuerySelectionStatistics"]>;

function mount(query: Query) {
  const seen: (SelectionStatisticsResult | null)[] = [];
  function Probe(props: { selection: StatisticsSelection | null; dragging: boolean }) {
    seen.push(useSelectionStatistics(props.selection, props.dragging, query));
    return null;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const render = (next: StatisticsSelection | null, dragging = false) => act(() => { root.render(createElement(Probe, { selection: next, dragging })); });
  return { seen, render, root };
}

it("queries 150 ms after the selection settles and only for the latest selection", async () => {
  const statistics = { count: 2 } as never;
  const query = vi.fn<Query>(async () => statistics);
  const { seen, render, root } = mount(query);
  const first = selection("1");
  const second = selection("2");
  render(first);
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  render(second);
  await act(async () => { await vi.advanceTimersByTimeAsync(149); });
  expect(query).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith({ occurrence: "occ-1", revision: "2" }, [{ entity: "r1", field: "c-amount" }, { entity: "r2", field: "c-amount" }]);
  expect(seen.at(-1)).toEqual({ selection: second, statistics });
  act(() => { root.unmount(); });
});

it("does not query while a drag selection is in progress", async () => {
  const query = vi.fn<Query>(async () => ({ count: 2 }) as never);
  const { render, root } = mount(query);
  render(selection("1"), true);
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(query).not.toHaveBeenCalled();
  act(() => { root.unmount(); });
});
