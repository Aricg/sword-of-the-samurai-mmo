// The host confirms each step. Only the path yet to walk, held keys and the animation between cells live here.
import { canStep, col, duration, exitAt, ferry, gateAt, near, route, row, seatOf, terrain, type Gate, type ProvinceMap, type WindowArt } from "./travel.ts";
import type { CampaignMessage, CampaignView, HouseholdView } from "./world.ts";

const colours = ["#ff7770", "#71dfff", "#ffd456", "#e9a3ff", "#8be36b", "#ff9d3c", "#7f9bff", "#ffffff",
  "#c9b07a", "#ff5fb0", "#3fd6b0", "#c5f04a", "#b7a0a0", "#d06a3a", "#a56bff", "#5fa8c8"];
const keys: Record<string, [number, number]> = {
  ArrowUp: [0,-1], KeyW: [0,-1], ArrowRight: [1,0], KeyD: [1,0],
  ArrowDown: [0,1], KeyS: [0,1], ArrowLeft: [-1,0], KeyA: [-1,0],
};
const directions = [7,0,1,6,4,2,5,4,3], stride = [0,1,2,3,2,1];
const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const center = (n: number) => ({ x: col(n)*16 + 8, y: row(n)*10 + 5 });
type Point = { x: number; y: number };
type Figure = Point & { cell: number; from: Point; since: number; time: number; direction: number };
/** What has just happened to him, in RP's own picture for it (`window`), shown in place of the map until he looks away. `key`: which time it happened. */
export type Scene = { key: string; window: number; text: string; choice?: boolean };
const expand = (v: number) => v << 2 | v >> 4;

