import { expect, it } from "vitest";
import { fillIndex, fillSeries } from "./fill-series.js";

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

it.each([
  [1000000000000.001, 1000000000000.002, 1000000000000.001],
  [100000000000000.5, 100000000000000.5625, 100000000000000.640625],
])("repeats three uneven high-precision seeds (%s, %s, %s)", (...numbers) => {
  const seeds = numbers.map(value => ({ kind: "number" as const, value }));
  const series = fillSeries(seeds, false);
  const filled = [3, 4, 5].map(index => series?.(index) ?? String(numbers[fillIndex(index, numbers.length)]));
  expect(filled).toEqual(numbers.map(String));
});

it("fills three cells using the complete step from zero", () => {
  const series = fillSeries([
    { kind: "number", value: 0 },
    { kind: "number", value: 0.1234567890123456 },
  ], false);
  expect([series?.(2), series?.(3), series?.(4)]).toEqual([
    "0.2469135780246912", "0.3703703670370368", "0.4938271560493824",
  ]);
});

it("extends equal decimal intervals beyond 15 significant digits", () => {
  const series = fillSeries([
    { kind: "number", value: 0.1234567890123456 },
    { kind: "number", value: 0.2234567890123456 },
    { kind: "number", value: 0.3234567890123456 },
  ], false);
  expect([series?.(3), series?.(4), series?.(5)]).toEqual([
    "0.4234567890123456", "0.5234567890123456", "0.6234567890123456",
  ]);
});

it("retains a nonzero result after filling down across zero", () => {
  const series = fillSeries([
    { kind: "number", value: 0.2 },
    { kind: "number", value: 0.0999999999999999 },
  ], false);
  expect(Number(series?.(2))).toBe(-0.0000000000000002);
});

it("extends equal stored float intervals with unequal decimal intervals", () => {
  const series = fillSeries([
    { kind: "number", value: 0 },
    { kind: "number", value: 0.16666666666666666 },
    { kind: "number", value: 0.3333333333333333 },
  ], false);
  expect(series?.(3)).toBe("0.5");
});

it("repeats decimal seeds with mixed zero and nonzero intervals", () => {
  const seeds = [
    { kind: "number" as const, value: 9100.00000000001 },
    { kind: "number" as const, value: 9100.00000000001 },
    { kind: "number" as const, value: 9100.00000000003 },
  ];
  const index = seeds.length;
  const series = fillSeries(seeds, false);
  expect(series?.(index) ?? String(seeds[fillIndex(index, seeds.length)]!.value)).toBe("9100.00000000001");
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
