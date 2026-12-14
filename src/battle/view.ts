import "./style.css";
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
  private tuning = tuningPanel(el("tuning"));
  private canvas = el("orders") as HTMLCanvasElement;
  private ctx = this.canvas.getContext("2d")!;
  private map = document.createElement("canvas");
  private start?: Point;
  private pointer?: Point;
  private layer = 0;
  private feedback = "";
  private feedbackUntil = 0;

  private report(text: string) {
    this.feedback = text;
    this.feedbackUntil = (this.current?.tick ?? 0) + 10;
  }

  constructor(send: (code: string) => void) {
    this.map.width = columns + 1;
    this.map.height = rows + 1;
    this.ctx.scale(this.canvas.width / width, this.canvas.height / height);
    const c = this.canvas;
    const point = (e: MouseEvent) => {
      const r = c.getBoundingClientRect();
      return { x: (e.clientX - r.left) * width / r.width, y: (e.clientY - r.top) * height / r.height };
    };
    c.oncontextmenu = e => e.preventDefault();
    c.onpointerdown = e => {
      e.preventDefault();
      el("screen").focus({ preventScroll: true });
      const b = this.current;
      if (!b) return;
      this.pointer = point(e);
      if (e.button === 0) {
        this.start = this.pointer;
        c.setPointerCapture(e.pointerId);
      } else if (e.button === 2 && b.live) {
        const target = b.hit(this.pointer);
        const attack = target?.side === "A";
        const sent = b.command(attack ? "attack" : "move", this.pointer, target);
        this.report(!sent ? "Select a free unit" : attack ? "Attack ordered" : "March ordered");
      }
      this.render();
    };
    c.onpointermove = e => {
      this.pointer = point(e);
      this.render();
    };
    c.onpointerleave = () => {
      if (!this.start) this.pointer = undefined;
      this.render();
    };
    c.onpointercancel = () => {
      this.start = this.pointer = undefined;
      this.render();
    };
    c.onpointerup = e => {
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
      if (b && u?.side === "B") b.select(b.group(u), e.shiftKey);
      this.render();
    };
    el("command").onclick = e => {
      const btn = (e.target as HTMLElement).closest("button");
      if (!btn || !this.current) return;
      btn.blur();
      if (btn.dataset.key) send(btn.dataset.key);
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
    // 1-9 select that red unit, 0 the red unit nearest the pointer, as the original's keys do
    // (1000:3920). Kept in the overlay, like a click: the game's own selection halts the unit.
    const digit = /^Digit(\d)$/.exec(e.code);
    if (digit && b.live) {
      if (!down || e.repeat) return true;
      const n = Number(digit[1]);
      const red = b.troops.filter(u => u.side === "B" && u.state !== UnitState.Routed);
      const u = n ? red.find(v => v.index === n) : this.pointer && red.reduce<Troop | undefined>((best, v) =>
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

  update(...args: Parameters<Battle["read"]>) {
    const b = this.current ??= new Battle({
      enemyAi: !new URLSearchParams(location.search).has("nativeai"), scenario: this.scenario, tuning: this.tuning,
    });
    el("tuning").hidden = !b.general;
    b.read(...args);
    if (b.tick >= this.feedbackUntil) this.feedback = "";
    this.canvas.hidden = el("command").hidden = false;
    this.map.getContext("2d")!.putImageData(new ImageData(b.pixels, columns + 1), 0, 0);
    this.render();
  }

  end() {
    this.current = this.pointer = this.start = undefined;
    this.feedback = "";
    this.canvas.hidden = el("command").hidden = el("tuning").hidden = true;
  }

  private render() {
    const b = this.current;
    if (!b) return;
    this.draw(b);
    const s = b.setup;
    label("phase", b.retreat ? "Retreat" : b.live ? "Battle" : "Deployment");
    label("rank", ["", "Samurai", "Hatamoto", "Daimyo"][s.rank] + " · " +
      ["Tanto", "Wakizashi", "Katana", "No-dachi"][s.difficulty]);
    for (const side of ["A", "B"] as const) {
      const men = b.troops.filter(u => u.side === side).reduce((n, u) => n + u.men, 0);
      label(side === "B" ? "red-men" : "blue-men", men);
    }
    label("red-gen", s.generalship);
    label("blue-gen", s.enemyGeneralship);
    label("enemy-formation", "Enemy formation · " + formations[s.enemyFormation] + (s.enemyMirror ? " ↔" : ""));
    el("deployment").hidden = b.live;
    el("battle-actions").hidden = !b.live;
    label("formation", (s.formation < 3 ? "Defend" : "Attack") + " · " + formations[s.formation] +
      (s.mirror ? " ↔" : ""));
    label("feedback", b.retreat ? "Withdrawing" : this.feedback || (b.selected.size ? b.selected.size + " selected" : "Select your red troops"));
    const roster = el("roster");
    const own = b.troops.filter(u => u.side === "B");
    if (roster.childElementCount !== own.length) roster.replaceChildren(...own.map(() => document.createElement("button")));
    own.forEach((u, i) => {
      const row = roster.children[i] as HTMLButtonElement;
      row.dataset.id = String(u.index);
      row.setAttribute("aria-pressed", String(b.selected.has(u.index)));
      row.title = activity(u) + " · Morale " + u.effective + " · Field " + signed(u.modifier) +
        (u.shock ? " · Rout shock " + u.shock : "");
      const status = u.state === UnitState.Routed ? " ↓" : u.shock ? " ⚠ " + u.shock : "";
      const name = u.index + " " + kinds[u.kind] + (u.group ? " · " + u.group : "") + status;
      if (row.firstElementChild?.textContent !== name || row.lastElementChild?.textContent !== String(u.men)) {
        const title = document.createElement("span"), count = document.createElement("span");
        title.textContent = name;
        count.textContent = String(u.men);
        row.replaceChildren(title, count);
      }
    });
    const hover = this.pointer && b.hit(this.pointer);
    const u = hover ?? b.members()[0];
    label("unit", u ? (u.side === "A" ? "Enemy " : "") + kinds[u.kind] + " · " + activity(u)
      : this.layer === 2 ? "Field morale" : "White line · front");
    label("details", u ? "Men " + u.men + "/" + u.initial + "   Base " + u.morale +
      "\nExposure " + Math.round(u.exposure) + "   Field " + signed(u.modifier) +
      (b.tick > 1 ? "\nLast morale " + u.effective : "\nOpening morale " + (u.morale + u.modifier)) +
      (u.shock ? "\nRout shock " + u.shock : "") :
      "Allies raise morale.\nEnemies on both flanks\ncan break a unit.");
    const location = this.pointer ?? u;
    label("land", location ? b.at(location) + (effects[b.terrain[b.cell(location)]] ?? "") : "Point to inspect terrain");
    const strength = location && b.field.influence(location.x, location.y);
    label("red-strength", strength ? strength.B.toFixed(2) : "You");
    label("blue-strength", strength ? strength.A.toFixed(2) : "Enemy");
    label("layers", ["Influence + front", "Front only", "Original view"][this.layer] + "  V");
    label("help", b.live ? "Drag to select · Shift adds. Right-click to move or attack. Press − to strafe to the pointer. 1-9 pick a unit, 0 the nearest. Double-click a group. Esc clears. R retreats."
      : "↑ ↓ cycle · ← → mirror. Enter starts. Point at a rank to inspect it.");
  }

  private draw(b: Battle) {
    const c = this.ctx;
    c.clearRect(0, 0, width, height);
    if (this.layer < 2) {
      c.save();
      // Keep the original name plaque legible during formation selection.
      if (!b.live) {
        c.beginPath();
        c.rect(0, 0, width, height);
        c.rect(134 * fx, 93 * fy, 52 * fx, 16 * fy);
        c.clip("evenodd");
      }
      if (this.layer === 0) {
        c.globalAlpha = .72;
        c.drawImage(this.map, .5, .5, columns, rows, 0, 0, width, height);
        c.globalAlpha = 1;
      }
      c.beginPath();
      for (const [[x, y], [xx, yy]] of b.front) {
        c.moveTo(x, y);
        c.lineTo(xx, yy);
      }
      c.lineCap = "round";
      c.strokeStyle = "#17121aae";
      c.lineWidth = 4;
      c.stroke();
      c.strokeStyle = "white";
      c.lineWidth = 2;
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
      c.moveTo(dx * (w - 10), dy * h);
      c.lineTo(dx * w, dy * h);
      c.lineTo(dx * w, dy * (h - 10));
    }
    c.strokeStyle = "#151017";
    c.lineWidth = 5;
    c.stroke();
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    c.stroke();
    c.restore();
  }
}
