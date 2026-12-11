import type { FieldProjection } from "../../public/core-kit/runtime/protocol.js";

const DAY_MS = 86_400_000;
const names = [
  "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" "),
  "January February March April May June July August September October November December".split(" "),
];
const calendars = [...names, ...names.map(list => list.map(name => name.slice(0, 3)))];

export function fillIndex(index: number, length: number): number {
  return ((index % length) + length) % length;
}

function linearStep(values: readonly number[]): number | undefined {
  const first = values[0]!;
  const step = values.length > 1 ? values[1]! - first : 1;
  return values.every((value, index) => value === first + step * index) ? step : undefined;
}

function monthDate(start: Date, months: number, endOfMonth = false): Date {
  const date = new Date(start);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months + 1, 0);
  if (!endOfMonth) date.setUTCDate(Math.min(start.getUTCDate(), date.getUTCDate()));
  return date;
}

/** Suggest raw cell inputs from stored values. Work still handles every write. */
export function fillSeries(values: readonly FieldProjection["stored"][], toggle: boolean): ((index: number) => string) | undefined {
  const first = values[0];
  if (!first) return;
  if (first.kind === "number" && values.every(value => value?.kind === "number")) {
    if ((values.length === 1) !== toggle) return;
    const round = (value: number) => Number.isInteger(value) ? value : Number(value.toPrecision(15));
    const integerSeeds = values.every(value => Number.isInteger(value.value));
    if (integerSeeds) {
      const start = BigInt(first.value);
      const interval = BigInt(values[1]?.value ?? first.value) - start;
      if (!values.every((value, index) => BigInt(value.value) === start + interval * BigInt(index))) return;
      const step = values[1] ? values[1].value - first.value : 1;
      return index => String(first.value + step * index);
    }

    // Align the stored numbers' shortest decimal strings to a common scale.
    const decimals = values.map(({ value }) => {
      const [mantissa, exponent = "0"] = String(value).split("e");
      const fraction = mantissa!.split(".")[1] ?? "";
      return { units: BigInt(mantissa!.replace(".", "")), places: fraction.length - Number(exponent) };
    });
    const decimalPlaces = decimals.reduce((max, decimal) => Math.max(max, decimal.places), 0);
    const scaled = decimals.map(({ units, places }) => units * 10n ** BigInt(decimalPlaces - places));
    const start = scaled[0]!;
    const interval = scaled.length > 1 ? scaled[1]! - start : 10n ** BigInt(decimalPlaces);
    if (scaled.every((value, index) => value === start + interval * BigInt(index))) {
      return index => String(Number(`${start + interval * BigInt(index)}e-${decimalPlaces}`));
    }
    if (values.some(value => value.value !== round(value.value))) {
      const floatInterval = values[1]!.value - first.value;
      if (values.every((value, index) => index === 0 || value.value - values[index - 1]!.value === floatInterval)) {
        return index => String(first.value + floatInterval * index);
      }
      return;
    }

    // Span ordinary decimal seeds to avoid accumulating rounding in the first interval.
    const stepIndex = values.length - 1;
    const step = (values[stepIndex]!.value - first.value) / stepIndex;
    const fits = values.every((value, index) => {
      // Exact repeats must agree with whether the fitted step is zero.
      if (index > 0 && (value.value === values[index - 1]!.value) !== (step === 0)) return false;
      const expected = first.value + step * index;
      const magnitude = Math.max(Math.abs(first.value), Math.abs(value.value));
      return Math.abs(value.value - expected) <= magnitude * 1e-15;
    });
    if (fits) {
      const fillStep = round(step);
      return index => {
        const value = first.value + fillStep * index;
        const [mantissa, exponent = "0"] = value.toExponential().split("e");
        // Convert the seeds' decimal place to significant digits at this magnitude.
        const digits = decimalPlaces + Number(exponent) + 1;
        if (digits >= 15) return String(round(value));
        if (digits > 0) return String(Number(value.toPrecision(digits)));
        const units = (Number(mantissa) * 10 ** (digits - 1)).toFixed(0);
        return String(Number(`${units}e-${decimalPlaces}`));
      };
    }
  }
  if (toggle) return;
  if (first.kind === "date" && values.every(value => value?.kind === "date")) {
    const dates = values.map(value => new Date(value.value + "T00:00:00Z"));
    const start = dates[0]!;
    const iso = (date: Date) => date.toISOString().split("T")[0]!;
    if (dates.length > 1) {
      const second = dates[1]!;
      const months = (second.getUTCFullYear() - start.getUTCFullYear()) * 12 + second.getUTCMonth() - start.getUTCMonth();
      const endOfMonth = +monthDate(start, 0, true) === +start && +monthDate(second, 0, true) === +second;
      if (months && dates.every((date, index) => +date === +monthDate(start, months * index, endOfMonth))) {
        return index => iso(monthDate(start, months * index, endOfMonth));
      }
    }
    const days = linearStep(dates.map(date => +date / DAY_MS));
    if (days !== undefined) return index => iso(new Date(+start + days * index * DAY_MS));
  }
  if (first.kind === "text" && values.every(value => value?.kind === "text")) {
    for (const list of calendars) {
      const indexes = values.map(value => list.findIndex(name => name.toLowerCase() === value.value.toLowerCase()));
      if (indexes.some(index => index < 0)) continue;
      const start = indexes[0]!;
      const step = indexes.length > 1 ? indexes[1]! - start : 1;
      if (indexes.every((value, index) => value === fillIndex(start + step * index, list.length))) {
        return index => {
          const name = list[fillIndex(start + step * index, list.length)]!;
          return first.value === first.value.toUpperCase() ? name.toUpperCase()
            : first.value === first.value.toLowerCase() ? name.toLowerCase() : name;
        };
      }
    }
    const suffix = values.map(value => /^(.*\D)(\d+)$/.exec(value.value));
    const start = suffix[0];
    if (start && suffix.every(match => match?.[1] === start[1])) {
      const step = linearStep(suffix.map(match => Number(match![2])));
      if (step !== undefined) {
        const width = /^0\d/.test(start[2]!) ? start[2]!.length : 0;
        return index => {
          const value = Number(start[2]) + step * index;
          return start[1] + (value < 0 ? "-" : "") + String(Math.abs(value)).padStart(width, "0");
        };
      }
    }
  }
}
