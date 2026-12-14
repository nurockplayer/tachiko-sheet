import { expect, it } from "vitest";
import { describeSavedCopyNameWhitespace, formatHomeSavedAt } from "./saved-copy-name.js";

it("formats a saved time as a long date and 24-hour time, and keeps an invalid value as given", () => {
  const savedAt = new Date(2026, 8, 13, 8, 5).toISOString();
  expect(formatHomeSavedAt(savedAt)).toBe("13 September 2026, 08:05");
  expect(formatHomeSavedAt("not a date")).toBe("not a date");
});

it("describes whitespace and invisible characters a saved name can hide", () => {
  expect(describeSavedCopyNameWhitespace("Plan review")).toBe(null);
  expect(describeSavedCopyNameWhitespace("Plan  review")).toBe("Name contains 2 consecutive spaces starting at character 5.");
  expect(describeSavedCopyNameWhitespace("A​B")).toBe("Name contains a zero-width space (U+200B, format character) at character 2.");
});
