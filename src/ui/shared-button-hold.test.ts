// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { clearHeldSharedButtons, holdSharedButton, releaseSharedButton, releaseSharedKeyboardButton, type SharedButtonPointerOwner } from "./shared-button-hold.js";

afterEach(() => {
  document.body.innerHTML = "";
});

function buttons(): [HTMLButtonElement, HTMLButtonElement] {
  document.body.innerHTML = `<div class="ts-app"><button class="ts-button"><span>Save</span></button><button class="ts-button" aria-busy="true">Busy</button></div>`;
  const [ready, busy] = document.querySelectorAll<HTMLButtonElement>("button");
  return [ready!, busy!];
}

it("holds an eligible shared button from an inner target and releases it", () => {
  const [ready, busy] = buttons();
  expect(holdSharedButton(ready.querySelector("span"))).toBe(ready);
  expect(ready.hasAttribute("data-ts-held")).toBe(true);
  expect(holdSharedButton(busy)).toBe(null);
  expect(busy.hasAttribute("data-ts-held")).toBe(false);
  const owner: { current: SharedButtonPointerOwner | null } = { current: { button: ready, pointerId: 1 } };
  releaseSharedButton(ready, owner);
  expect(ready.hasAttribute("data-ts-held")).toBe(false);
  expect(owner.current).toBe(null);
});

it("keeps a pointer-owned hold on key release and clears every hold on reset", () => {
  const [ready] = buttons();
  holdSharedButton(ready);
  const owner: { current: SharedButtonPointerOwner | null } = { current: { button: ready, pointerId: 1 } };
  releaseSharedKeyboardButton(ready, owner);
  expect(ready.hasAttribute("data-ts-held")).toBe(true);
  clearHeldSharedButtons(owner);
  expect(ready.hasAttribute("data-ts-held")).toBe(false);
  expect(owner.current).toBe(null);
});