/** RP's window pictures, each on a canvas of its own size. */
function windowPictures({ windows, pictures, palette }: WindowArt) {
  const colours = decode(palette), drawn = new Map<string, HTMLCanvasElement>();
  for (const [name, { width, height, pixels }] of Object.entries(pictures)) {
    const data = decode(pixels), canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!, image = ctx.createImageData(width, height);
    for (let i = 0; i < width*height; i++) {
      for (let k = 0; k < 3; k++) image.data[i*4+k] = expand(colours[data[i]*3+k]);
      image.data[i*4+3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    drawn.set(name, canvas);
  }
  return new Map(Object.entries(windows).map(([window, name]) => [Number(window), drawn.get(name)!]));
}

function artwork(map: ProvinceMap) {
  const palette = decode(map.palette), walkers = decode(map.walkers), portraits = decode(map.portraits), pixels = decode(map.picture);
  function picture(data: Uint8Array, start: number, width: number, height: number, sash?: string) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!, pixels = ctx.createImageData(width, height);
    for (let i = 0; i < width*height; i++) {
      const c = data[start + i];
      if (sash && !c) continue;
      for (let k = 0; k < 3; k++) pixels.data[i*4+k] = sash && c === 14 ? parseInt(sash.slice(1+k*2, 3+k*2), 16) : expand(palette[c*3+k]);
      pixels.data[i*4+3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }
  return {
    province: picture(pixels, 0, 320, 200),
    pixels,
    portraits: colours.map((_, i) => picture(portraits, i*6400, 64, 100)),
    figures: colours.map(colour => Array.from({ length: 32 }, (_, frame) => picture(walkers, frame*18*14, 18, 14, colour))),
  };
}

export function overworld(send: (m: CampaignMessage) => void, enter: () => void) {
  const el = (id: string) => document.getElementById("campaign-" + id)!;
  const canvas = el("map") as HTMLCanvasElement, ctx = canvas.getContext("2d")!;
  const portrait = el("portrait") as HTMLCanvasElement;
  const held = new Set<string>(), figures = new Map<string, Figure>();
  let map: ProvinceMap, art: ReturnType<typeof artwork>, state: CampaignView, mine: HouseholdView | undefined;
  let active = false, path: number[] = [], hover: number | undefined;
  let pending: Extract<CampaignMessage, { type: "walk" | "travel" }> | undefined;
  let tap: string | undefined;
  let frame = 0, next = 0, notice = "", labels = "", timer = 0, departure = 0, homing = false;
  const signs = new Map<HTMLButtonElement, { x: number; y: number; w: number; h: number }>();
  let pictures = new Map<number, HTMLCanvasElement>(), scene: Scene | undefined;
  const dismissed = new Set<string>();
  const showing = () => scene && pictures.has(scene.window) && !dismissed.has(scene.key) ? scene : undefined;
  /** He looks away from the picture, back at the map. Not from one that waits for his choice below it: that goes when he chooses. */
  function dismiss() {
    if (!showing()) return false;
    if (scene!.choice) return true;
    dismissed.add(scene!.key);
    caption();
    draw();
    return true;
  }
  /** A holding's gate on the map: some samurai live below their lord's castle. */
  const gateOf = (household: string) => state.households.find(h => h.id === household)?.gate ?? state.lords.find(l => l.id === household)?.gate ?? household;
  const cellOf = (h: HouseholdView) => h.cell ?? seatOf(map, gateOf(h.host));
  const here = () => cellOf(mine!);
  const walking = () => active && state.own?.canWalk && !document.getElementById("campaign")!.hidden;
  /** Whose figure is on this map. Abroad that is only who is out on the road there too. */
  const shown = () => state.households.filter(h => h.cell !== undefined || (h.host && state.here === state.province));
  const exitHere = () => mine?.cell === undefined ? undefined : exitAt(map, mine.cell);
  const castleAt = (g: Gate) => state.lords.find(l => l.gate === g.household);
  const ownerOf = (g: Gate) => state.households.find(h => h.gate === g.household);
  /** Once the samurai have left for the castles nobody lives at the old estates. */
  const gateName = (g: Gate) => castleAt(g)?.seat ?? (ownerOf(g) ? ownerOf(g)!.name + " estate" : "Empty estate");
  const homeName = (h: HouseholdView) => state.lords.find(l => l.id === h.id)?.seat ?? h.name + " estate";
  const describe = (c: number) => {
    const gate = gateAt(map, c), exit = exitAt(map, c);
    return gate ? gateName(gate) : exit ? "The way to " + exit.province : terrain(map.tiles[c]);
  };
  const nearby = () => mine?.cell === undefined ? [] : state.households.filter(h => h !== mine && h.cell !== undefined && near(h.cell, mine!.cell!));
  function caption() {
    if (!map || !state) return;
    const shown = showing();
    if (shown) {
      el("location").textContent = shown.text;
      el("directions").textContent = shown.choice ? "Choose below the picture." : "Click the picture or press Esc to return to the map.";
      return;
    }
    const company = nearby(), exit = exitHere(), gate = mine && gateAt(map, here());
    const passing = hover === undefined ? [] : state.households.filter(h => h !== mine && h.cell === hover);
    const names = (people: HouseholdView[]) => people.map(h => h.name + " " + h.character).join(" and ");
    const host = mine?.cell === undefined ? state.households.find(h => h.id === mine?.host) : undefined;
    const place = host ? homeName(host) : gate ? (mine?.cell === undefined ? "" : "At the gate of ") + gateName(gate) : mine ? describe(here()) : state.here + " Province";
    el("location").textContent = (mine ? "You · " : "") + place +
      (company.length ? "   /   You meet " + names(company) : path.length ? "   →   " + describe(path.at(-1)!) :
        passing.length ? "   /   " + names(passing) : hover !== undefined && (!mine || hover !== here()) ? "   /   " + describe(hover) : "");
    el("directions").textContent = !mine ? "Choose a household to take the road." : state.over ? "The reign has ended." :
      state.clock?.speed === 0 ? "Resume the campaign clock to travel." :
      state.own?.order ? "Select your order again to withdraw it." : !walking() ? "Travel resumes when you are free." :
      state.own?.met ? "Somebody is in your way. Fight, or walk on." :
      notice || (path.length ? (homing ? "Walking home" : "Walking") + " · Esc to stop" : exit ? "Space or a click here to travel to " + exit.province + " · Arrows to walk on" : gate && mine.cell !== undefined && (castleAt(gate) || ownerOf(gate)) ? "Enter to visit · Arrows to walk on" :
        company.length ? "Insult a rival or walk on." : "Arrows or WASD to walk · Click a gate, a yellow arrow or the ground");
  }

  // Keep the original stamps clear, including on maps with two estates only a few cells apart.
  function signposts() {
    const key = JSON.stringify([state.own?.household, state.households.map(h => [h.name, h.gate]), state.lords.map(l => l.seat), state.province, state.lord.id, map.gates.length]);
    if (labels === key) return;
    labels = key;
    signs.clear();
    const used = map.gates.map(g => ({ x: g.x - 8, y: g.y - 7, w: 17, h: 24 }));
    el("gates").replaceChildren(...map.gates.filter(g => castleAt(g) || ownerOf(g)).map(g => {
      const button = document.createElement("button"), lord = castleAt(g), owner = state.households.find(h => h.id === lord?.id) ?? (lord ? undefined : ownerOf(g));
      button.type = "button";
      button.value = g.household;
      button.textContent = lord ? lord.id === state.lord.id ? "Castle" : lord.seat.replace(/ Castle$/, "") + " C." : owner!.name;
      button.setAttribute("aria-label", "Walk to " + gateName(g));
      button.style.setProperty("--sash", owner ? colours[owner.look] : "#ffefba");
      const w = 11 + button.textContent.length*4.5, h = 10;
      const choices = [[g.x, g.y-14], [g.x+w/2+10,g.y], [g.x-w/2-10,g.y], [g.x,g.y+23]];
      const spots = choices.map(([cx, cy]) => ({ x: Math.max(1,Math.min(319-w,cx-w/2)), y: Math.max(1,Math.min(199-h,cy-h/2)), w, h }));
      function overlap(p: typeof used[number]) {
        const area = used.reduce((n, q) => n +
          Math.max(0, Math.min(p.x+w,q.x+q.w)-Math.max(p.x,q.x)) * Math.max(0, Math.min(p.y+h,q.y+q.h)-Math.max(p.y,q.y)), 0);
        // RP has already painted the province names and exits in black, white and dark blue.
        let ink = 0;
        for (let y = Math.floor(p.y); y < p.y+h; y++) for (let x = Math.floor(p.x); x < p.x+w; x++) {
          const pixel = art.pixels[y*320+x];
          if (pixel === 0 || pixel === 1 || pixel === 15) ink++;
        }
        return area * 10 + ink;
      }
      const spot = spots.sort((a,b) => overlap(a)-overlap(b))[0];
      used.push(spot);
      signs.set(button, spot);
      button.style.left = (spot.x+w/2)/3.2 + "%";
      button.style.top = (spot.y+h/2)/2 + "%";
      button.onclick = () => go(g.cell);
      button.onpointerenter = () => point(g.cell);
      button.onpointerleave = () => point();
      return button;
    }));
  }

  function corners(p: Point, w: number, h: number, colour: string) {
    ctx.fillStyle = colour;
    const left = Math.round(p.x-w), right = Math.round(p.x+w), top = Math.round(p.y-h), bottom = Math.round(p.y+h);
    for (const [x, dx] of [[left, 1], [right, -1]]) for (const [y, dy] of [[top, 1], [bottom, -1]]) {
      ctx.fillRect(dx > 0 ? x : x-3, y, 4, 1);
      ctx.fillRect(x, dy > 0 ? y : y-3, 1, 4);
    }
  }
  function draw() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function paint(now: number) {
    frame = 0;
    if (!map || !state || document.getElementById("campaign")!.hidden) return;
    const shown = showing();
    el("gates").hidden = !!shown;
    if (shown) {
      // In the middle, in a frame like RP's windows. The large ones fill the screen.
      const picture = pictures.get(shown.window)!, x = (320 - picture.width) >> 1, y = (200 - picture.height) >> 1;
      ctx.fillStyle = "#17110b";
      ctx.fillRect(0, 0, 320, 200);
      ctx.fillStyle = "#c9b07a";
      ctx.fillRect(x-2, y-2, picture.width+4, picture.height+4);
      ctx.drawImage(picture, x, y);
      return;
    }
    ctx.drawImage(art.province, 0, 0);
    if (walking()) {
      for (const n of path) {
        const p = center(n);
        ctx.fillStyle = "#211510";
        ctx.fillRect(p.x-2, p.y-2, 4, 4);
        ctx.fillStyle = "#ffff55";
        ctx.fillRect(p.x-1, p.y-1, 2, 2);
      }
      const target = path.at(-1) ?? hover;
      if (target !== undefined) {
        if (!exitAt(map, target)) corners(gateAt(map, target) ?? center(target), 10, 8, map.tiles[target] === 0xff ? "#aa0000" : "#17120d");
      }
      // The whole way out, which can be four cells wide: wherever he stands in it he can leave.
      for (const exit of new Set([exitHere(), target === undefined ? undefined : exitAt(map, target)])) if (exit) {
        const at = exit.cells.map(center), xs = at.map(p => p.x), ys = at.map(p => p.y);
        const left = Math.min(...xs) - 8, right = Math.max(...xs) + 7, top = Math.min(...ys) - 5, bottom = Math.max(...ys) + 4;
        corners({ x: (left+right)/2, y: (top+bottom)/2 }, (right-left)/2, (bottom-top)/2, exit === exitHere() ? "#aa0000" : "#17120d");
      }
    }
    const obscured = new Set<HTMLButtonElement>();
    for (const h of [...state.households].sort((a, b) => +(a === mine) - +(b === mine))) {
      const i = h.look, f = figures.get(h.id);
      if (!f) continue; // (a new map has just come, and the state that goes with it comes next)
      const t = f.time ? Math.min(1, Math.max(0,(now - f.since)/f.time)) : 1;
      const x = Math.round(f.from.x + (f.x-f.from.x)*t), y = Math.round(f.from.y + (f.y-f.from.y)*t);
      const pose = t < 1 ? stride[Math.floor(Math.max(0,now-f.since)/68) % 6] : 0;
      if (t < 1) draw();
      for (const [button, box] of signs) {
        if (x+4 > box.x && x-4 < box.x+box.w && y+5 > box.y && y-5 < box.y+box.h) obscured.add(button);
      }
      ctx.drawImage(art.figures[i][4*f.direction + pose], x-9, y-7);
      if (h === mine) {
        // Point from the side so the marker never covers the gate.
        const crowded = map.gates.some(g => x > g.x && x-g.x <= 22 && Math.abs(y-g.y) < 10) ||
          [...figures.values()].some(o => o !== f && x > o.x && x-o.x <= 20 && Math.abs(y-o.y) < 10);
        const side = x < 16 || (crowded && x < 304) ? -1 : 1;
        for (let j = -4; j <= 4; j++) {
          ctx.fillStyle = "#170e0c";
          ctx.fillRect(x-15*side, y+j, (9-Math.abs(j))*side, 1);
          if (Math.abs(j) < 4) {
            ctx.fillStyle = "#ffff55";
            ctx.fillRect(x-14*side, y+j, (6-Math.abs(j))*side, 1);
          }
        }
      }
    }
    for (const button of signs.keys()) button.classList.toggle("obscured", obscured.has(button));
  }

  function stop() {
    clearTimeout(departure);
    homing = false;
    held.clear();
    tap = undefined;
    path = [];
    notice = "";
    caption();
    draw();
  }
  function step() {
    clearTimeout(timer);
    if (!walking() || pending || !mine || (!held.size && !tap && !path.length)) return;
    const from = here(), wait = next - performance.now();
    if (wait > 0) { timer = window.setTimeout(step, Math.ceil(wait)); return; }
    let to = path.shift();
    if (held.size || tap) {
      let dx = 0, dy = 0;
      for (const key of held.size ? held : [tap!]) { dx += keys[key][0]; dy += keys[key][1]; }
      tap = undefined;
      if (!dx && !dy) return;
      const across = ferry(map, from);
      to = across >= 0 && Math.sign(across-from) === Math.sign(dx) && !dy ? across : from + Math.sign(dx) + Math.sign(dy)*20;
    }
    if (to === undefined || !canStep(map, from, to)) {
      stop();
      // (off the edge at an arrow: he is told how to go on)
      if (!exitHere()) notice = "The way is blocked.";
      return caption();
    }
    notice = "";
    send(pending = { type: "walk", from, to, round: state.planning });
  }
  function travel() {
    if (!walking() || pending || !exitHere()) return;
    const on = homing;
    stop();
    homing = on;
    const wait = next - performance.now();
    if (wait > 0) { departure = window.setTimeout(travel, Math.ceil(wait)); return; }
    send(pending = { type: "travel", from: here(), round: state.planning });
  }
  /** The next stretch of the way home: to the arrow of the province before it, over the border, or to his own gate. */
  function onward() {
    if (!homing || !walking() || pending || path.length) return;
    const exit = map.exits?.find(e => e.province === map.homeward), gate = exit ? undefined : seatOf(map, gateOf(mine!.id));
    if (exit && exitHere() === exit) return travel();
    if (here() === gate) homing = false;
    else {
      path = (exit?.cells ?? [gate!]).map(cell => route(map, here(), cell)).filter(p => p.length).sort((a, b) => a.length - b.length)[0] ?? [];
      if (!path.length) {
        homing = false;
        notice = "The way is blocked.";
      }
    }
    caption();
    draw();
    step();
  }
  function go(to: number) {
    if (!walking()) return;
    stop();
    canvas.focus({ preventScroll: true });
    if (exitHere() && exitHere() === exitAt(map, to)) return travel();
    if (here() === to) return enter();
    path = route(map, here(), to);
    if (!path.length) notice = "The way is blocked.";
    caption();
    draw();
    step();
  }
  function point(cell?: number) {
    if (hover === cell) return;
    hover = cell;
    caption();
    draw();
  }
  function hit(e: MouseEvent) {
    const rect = canvas.getBoundingClientRect(), x = (e.clientX-rect.left)*320/rect.width, y = (e.clientY-rect.top)*200/rect.height;
    const gate = map.gates.find(g => Math.abs(g.x-x) <= 8 && Math.abs(g.y-y) <= 7);
    const exit = map.exits?.find(({ sign: s }) => s && x >= s.x-1 && x < s.x+s.w+1 && y >= s.y-1 && y < s.y+s.h+1);
    return gate?.cell ?? exit?.cells[0] ?? Math.floor(y/10)*20 + Math.floor(x/16);
  }
  canvas.onpointermove = e => point(hit(e));
  canvas.onpointerleave = () => point();
  canvas.onclick = e => { if (!dismiss()) go(hit(e)); };
  addEventListener("keydown", e => {
    // (keys for the map only: the orders' numbers and buttons keep theirs)
    if (showing() && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLButtonElement) &&
      (Object.hasOwn(keys, e.code) || ["Escape", "Enter", "Space"].includes(e.code)) && !document.getElementById("campaign")!.hidden) {
      e.preventDefault();
      dismiss();
      return;
    }
    if (!map || !walking() || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
    if (e.code === "Escape") return stop();
    if ((e.code === "Space" || e.code === "Enter") && exitHere() && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault(); // (the page must not scroll)
      if (!e.repeat) travel();
      return;
    }
    if (e.code === "Enter" && !(e.target instanceof HTMLButtonElement)) {
      if (!e.repeat && !pending) enter();
      return;
    }
    if (!Object.hasOwn(keys, e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    canvas.focus({ preventScroll: true });
    clearTimeout(departure);
    homing = false;
    path = [];
    held.add(e.code);
    tap = e.code; // Remember a brief press while the preceding step is still playing.
    step();
  });
  addEventListener("keyup", e => held.delete(e.code));
  addEventListener("blur", stop);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });

  return {
    load(data: ProvinceMap) {
      map = data;
      art = artwork(data);
      labels = "";
      figures.clear();
      held.clear();
      tap = undefined;
      path = [];
      hover = undefined;
      next = 0;
      pending = undefined;
      document.getElementById("campaign")!.classList.add("mapped");
      el("province").hidden = false;
    },
    cancel() { pending = undefined; stop(); },
    /** RP's window picture, once his art has come. */
    picture: (window: number) => pictures.get(window),
    art(data: WindowArt) {
      pictures = windowPictures(data);
      caption();
      draw();
    },
    /** What to show in place of the map, unless he has already looked away from it. */
    show(next?: Scene) {
      if (next?.key === scene?.key) return;
      scene = next;
      if (showing()) stop();
      caption();
      draw();
    },
    update(s: CampaignView, enabled: boolean) {
      if (!map) return;
      const last = state, previous = mine, before = nearby().map(h => h.id);
      state = s;
      mine = s.households.find(h => h.id === s.own?.household);
      active = enabled;
      if (!walking() || previous?.id !== mine?.id || previous?.gate !== mine?.gate) {
        pending = undefined;
        stop();
      } else if (pending && pending.round !== s.planning && pending.from === here()) {
        // The season ended in transit. The host rejects the old round, so retry this same step.
        send(pending = { ...pending, round: s.planning });
      }
      const now = performance.now(), seen = shown();
      for (const id of figures.keys()) if (!seen.some(h => h.id === id)) figures.delete(id);
      for (const h of seen) {
        const cell = cellOf(h), old = figures.get(h.id), moved = old && old.cell !== cell;
        // Two adjacent rows are closer than a figure is tall. Leave room to see both travellers.
        const group = seen.filter(o => cellOf(o) === cell ||
          (h.cell !== undefined && o.cell !== undefined && Math.abs(h.cell-o.cell) === 20));
        const g = gateAt(map, cell), p = g && (h.cell === undefined || g.cell === cell) ? { x:g.x, y:g.y+10 } : center(cell);
        // (at the edge of the map the whole group moves over)
        const wide = (group.length-1)/2 * 11;
        p.x = Math.max(8 + wide, Math.min(311 - wide, p.x)) + group.indexOf(h)*11 - wide;
        p.y = Math.max(7, Math.min(190, p.y));
        if (old && !moved && old.x === p.x && old.y === p.y) continue;
        const time = moved && canStep(map, old.cell, cell) ? duration(map, old.cell, cell) : 0;
        const dx = old ? Math.sign(col(cell)-col(old.cell)) : 0, dy = old ? Math.sign(row(cell)-row(old.cell)) : 0;
        figures.set(h.id, { ...p, cell, time, since: now, from: time && old ? { x:old.x, y:old.y } : p, direction: directions[(dy+1)*3+dx+1] });
        if (mine === h && moved) {
          pending = undefined;
          next = now + time;
          if (held.size && g && gateAt(map, old.cell) !== g) stop();
        }
      }
      if (nearby().some(h => !before.includes(h.id))) stop();
      // (so does whoever stands in his way)
      if (s.own?.met && (!last?.own?.met || previous?.cell !== mine?.cell)) stop();
      portrait.hidden = !mine;
      if (mine) portrait.getContext("2d")!.drawImage(art.portraits[mine.look], 0, 0);
      el("company").replaceChildren(...nearby().map(h => {
        const i = h.look, row = document.createElement("div"), name = document.createElement("strong");
        row.style.setProperty("--sash", colours[i]);
        name.textContent = h.name + " " + h.character;
        row.append(art.portraits[i], name, document.createTextNode((h.player || "AI") + " · Rank " + h.rank));
        return row;
      }));
      signposts();
      for (const button of el("gates").querySelectorAll("button")) button.disabled = !walking();
      caption();
      draw();
      step();
      onward();
    },
    /** Walks him to his own gate, from other provinces too. He stops for whatever would stop him on any walk. */
    goHome() {
      if (!walking()) return;
      stop();
      canvas.focus({ preventScroll: true });
      homing = true;
      onward();
    },
    colour(i: number) { return colours[i]; },
    /** A copy of somebody's portrait, once the province's art has come. */
    portrait(i: number) {
      if (!art) return undefined;
      const copy = document.createElement("canvas");
      copy.width = 64;
      copy.height = 100;
      copy.getContext("2d")!.drawImage(art.portraits[i], 0, 0);
      return copy;
    },
  };
}
