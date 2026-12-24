// How a screen travels (scripts/fight-room.ts and scripts/campaign/room.ts to src/fight/pad.ts): the first one whole, each later one
// as what changed since the one before it. zlib cannot find that by itself: a screen is longer than the 32 KB it looks back.
// A change is always shorter than a screen: how many rows the picture moved up (a signed byte), then runs of new bytes, each after how many to
// leave as they are and how many follow (a byte each, 255 of the first meaning that more follow).
import { pixels, screenBytes } from "./protocol.ts";

const width = 320, furthest = 8;

/** The last screen moved up by `rows`; what comes into view keeps its old bytes. */
function moved(last: Uint8Array, rows: number) {
  const next = last.slice();
  if (rows > 0) next.set(last.subarray(rows * width, pixels), 0);
  else if (rows < 0) next.set(last.subarray(0, pixels + rows * width), -rows * width);
  return next;
}

/** By how many rows the view went down the map: most of a sample of rows is then found there. */
function scrolled(last: DataView, next: DataView) {
  let best = 0, most = -1;
  for (let k = 0; k <= 2 * furthest; k++) {
    const rows = k % 2 ? (k + 1) / 2 : -k / 2; // (0, 1, -1, 2, ...)
    let same = 0;
    for (let y = furthest; y < 200 - furthest; y += 7)
      for (let x = 0; x < width; x += 16) if (next.getUint32(y * width + x) === last.getUint32((y + rows) * width + x)) same++;
    if (same > most) best = rows, most = same;
    if (!k && same > 300) break; // (of 540: it stands still)
  }
  return best;
}
const view = (a: Uint8Array) => new DataView(a.buffer, a.byteOffset, a.byteLength);

/** What to send to somebody who has `last`. */
export function change(last: Uint8Array | undefined, next: Uint8Array): Uint8Array {
  if (last?.length !== screenBytes || next.length !== screenBytes) return next;
  const rows = scrolled(view(last), view(next)), from = rows ? moved(last, rows) : last;
  const a = view(from), b = view(next), out = new Uint8Array(screenBytes);
  let n = 0, at = 0, done = 0;
  out[n++] = rows;
  for (;;) {
    while (at < screenBytes && from[at] === next[at]) {
      if (!(at & 3)) while (at + 4 <= screenBytes && a.getUint32(at) === b.getUint32(at)) at += 4;
      if (at < screenBytes && from[at] === next[at]) at++;
    }
    if (at >= screenBytes) return out.slice(0, n);
    // A run goes on over up to two bytes that stay the same: a new one costs as much.
    let end = at + 1;
    for (let k = end; k < screenBytes && k < at + 255 && k - end < 3; k++) if (from[k] !== next[k]) end = k + 1;
    let skip = at - done;
    if (n + skip / 255 + 3 + end - at >= screenBytes) return next;
    for (; skip >= 255; skip -= 255) out[n++] = 255;
    out[n++] = skip;
    out[n++] = end - at;
    out.set(next.subarray(at, end), n);
    n += end - at;
    done = at = end;
  }
}

/** The screen that came: `data` itself, or the last one with this change. */
export function follow(last: Uint8Array | undefined, data: Uint8Array): Uint8Array | undefined {
  if (data.length === screenBytes) return data;
  if (!last || !data.length) return undefined;
  const next = moved(last, data[0] << 24 >> 24);
  for (let k = 1, at = 0; k < data.length;) {
    while (data[k] === 255) at += 255, k++;
    at += data[k++];
    const length = data[k++];
    next.set(data.subarray(k, k + length), at);
    k += length;
    at += length;
  }
  return next;
}
