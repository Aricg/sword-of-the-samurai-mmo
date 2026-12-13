// keyboard.ts against the values of OpenSamurai/frontend/main.c's bios_key() and pc_scan().
import assert from "node:assert/strict";
import { test } from "node:test";
import { biosKey, packKey, pcScan, type KeyState } from "../src/keyboard.ts";

const key = (code: string, mods: Partial<KeyState> = {}): KeyState =>
  ({ code, shiftKey: false, ctrlKey: false, altKey: false, capsLock: false, ...mods });

test("letters: lower, upper, Caps Lock, Alt, Ctrl", () => {
  assert.equal(biosKey(key("KeyS")), 0x1f73);
  assert.equal(biosKey(key("KeyS", { shiftKey: true })), 0x1f53);
  assert.equal(biosKey(key("KeyS", { capsLock: true })), 0x1f53);
  assert.equal(biosKey(key("KeyS", { shiftKey: true, capsLock: true })), 0x1f73);
  assert.equal(biosKey(key("KeyS", { altKey: true })), 0x1f00);  // Alt+S: save
  assert.equal(biosKey(key("KeyC", { ctrlKey: true })), 0x2e03);
});

test("digits, with Alt", () => {
  assert.equal(biosKey(key("Digit1")), 0x0231);
  assert.equal(biosKey(key("Digit0")), 0x0b30);
  assert.equal(biosKey(key("Digit1", { altKey: true })), 0x7800);
  assert.equal(biosKey(key("Digit0", { altKey: true })), 0x8100);
  assert.equal(biosKey(key("Digit1", { shiftKey: true })), 0);
});

test("the cursor keys, the keypad, the function keys", () => {
  assert.equal(biosKey(key("ArrowUp")), 0x4800);
  assert.equal(biosKey(key("Numpad8")), 0x4800);
  assert.equal(biosKey(key("Enter")), 0x1c0d);
  assert.equal(biosKey(key("Backspace")), 0x0e08);
  assert.equal(biosKey(key("F1")), 0x3b00);
  assert.equal(biosKey(key("F10")), 0x4400);
  assert.equal(biosKey(key("F11")), 0);
});

test("scan codes: the grey keys are extended", () => {
  assert.deepEqual(pcScan("KeyA"), [0x1e, false]);
  assert.deepEqual(pcScan("Digit0"), [0x0b, false]);
  assert.deepEqual(pcScan("ArrowUp"), [0x48, true]);
  assert.deepEqual(pcScan("Numpad8"), [0x48, false]);
  assert.deepEqual(pcScan("NumpadEnter"), [0x1c, true]);
  assert.deepEqual(pcScan("AltLeft"), [0x38, false]);
  assert.deepEqual(pcScan("MetaLeft"), [0, false]);
});

test("packed as native/host.c reads it", () => {
  assert.equal(packKey(key("ArrowUp"), true, false), 0x4800 | 0x48 << 16 | 1 << 24 | 1 << 25);
  assert.equal(packKey(key("ArrowUp"), false, false), 0x48 << 16 | 1 << 24);
  assert.equal(packKey(key("KeyA"), true, true), 0x1e61 | 0x1e << 16 | 1 << 25 | 1 << 26);
  assert.equal(packKey(key("MetaLeft"), true, false), 0);
});
