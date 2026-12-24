import "./style.css";
import { Battlefield } from "./renderer.ts";
import { fieldWidth, fieldHeight } from "./field.ts";
import { columns, rows } from "../../TacticalBlocksMk2/front.ts";
import { width, height, type Point } from "../../TacticalBlocksMk2/sim.ts";
import { Battle, formations, fx, fy, kinds, states, type Scenario, type Troop } from "./model.ts";
import { tuningPanel } from "./tuning-panel.ts";
import { UnitState } from "./native.ts";

const el = (id: string) => document.getElementById(id)!;
const label = (id: string, value: string | number) => {
  const node = el(id);
  if (node.textContent !== String(value)) node.textContent = String(value);
};
const signed = (v: number) => v > 0 ? "+" + v : String(v);
const turning = (u: Troop) => u.state === UnitState.Moving && u.x === u.destination.x && u.y === u.destination.y;
const activity = (u: Troop) => turning(u) ? "Turning" : states[u.state];
const effects: Record<number, string> = {
  [-2]: " · ½ speed", [-3]: " · ½ speed", [-7]: " · ¼, cavalry ⅛", [-9]: " · cavalry ½",
};
const limits = (a: Point, b: Point) => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y),
});

export class BattleView {
  current?: Battle;
  // Set from the console or a test driver before a battle starts: openSamurai.battle.scenario = { ... }
  scenario?: Scenario;
  /** What there is to do once a battle of two commanders is over. */
  finishedHelp = "Both players can choose Rematch for a new field.";
  private tuning = tuningPanel(el("tuning"));
  private canvas = el("orders") as HTMLCanvasElement;
  private ctx = this.canvas.getContext("2d")!;
  private map = document.createElement("canvas");
  private screen = el("screen") as HTMLCanvasElement;
  private battlefield?: Battlefield;
  private zoom = 1;
  private origin = { x: 0, y: 0 };
  private pan?: Point;
  private start?: Point;
  private pointer?: Point;
  private layer = 0;
  private feedback = "";
  private feedbackUntil = 0;

  private report(text: string) {
    this.feedback = text;
    this.feedbackUntil = (this.current?.tick ?? 0) + 10;
  }

  private position(x: number, y: number) {
    this.origin.x = Math.max(0, Math.min(width - width / this.zoom, x));
    this.origin.y = Math.max(0, Math.min(height - height / this.zoom, y));
  }

  private magnify(zoom: number, anchor: Point) {
    const ratio = this.zoom / zoom;
    this.zoom = zoom;
    this.position(anchor.x + (this.origin.x - anchor.x) * ratio,
      anchor.y + (this.origin.y - anchor.y) * ratio);
    label("zoom", zoom === 1 ? "2× zoom" : "Fit");
    this.render();
  }

