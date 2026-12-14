import { describe, expect, it } from "vitest";
import { nativeInsertionFits, nativeInsertionLimitReached } from "./native-insertion-limit.js";

describe("working-size native insertion gate", () => {
  it.each([0, 1, 128, 10_000, 19_999])("offers insertion below the gate with %i stored records", count => {
    expect(nativeInsertionLimitReached(count, 20_000)).toBe(false);
    expect(nativeInsertionFits(count, 20_000 - count, 20_000)).toBe(true);
    expect(nativeInsertionFits(count, 20_001 - count, 20_000)).toBe(false);
  });
  it.each([20_000, 20_001])("suppresses insertion at or beyond the gate with %i records", count => {
    expect(nativeInsertionLimitReached(count, 20_000)).toBe(true);
    expect(nativeInsertionFits(count, 1, 20_000)).toBe(false);
  });
});
