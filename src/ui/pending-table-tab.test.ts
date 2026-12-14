// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { createPendingTableTab } from "./pending-table-tab.js";

afterEach(() => vi.unstubAllGlobals());

it("replays keys queued during a Tab allocation once the render that unlocks editing commits", async () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  const editorInput = document.createElement("input");
  document.body.append(editorInput);
  const beginEdit = vi.fn();
  const position = () => ({ entity: "row", field: "next" });
  const tableTab = createPendingTableTab();
  tableTab.connectReplay(position, beginEdit, { current: editorInput }, true);

  const commit = tableTab.begin(7);
  editorInput.addEventListener("keydown", event => tableTab.captureKey(event, editorInput, 7, () => false));
  editorInput.dispatchEvent(new KeyboardEvent("keydown", { key: "z", bubbles: true, cancelable: true }));

  // Work confirms the allocation while the rendered shell still has its controls locked.
  tableTab.connectReplay(position, beginEdit, { current: editorInput }, false);
  commit.focusAfterCommit(() => true, move => move(), null, { current: null }, () => ({ entity: "row", field: "next" }));
  frames.shift()!(0);
  expect(beginEdit).not.toHaveBeenCalled();

  tableTab.connectReplay(position, beginEdit, { current: editorInput }, true);
  await Promise.resolve();
  expect(beginEdit).toHaveBeenCalledWith("row", "next", "z");
});
