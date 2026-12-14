import { expect, it } from "vitest";
import { availableGridScrollHeight } from "./grid-scroll-reveal.js";

it("gives the grid the panel height below its top, never less than zero", () => {
  expect(availableGridScrollHeight(120, 620.8)).toBe(500);
  expect(availableGridScrollHeight(700, 620)).toBe(0);
});
