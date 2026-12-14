import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SelectionStatisticsProjection } from "../../public/core-kit/runtime/protocol.js";
import type { SheetShellProps, ViewWitness } from "../contracts.js";
import type { CellRectangle } from "./clipboard.js";
import type { TableColumn, TableRow } from "./projection-access.js";
import { selectionStatisticsRange, selectionStatisticsTargets } from "./selection-statistics.js";

/** A settled grid selection the statistics bar may describe. */
export interface StatisticsSelection {
  witness: ViewWitness;
  area: CellRectangle;
  rows: readonly TableRow[];
  columns: readonly TableColumn[];
  collection: string;
  storedOrder: boolean;
}

export interface SelectionStatisticsResult {
  selection: StatisticsSelection;
  statistics: SelectionStatisticsProjection | "too-large";
}

/** Asks Work for selection statistics 150 ms after the selection settles; one query in flight, latest selection wins. */
export function useSelectionStatistics(
  statisticsSelection: StatisticsSelection | null,
  dragSelecting: boolean,
  query: SheetShellProps["onQuerySelectionStatistics"],
): SelectionStatisticsResult | null {
  const [selectionStatistics, setSelectionStatistics] = useState<SelectionStatisticsResult | null>(null);
  const statisticsLive = useRef(statisticsSelection);
  const statisticsInFlight = useRef(false);
  const statisticsPending = useRef<(() => void) | null>(null);
  const statisticsQuery = useRef(query);
  useLayoutEffect(() => { statisticsQuery.current = query; });
  useLayoutEffect(() => {
    statisticsLive.current = dragSelecting ? null : statisticsSelection;
    statisticsPending.current = null;
    return () => { statisticsLive.current = null; statisticsPending.current = null; };
  }, [statisticsSelection, dragSelecting]);
  useEffect(() => {
    if (!statisticsSelection || dragSelecting) return;
    const selection = statisticsSelection;
    const send = () => {
      if (statisticsLive.current !== selection || !statisticsQuery.current) return;
      if (statisticsInFlight.current) { statisticsPending.current = send; return; }
      statisticsInFlight.current = true;
      void (async () => {
        try {
          const result = await statisticsQuery.current!(selection.witness,
            // Range anchors use stored order; filtered views need exact displayed targets.
            selection.storedOrder
              ? selectionStatisticsRange(selection.collection, selection.rows, selection.columns, selection.area)
              : selectionStatisticsTargets(selection.rows, selection.columns, selection.area));
          if (result && statisticsLive.current === selection) setSelectionStatistics({ selection, statistics: result });
        } catch { /* An advisory read never interrupts the grid. */ }
        finally {
          statisticsInFlight.current = false;
          const next = statisticsPending.current;
          statisticsPending.current = null;
          next?.();
        }
      })();
    };
    const timer = setTimeout(send, 150);
    return () => { clearTimeout(timer); };
  }, [statisticsSelection, dragSelecting]);
  return selectionStatistics;
}