  constructor(send: (code: string) => void) {
    this.map.width = columns + 1;
    this.map.height = rows + 1;

    const c = this.canvas;
    const point = (e: MouseEvent) => {
      const r = c.getBoundingClientRect();
      return { x: this.origin.x + (e.clientX - r.left) * width / r.width / this.zoom,
        y: this.origin.y + (e.clientY - r.top) * height / r.height / this.zoom };
    };
    c.onwheel = e => {
      if (!this.current || e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      if (this.start || this.pan) return;
      this.magnify(e.deltaY < 0 ? 2 : 1, point(e));
      this.pointer = point(e);
      this.render();
    };
    c.oncontextmenu = e => e.preventDefault();
    c.onpointerdown = e => {
      e.preventDefault();
      el("screen").focus({ preventScroll: true });
      const b = this.current;
      if (!b) return;
      this.pointer = point(e);
      // Ctrl-click is a Mac's right-click, but Chrome and Safari report the left button.
      const order = e.button === 2 || (e.button === 0 && e.ctrlKey);
      if ((e.button === 1 || (e.button === 0 && e.altKey)) && this.zoom > 1) {
        this.pan = this.pointer;
        c.setPointerCapture(e.pointerId);
      } else if (e.button === 0 && !order) {
        this.start = this.pointer;
        c.setPointerCapture(e.pointerId);
      } else if (order && !b.live) {
        this.report(b.multiplayer ? "Both players must press Ready first" : "Press Enter to start first");
      } else if (order) {
        const target = b.hit(this.pointer);
        const attack = !!target && target.side !== b.side;
        const sent = b.command(attack ? "attack" : "move", this.pointer, target);
        this.report(!sent ? "Select a free unit" : attack ? "Attack ordered" : "March ordered");
      }
      this.render();
    };
    c.onpointermove = e => {
      if (this.pan) {
        const p = point(e);
        this.position(this.origin.x + this.pan.x - p.x, this.origin.y + this.pan.y - p.y);
      }
      this.pointer = point(e);
      this.render();
    };
    c.onpointerleave = () => {
      if (!this.start) this.pointer = undefined;
      this.render();
    };
    c.onpointercancel = () => {
      this.pan = this.start = this.pointer = undefined;
      this.render();
    };
    c.onpointerup = e => {
      this.pan = undefined;
      const b = this.current;
      if (!b || !this.start || e.button !== 0) return;
      const p = this.pointer = point(e);
      const { x, y, w, h } = limits(this.start, p);
      this.start = undefined;
      if (w + h > 6) {
        b.select(b.troops.filter(u => u.x >= x && u.x <= x + w && u.y >= y && u.y <= y + h), e.shiftKey);
      } else {
        const u = b.hit(p);
        b.select(u ? [u] : [], e.shiftKey, true);
      }
      this.feedback = "";
      this.render();
    };
    c.ondblclick = e => {
      const b = this.current, u = b?.hit(point(e));
      if (b && u?.side === b.side) b.select(b.group(u), e.shiftKey);
      this.render();
    };
    el("command").onclick = e => {
      const btn = (e.target as HTMLElement).closest("button");
      if (!btn || !this.current) return;
      btn.blur();
      if (btn.id === "zoom") {
        this.magnify(this.zoom === 1 ? 2 : 1, this.current.members()[0] ?? { x: width / 2, y: height / 2 });
      } else if (btn.dataset.key) send(btn.dataset.key);
      else {
        const u = this.current.get(Number(btn.dataset.id));
        if (u) this.current.select(e.detail === 2 ? this.current.group(u) : [u], e.shiftKey, e.detail !== 2);
        this.feedback = "";
        this.render();
      }
    };
  }

  key(e: KeyboardEvent, down: boolean) {
    const b = this.current;
    if (!b || e.ctrlKey || e.altKey || e.metaKey) return false;
    if (e.code === "Escape") {
      if (down) {
        b.selected.clear();
        this.feedback = "";
        this.render();
      }
      return false; // clear the game's keyboard selection too
    }
    // 1-9 select that friendly unit, 0 the friendly unit nearest the pointer, as the original's keys do
    // (1000:3920). Kept in the overlay, like a click: the game's own selection halts the unit.
    const digit = /^Digit(\d)$/.exec(e.code);
    if (digit && (b.live || b.multiplayer)) {
      if (!down || e.repeat) return true;
      const n = Number(digit[1]);
      const own = b.troops.filter(u => u.side === b.side && u.state !== UnitState.Routed);
      const u = n ? own.find(v => v.number === n) : this.pointer && own.reduce<Troop | undefined>((best, v) =>
        !best || Math.hypot(v.x - this.pointer!.x, v.y - this.pointer!.y) <
          Math.hypot(best.x - this.pointer!.x, best.y - this.pointer!.y) ? v : best, undefined);
      if (u) b.select([u], e.shiftKey, true);
      this.feedback = u ? "" : "No unit " + (n || "near the pointer");
      if (!u) this.feedbackUntil = b.tick + 10;
      this.render();
      return true;
    }
    const strafe = e.code === "Minus" || e.code === "NumpadSubtract";
    if (e.code !== "KeyV" &&
        !(b.live && (strafe || e.code === "KeyF" || e.code === "KeyS"))) return false;
    if (!down || e.repeat) return true;
    if (e.code === "KeyV") this.layer = (this.layer + 1) % 3;
    else if (strafe) {
      if (!this.pointer) this.report("Point at a destination");
      else this.report(b.command("strafe", this.pointer) ? "Strafe ordered" : "Select a free unit");
    } else {
      const stop = e.code === "KeyS";
      const ok = b.command(stop ? "stop" : "reform");
      const message = stop ? "Stop ordered" : b.front.length ? "Facing the front" : "Stopped · no front";
      this.report(ok ? message : "Select a free unit");
    }
    this.render();
    return true;
  }

  loadIcons(icons: ImageData) {
    this.battlefield = new Battlefield(icons);
    this.screen.width = fieldWidth;
    this.screen.height = fieldHeight;
  }

  update(...args: Parameters<Battle["read"]>) {
    const b = this.current ??= new Battle({
      enemyAi: !new URLSearchParams(location.search).has("nativeai"), scenario: this.scenario, tuning: this.tuning,
    });
    b.read(...args);
    this.show(b);
  }

  show(b: Battle) {
    if (!this.battlefield) throw new Error("Missing battle icons. Rebuild WebAssembly with npm run wasm.");
    if (this.current !== b) {
      this.pointer = this.pan = this.start = undefined;
      this.feedback = "";
      this.zoom = 1;
      this.position(0, 0);
      label("zoom", "2× zoom");
    }
    this.current = b;
    el("tuning").hidden = !b.general;
    this.battlefield.update(b);
    if (b.tick >= this.feedbackUntil) this.feedback = "";
    this.canvas.hidden = el("command").hidden = false;
    this.map.getContext("2d")!.putImageData(new ImageData(b.pixels, columns + 1), 0, 0);
    this.render();
  }

  end() {
    if (!this.current) return;
    this.current = this.pointer = this.pan = this.start = undefined;
    this.battlefield = undefined;
    this.screen.width = 320;
    this.screen.height = 200;
    this.magnify(1, { x: 0, y: 0 });
    this.feedback = "";
    this.canvas.hidden = el("command").hidden = el("tuning").hidden = true;
  }

  private render() {
    const b = this.current;
    if (!b) return;
    this.draw(b);
    const s = b.setup;
    const red = b.side === "B";
    if (!b.multiplayer) {
      label("phase", b.retreat ? "Retreat" : b.live ? "Battle" : "Deployment");
      label("rank", ["", "Samurai", "Hatamoto", "Daimyo"][s.rank] + " · " +
        ["Tanto", "Wakizashi", "Katana", "No-dachi"][s.difficulty]);
    }
    for (const side of ["A", "B"] as const) {
      const men = b.troops.filter(u => u.side === side).reduce((n, u) => n + u.men, 0);
      label(side === "B" ? "red-men" : "blue-men", men);
    }
    // (a campaign tells a commander only his own)
    label("red-gen", s.generalship || "?");
    label("blue-gen", s.enemyGeneralship || "?");
    const formation = red ? s.formation : s.enemyFormation;
    label("enemy-formation", "Enemy formation · " + formations[red ? s.enemyFormation : s.formation] +
      ((red ? s.enemyMirror : s.mirror) ? " ↔" : ""));
    el("deployment").hidden = b.live;
    el("battle-actions").hidden = !b.live || b.finished;
    label("formation", (formation < 3 ? "Defend" : "Attack") + " · " + formations[formation] +
      ((red ? s.mirror : s.enemyMirror) ? " ↔" : ""));
    label("feedback", b.retreat ? "Withdrawing" : this.feedback ||
      (b.multiplayer && !b.live ? "Both players must press Ready to start" : b.selected.size ? b.selected.size + " selected" :
      red ? "Select your red troops" : "Select your blue troops"));
    const roster = el("roster");
    const own = b.troops.filter(u => u.side === b.side);
    if (roster.childElementCount !== own.length) roster.replaceChildren(...own.map(() => document.createElement("button")));
    own.forEach((u, i) => {
      const row = roster.children[i] as HTMLButtonElement;
      row.dataset.id = String(u.index);
      row.setAttribute("aria-pressed", String(b.selected.has(u.index)));
      row.title = activity(u) + " · Morale " + u.effective + " · Field " + signed(u.modifier) +
        (u.shock ? " · Rout shock " + u.shock : "");
      const status = u.state === UnitState.Routed ? " ↓" : u.shock ? " ⚠ " + u.shock : "";
      const name = (u.number < 10 ? u.number : "ABCDEFGHI"[Math.min(u.number, 18) - 10]) + " " + kinds[u.kind] + (u.group ? " · " + u.group : "") + status;
      if (row.firstElementChild?.textContent !== name || row.lastElementChild?.textContent !== String(u.men)) {
        const title = document.createElement("span"), count = document.createElement("span");
        title.textContent = name;
        count.textContent = String(u.men);
        row.replaceChildren(title, count);
      }
    });
    const hover = this.pointer && b.hit(this.pointer);
    const u = hover ?? b.members()[0];
    label("unit", u ? (u.side !== b.side ? "Enemy " : "") + kinds[u.kind] + " · " + activity(u)
      : this.layer === 2 ? "Field morale" : "White line · front");
    label("details", u ? "Men " + u.men + "/" + u.initial + "   Base " + u.morale +
      "\nExposure " + Math.round(u.exposure) + "   Field " + signed(u.modifier) +
      (b.tick > 1 ? "\nLast morale " + u.effective : "\nOpening morale " + (u.morale + u.modifier)) +
      (u.shock ? "\nRout shock " + u.shock : "") :
      "Allies raise morale.\nEnemies on both flanks\ncan break a unit.");
    const location = this.pointer ?? u;
    label("land", location ? b.at(location) + (effects[b.terrain[b.cell(location)]] ?? "") : "Point to inspect terrain");
    const strength = location && b.field.influence(location.x, location.y);
    label("red-strength", strength ? strength.B.toFixed(2) : red ? "You" : "Enemy");
    label("blue-strength", strength ? strength.A.toFixed(2) : red ? "Enemy" : "You");
    label("layers", ["Influence", "Front only", "Terrain"][this.layer] + "  V");
    label("help", b.finished ? this.finishedHelp :
      b.live ? "Drag to select · Shift adds. Right-click to move or attack. Press − to strafe to the pointer. 1-9 pick a unit, 0 the nearest. Double-click a group. Esc clears. " +
        (b.multiplayer ? "Space pauses both players. You can give orders while paused." : "R retreats.")
      : "↑ ↓ cycle · ← → mirror. " + (b.multiplayer ? "Press Enter when ready. Both players must be ready." : "Enter starts. Point at a rank to inspect it."));
  }

  private draw(b: Battle) {
    const c = this.ctx;
    this.battlefield!.draw(this.screen.getContext("2d")!, this.origin.x, this.origin.y, this.zoom,
      this.layer === 0 ? this.map : undefined);
    c.resetTransform();
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.scale(this.canvas.width * this.zoom / width, this.canvas.height * this.zoom / height);
    c.translate(-this.origin.x, -this.origin.y);
    if (this.layer < 2) {
      c.save();
      c.beginPath();
      for (const [[x, y], [xx, yy]] of b.front) {
        c.moveTo(x, y);
        c.lineTo(xx, yy);
      }
      c.lineCap = "round";
      c.strokeStyle = "#17121aae";
      c.lineWidth = 3;
      c.stroke();
      c.strokeStyle = "white";
      c.lineWidth = 1.5;
      c.stroke();
      c.restore();
    }
    const hover = this.pointer && b.hit(this.pointer);
    for (const u of b.members()) {
      const order = b.orders.get(u.index);
      const target = b.get(order ? order.target ?? 0 : u.targetId);
      const marching = (u.state === UnitState.FormationRoute || u.state === UnitState.Moving) && !turning(u);
      const goal = target ?? (order ? order.point : marching ? u.destination : undefined);
      if (goal && b.live) {
        c.strokeStyle = "#181011";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(u.x, u.y);
        c.lineTo(goal.x, goal.y);
        c.stroke();
        c.strokeStyle = target ? "#ff6952" : "#ffed70";
        c.lineWidth = 2;
        c.setLineDash([6, 5]);
        c.stroke();
        c.setLineDash([]);
        if (target) this.brackets(target, "#ff7056");
        else c.strokeRect(goal.x - 5, goal.y - 5, 10, 10);
      }
      this.brackets(u, "#ffed67");
    }
    if (hover && !b.selected.has(hover.index)) this.brackets(hover, "#fff");
    // Keep the front and order lines from crossing the figures and rank numbers.
    c.save();
    c.globalCompositeOperation = "destination-out";
    c.imageSmoothingEnabled = false;
    c.drawImage(this.battlefield!.units, 0, 0, width, height);
    c.restore();
    if (this.pointer && this.start) {
      const { x, y, w, h } = limits(this.pointer, this.start);
      c.fillStyle = "#ffe05830";
      c.fillRect(x, y, w, h);
      c.strokeStyle = "#211410";
      c.lineWidth = 3;
      c.strokeRect(x, y, w, h);
      c.strokeStyle = "#fff48e";
      c.lineWidth = 1.5;
      c.strokeRect(x, y, w, h);
    }
  }

  private brackets(u: Troop, color: string) {
    const c = this.ctx;
    const figures = Math.ceil(u.men / [1, 6, 16, 8, 8][u.kind]);
    const w = (figures > 4 ? 12 : 7) * fx, h = (Math.min(4, figures) * 5 + 2) * fy;
    c.save();
    c.translate(u.x, u.y);
    c.rotate(u.facing);
    c.beginPath();
    for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
      c.moveTo(dx * (w - 6), dy * h);
      c.lineTo(dx * w, dy * h);
      c.lineTo(dx * w, dy * (h - 6));
    }
    c.strokeStyle = "#151017";
    c.lineWidth = 3;
    c.stroke();
    c.strokeStyle = color;
    c.lineWidth = 1.5;
    c.stroke();
    c.restore();
  }
}
