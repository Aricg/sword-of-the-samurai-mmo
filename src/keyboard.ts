// The PC's keyboard for a browser's key events: the BIOS's key (scan code << 8 | ASCII, as INT 16h/00 gives it) and
// the keyboard's scan code (set 1), from OpenSamurai/frontend/main.c's bios_key() and pc_scan(). Both go by
// KeyboardEvent.code, the key's place, so that Option+S on a Mac is Alt+S (its KeyboardEvent.key is "ß").

const letterScan = [0x1e, 0x30, 0x2e, 0x20, 0x12, 0x21, 0x22, 0x23, 0x17, 0x24, 0x25, 0x26, 0x32, 0x31, 0x18, 0x19,
  0x10, 0x13, 0x1f, 0x14, 0x16, 0x2f, 0x11, 0x2d, 0x15, 0x2c];

export interface KeyState {
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  capsLock: boolean;
}

/** The BIOS's key for a press, 0 for none. */
export function biosKey(k: KeyState): number {
  const { code, shiftKey: shift, ctrlKey: ctrl, altKey: alt } = k;
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) {
    const i = letter[1].charCodeAt(0) - 65, scan = letterScan[i];
    if (alt) return scan << 8;
    if (ctrl) return scan << 8 | (i + 1);
    const upper = shift !== k.capsLock;
    return scan << 8 | (upper ? 65 : 97) + i;
  }
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit && !shift) {
    const d = Number(digit[1]);
    if (d === 0) return alt ? 0x8100 : 0x0b30;
    return (alt ? 0x78 + d - 1 : 2 + d - 1) << 8 | (alt ? 0 : 48 + d);
  }
  switch (code) {
    case "Enter": case "NumpadEnter": return 0x1c0d;
    case "Escape": return 0x011b;
    case "Backspace": return 0x0e08;
    case "Tab": return 0x0f09;
    case "Space": return 0x3920;
    case "Minus": return shift ? 0x0c5f : 0x0c2d;
    case "Equal": return shift ? 0x0d2b : 0x0d3d;
    case "Quote": return shift ? 0x2822 : 0x2827;
    case "Period": return 0x342e;
    case "Comma": return 0x332c;
    case "ArrowUp": case "Numpad8": return 0x4800;
    case "ArrowDown": case "Numpad2": return 0x5000;
    case "ArrowLeft": case "Numpad4": return 0x4b00;
    case "ArrowRight": case "Numpad6": return 0x4d00;
    case "Home": case "Numpad7": return 0x4700;
    case "End": case "Numpad1": return 0x4f00;
    case "PageUp": case "Numpad9": return 0x4900;
    case "PageDown": case "Numpad3": return 0x5100;
    case "Numpad5": return 0x4c00;
    case "Insert": case "Numpad0": return 0x5200;
    case "Delete": case "NumpadDecimal": return 0x5300;
    case "NumpadAdd": return 0x4e2b;
    case "NumpadSubtract": return 0x4a2d;
    case "NumpadMultiply": return 0x372a;
  }
  const f = /^F([0-9]+)$/.exec(code);
  if (f && Number(f[1]) >= 1 && Number(f[1]) <= 10) return 0x3b + Number(f[1]) - 1 << 8;
  return 0;
}

const scans: Record<string, [number, boolean]> = {
  Escape: [0x01, false], Minus: [0x0c, false], Equal: [0x0d, false], Backspace: [0x0e, false], Tab: [0x0f, false],
  Enter: [0x1c, false], NumpadEnter: [0x1c, true], ControlLeft: [0x1d, false], ShiftLeft: [0x2a, false],
  ShiftRight: [0x36, false], AltLeft: [0x38, false], Space: [0x39, false], NumpadMultiply: [0x37, false],
  Numpad7: [0x47, false], Numpad8: [0x48, false], Numpad9: [0x49, false], NumpadSubtract: [0x4a, false],
  Numpad4: [0x4b, false], Numpad5: [0x4c, false], Numpad6: [0x4d, false], NumpadAdd: [0x4e, false],
  Numpad1: [0x4f, false], Numpad2: [0x50, false], Numpad3: [0x51, false],
  Home: [0x47, true], ArrowUp: [0x48, true], PageUp: [0x49, true], ArrowLeft: [0x4b, true], ArrowRight: [0x4d, true],
  End: [0x4f, true], ArrowDown: [0x50, true], PageDown: [0x51, true],
};

/** The PC keyboard's scan code (set 1) and whether it is a grey (E0-prefixed) key; scan 0 for none. */
export function pcScan(code: string): [number, boolean] {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return [letterScan[letter[1].charCodeAt(0) - 65], false];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return [digit[1] === "0" ? 0x0b : 2 + Number(digit[1]) - 1, false];
  const f = /^F([0-9]+)$/.exec(code);
  if (f && Number(f[1]) >= 1 && Number(f[1]) <= 10) return [0x3b + Number(f[1]) - 1, false];
  return scans[code] ?? [0, false];
}

/** A key event as native/host.c's pump() reads it: bits 0-15 the BIOS's key, 16-23 the scan code, 24 extended,
 * 25 pressed, 26 a repeat. 0 when the game has no use for the key. */
export function packKey(k: KeyState, pressed: boolean, repeat: boolean): number {
  const bios = pressed ? biosKey(k) : 0;
  const [scan, extended] = pcScan(k.code);
  if (!bios && !scan) return 0;
  return bios | scan << 16 | (extended ? 1 << 24 : 0) | (pressed ? 1 << 25 : 0) | (repeat ? 1 << 26 : 0);
}

/** WASD as the arrow key in its place, for the browser's own screens (the game itself takes letters as letters). */
export const wasd = (code: string) =>
  ({ KeyW: "ArrowUp", KeyA: "ArrowLeft", KeyS: "ArrowDown", KeyD: "ArrowRight" } as Record<string, string>)[code] ?? code;
