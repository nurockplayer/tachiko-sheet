import { expect, it } from "vitest";
import { fillSeries } from "./fill-series.js";

it("extends numeric seeds with more than 15 significant digits", () => {
  const series = fillSeries([
    { kind: "number", value: 1.234567890123456 },
    { kind: "number", value: 2.234567890123456 },
  ], false);
  expect([series?.(2), series?.(3)]).toEqual(["3.234567890123456", "4.234567890123456"]);
});

it("extends a descending series when the interval has more than 15 significant digits", () => {
  const series = fillSeries([
    { kind: "number", value: 1.25 },
    { kind: "number", value: 0.1234567890123456 },
  ], false);
  expect(Number(series?.(2))).toBeCloseTo(-1.003086421975309, 15);
});

it("repeats large integer seeds that do not form a linear series", () => {
  expect(fillSeries([
    { kind: "number", value: 2000000000000001 },
    { kind: "number", value: 2000000000000002 },
    { kind: "number", value: 2000000000000001 },
  ], false)).toBeUndefined();
});

it("extends large decimal seeds despite rounding in their intervals", () => {
  const seeds = Array.from({ length: 11 }, (_, index) => ({
    kind: "number" as const,
    value: (12345671 + index) / 10,
  }));
  const series = fillSeries(seeds, false);
  expect([series?.(11), series?.(12)]).toEqual(["1234568.2", "1234568.3"]);
});

it("extends a descending decimal series to exactly zero", () => {
  const series = fillSeries([
    { kind: "number", value: 10.23 },
    { kind: "number", value: 9.30 },
    { kind: "number", value: 8.37 },
  ], false);
  expect(series?.(11)).toBe("0");
});
