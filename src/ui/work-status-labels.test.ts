import { expect, it } from "vitest";
import { currentnessLabel, freshnessNotice, outcomeLabel, saveLabel, workStateLabel } from "./work-status-labels.js";

it("labels how current the shown values are", () => {
  expect(currentnessLabel("current")).toBe("Up to date");
  expect(currentnessLabel("current", true)).toBe("Results need attention");
  expect(currentnessLabel("pending")).toBe("Updating…");
  expect(currentnessLabel("unknown")).toBe("Needs refresh");
  expect(freshnessNotice("pending")).toBe("These values are being updated; wait for confirmation before editing.");
  expect(freshnessNotice("unknown")).toBe("These values could not be confirmed. Refresh before editing.");
});

it("labels save state, unsaved edits and the change outcome", () => {
  expect(saveLabel("saving")).toBe("Saving…");
  expect(saveLabel("saved")).toBe("Saved on this device");
  expect(saveLabel("failed")).toBe("Save failed");
  expect(saveLabel("not-saved")).toBe("Not saved yet");
  expect(workStateLabel(true)).toBe("Edited — not saved");
  expect(workStateLabel(false)).toBe("Unchanged");
  expect(outcomeLabel("pending")).toBe("Applying changes…");
  expect(outcomeLabel("unknown")).toBe("Outcome needs review");
  expect(outcomeLabel("idle")).toBe("");
});
