// What every page of a duel or melee has: the buttons held, the host's screens and the words for the controls.
import { Control, pixels, grounds } from "./protocol.ts";
import { follow } from "./screens.ts";

const keys: Record<string, number> = {
  ArrowLeft: Control.Left, ArrowRight: Control.Right, ArrowUp: Control.Up, ArrowDown: Control.Down,
  KeyA: Control.Left, KeyD: Control.Right, KeyW: Control.Up, KeyS: Control.Down,
  Space: Control.Sword, ShiftLeft: Control.Parry, ShiftRight: Control.Parry, Backspace: Control.Parry,
};

/** Reads the keys while a fight is `shown`. `send` gets the buttons held while `playing`. */
export function buttons({ shown, playing, send, enter, cycle, signal }: {
  shown(): boolean; playing(): boolean; send(held: number, tapped: number): void; enter(): void;
  /** Tab's, or false where it has no meaning. */
  cycle(): boolean;
  /** Ends it. */
  signal?: AbortSignal;
}) {
  // Sent as they change (at most every 25 ms, with what was tapped in between) and again now and then while any is down.
  const down = new Set<string>();
  let tapped = 0, sentAt = 0, flush: ReturnType<typeof setTimeout> | undefined;
  function sendControls() {
    clearTimeout(flush);
    flush = undefined;
    if (!playing()) return;
    sentAt = performance.now();
    send([...down].reduce((bits, key) => bits | keys[key], 0), tapped);
    tapped = 0;
  }
  function changed() {
    flush ??= setTimeout(sendControls, Math.max(0, sentAt + 25 - performance.now()));
  }
  function release() {
    if (!down.size) return;
    down.clear();
    tapped = 0;
    changed();
  }
  const repeat = setInterval(() => { if (down.size) sendControls(); }, 500);
  signal?.addEventListener("abort", () => clearInterval(repeat));
  addEventListener("blur", release, { signal });
  document.addEventListener("visibilitychange", () => { if (document.hidden) release(); }, { signal });
  addEventListener("keydown", e => {
    if (e.metaKey || e.altKey || e.ctrlKey || !shown()) return;
    if (e.code in keys) {
      e.preventDefault();
      if (e.repeat || !playing()) return;
      down.add(e.code);
      tapped |= keys[e.code];
      changed();
    } else if (e.code === "Tab" && playing()) {
      if (e.repeat || cycle()) e.preventDefault();
    } else if (e.code === "Enter" || e.code === "NumpadEnter") {
      if (e.target instanceof HTMLAnchorElement) return;
      e.preventDefault();
      if (!e.repeat) enter();
    }
  }, { signal });
  addEventListener("keyup", e => {
    // (a focused button would take the sword's key as a click)
    if (e.code in keys && shown()) e.preventDefault();
    if (down.delete(e.code)) changed();
  }, { signal });
  /** Forgets them, without a word to the host: it let go of them itself. */
  return () => {
    down.clear();
    tapped = 0;
  };
}

/** Draws the host's screens. Each needs the one before it: give it all of a connection's, those not to be seen too. */
export function painter(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { alpha: false })!;
  const image = new ImageData(320, 200);
  const colours = new Uint32Array(256), target = new Uint32Array(image.data.buffer);
  let bytes: Uint8Array | undefined;
  return (data: ArrayBuffer, visible = true) => {
    bytes = follow(bytes, new Uint8Array(data));
    if (!bytes || !visible) return;
    for (let i = 0; i < 256; i++) {
      const [r, g, b] = [0, 1, 2].map(k => bytes![pixels + i * 3 + k] * 255 / 63);
      colours[i] = 255 << 24 | b << 16 | g << 8 | r;
    }
    for (let i = 0; i < pixels; i++) target[i] = colours[bytes[i]];
    context.putImageData(image, 0, 0);
  };
}

/** What the program wants of the samurai in a castle, by its mission. */
const goals: Record<number, string> = {
  0x01: "Find the room where he sleeps and strike. If he wakes, you fight him in a duel. Leaving by the door gives it up. ",
  0x05: "Find the lord. ",
  0x07: "Find your relative, free them with Space and lead them out. If the master of the house meets you, you may have to fight him in a duel. Leaving alone gives it up. ",
  0x08: "Find one of his family, seize them with Space and lead them out. If the master of the house meets you, you may have to fight him in a duel. Leaving alone gives it up. ",
  0x14: "Find the headman’s wife, free her with Space and lead her out. ",
  0x15: "Search every room and fell them all. ",
  0x16: "Find the pirates’ leader. ",
  0x1a: "Find the hostage in the three-story tower, free them with Space and lead them out. ",
};

export function duelHelp(role: number) {
  const toward = role ? "↓" : "↑", away = role ? "↑" : "↓";
  return `Arrows or WASD move. Space with ${toward} cuts: add ← or → for the side. Space with ← or → slashes. ` +
    `Space with ${away}, then let go, swings over the shoulder: slow, but no guard stops it. ` +
    `Shift guards the centre, with ← or → that side. Four wounds end the duel. Staying at your own edge (${away}) withdraws.`;
}
/**
 * `ally`, or `enemy`, the samurai he is to find. Neither: he is alone against the guards. `defends`: the lord, whom the enemy
 * is after. `defended`: he is after a lord whom the enemy defends.
 */
export function meleeHelp({ place, directs, ally, enemy, owner, defends, defended }:
    { place: (typeof grounds)[number]; directs?: boolean; ally?: string; enemy?: string; owner?: boolean; defends?: boolean; defended?: boolean }) {
  const { ground, mission } = place;
  if (directs) return "You direct the guard under the yellow mark, once one is alerted and on screen. Arrows move him, Space strikes or " +
    "shoots the way he faces, Tab takes another. Near the samurai he always faces him. The other guards act on their own, " +
    "and one who panics runs. Two wounds fell the samurai.";
  return (ally ? "You fight side by side, and everyone is after you both. Mind your swords: they cut " + ally + " too. " +
      "If one of you falls, the other goes on. " + (ground === "castle" ? "" : "Fell them all. ")
    : !enemy ? ""
    : defends ? "Somebody is looking for your lord. Fell him before he reaches the lord’s room. The guards are on your side. You begin where " +
      "he has to pass, and each time he takes the stairs you fall back before him. You cannot take them yourself. "
    : defended ? "Reach the lord’s room, past his guards and a samurai who defends him. You see only where you have been. Going back out gives up. "
    : ground === "open" ? "You start far apart, and each sees only his own part of the map. Bandits attack you both. Fell " + enemy + " to win. "
    : owner ? (ground === "castle" ? "You sit in your room until you move. " : "You wake at night, and somebody has come in. ") +
      "Find the intruder and fell him before he fells you. "
    : "Enter, find the owner and fell him. You see only where you have been. Going back out gives up. ") +
    (ground === "castle" && (!enemy || defended) ? goals[mission] ?? "" : "") +
    (ground === "open" ? "" : "Push twice against a door to open it. ") +
    // (the way out has no door: 1000:6006 ends the melee on a push down from the bottom row, held for most of a second)
    (ground === "castle" && !owner && !defends ? "To leave, hold ↓ in the entrance you came in by: tapping is not enough. " : "") +
    "Arrows or WASD move, Space strikes or shoots. The second wound fells you.";
}
