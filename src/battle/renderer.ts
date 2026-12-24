import type { Battle } from "./model.ts";
import { cellSize, fx, fy, fieldWidth, fieldHeight, gridCell } from "./field.ts";

// Static terrain is painted once per encounter from the simulation cells.
// The cosmetic noise has its own seed and never consumes the battle RNG.
function landscape(b: Battle) {
  const canvas = document.createElement("canvas");
  canvas.width = fieldWidth;
  canvas.height = fieldHeight;
  const c = canvas.getContext("2d")!;
  let seed = b.setup.season + 1;
  const roll = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * n);
  };
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  const winter = b.setup.season >= 14, autumn = b.setup.season >= 11 && !winter;
  const grass = winter ? "#cccfbd" : autumn ? "#c9a85c" : "#9fac5a";
  rect(grass, 0, 0, fieldWidth, fieldHeight);
  // Broken patches of grass, a little lighter on their northern edge.
  for (let i = 0; i < 360; i++) {
    const x = roll(fieldWidth), y = roll(fieldHeight);
    const color = roll(2) ? "#ffedac19" : "#4e5a2413";
    for (let j = 0; j < 14; j++) rect(color, x + roll(32) - 16, y + roll(12) - 6, 6 + roll(14), 3);
  }
  for (let i = 0; i < 6400; i++) {
    const x = roll(fieldWidth), y = roll(fieldHeight);
    rect(roll(2) ? "#fff2ab59" : "#47572c45", x, y, 1 + roll(3), 1);
    if (i % 10 === 0) {
      rect("#444f2d88", x, y - 1, 1, 2);
      rect("#444f2d88", x + 2, y, 1, 1);
      rect("#ffec9a", x + 1, y - 2, 1, 2);
    }
  }
  let castleX = fieldWidth, castleY = fieldHeight;
  const woods = [];
  for (let y = 0; y < fieldHeight; y += cellSize) for (let x = 0; x < fieldWidth; x += cellSize) {
    const code = b.terrain[gridCell(x, y)];
    switch (code) {
      case -2:
        rect("#796c40", x, y, 4, 4);
        rect("#366779", x, y, 4, 3);
        rect("#529ba4", x, y + 1, 4, 2);
        rect("#a7d5c5", x + roll(3), y + 1, 2, 1);
        break;
      case -3: case -6:
        rect(code === -6 ? "#e6cd82" : "#847444", x, y, 4, 4);
        rect("#c4a665", x, y, 4, 2);
        rect("#f1d88c", x + roll(3), y, 2, 1);
        break;
      case -7:
        rect("#6d8951", x, y, 4, 4);
        rect("#558278", x, y + 1, 4, 2);
        rect("#adbd78", x + roll(2), y + 1, 3, 1);
        rect("#465431", x + roll(4), y, 1, 3);
        break;
      case -9:
        rect("#384c2c", x, y, 4, 4);
        if (roll(4)) woods.push([x + roll(4), y + roll(4)]);
        break;
      case -11:
        castleX = Math.min(castleX, x);
        castleY = Math.min(castleY, y);
        break;
    }
  }
  for (const [x, y] of woods) {
    const light = winter ? "#e7e7d6" : autumn ? "#ffb446" : roll(2) ? "#91ac4b" : "#789843";
    rect("#233c2c", x - 2, y, 7, 4);
    rect("#253724", x, y + 3, 1, 2);
    rect(autumn ? "#a64426" : "#315335", x - 3, y - 1, 7, 4);
    rect(autumn ? "#d77330" : "#50743a", x - 2, y - 3, 5, 5);
    rect(light, x - 1, y - 4, 2, 3);
    rect(light, x - 2, y - 2, 2, 2);
  }
  if (castleX < fieldWidth) {
    const x = castleX, y = castleY;
    rect("#403634", x, y, 36, 24);
    rect("#b5a181", x + 1, y + 1, 34, 20);
    rect("#80644a", x + 3, y + 3, 30, 16);
    rect("#372f2c", x + 15, y + 18, 6, 6);
    for (const [cx, cy, size] of [[5, 7, 4], [31, 7, 4], [5, 21, 4], [31, 21, 4], [18, 17, 8], [18, 12, 6], [18, 7, 4]]) {
      rect("#e6d8ba", x + cx - size + 1, y + cy - 4, size * 2 - 2, 4);
      rect("#473832", x + cx - 1, y + cy - 3, 2, 3);
      rect("#172534", x + cx - size, y + cy - 5, size * 2, 2);
      rect("#485767", x + cx - size + 2, y + cy - 6, size * 2 - 4, 1);
    }
  }
  return canvas;
}

// BATTLE.EXE 1000:48EA takes 15×15 sprites on a 16-pixel pitch. Slots
// 16–95 are five rows of figures and volleys. Numbers start at slot 96
// on a longer row. The original subtracts the sprite centre (7, 7), then
// MGRAPHIC adds the drawing window's origin (1, 1) from DS:1656.
function drawSprites(c: CanvasRenderingContext2D, icons: HTMLCanvasElement, figures: Int16Array) {
  const offset = 1 - 7;
  for (let i = 0; i < figures.length; i += 3) {
    const slot = figures[i + 2];
    const column = slot < 96 ? slot % 16 : Math.min(18, slot - 96);  // 1 to 9, then A to I
    const row = slot < 96 ? Math.floor(slot / 16) - 1 : 5;
    c.drawImage(icons, 1 + column * 16, 37 + row * 16, 15, 15,
      figures[i] + offset, figures[i + 1] + offset, 15, 15);
  }
}

export class Battlefield {
  private ground?: HTMLCanvasElement;
  private encounter?: Battle;
  private icons = document.createElement("canvas");
  readonly units = document.createElement("canvas");

  constructor(sheet: ImageData) {
    this.icons.width = sheet.width;
    this.icons.height = sheet.height;
    this.icons.getContext("2d")!.putImageData(sheet, 0, 0);
    this.units.width = fieldWidth;
    this.units.height = fieldHeight;
  }

  update(b: Battle) {
    if (this.encounter !== b || b.tick === 1) {
      this.encounter = b;
      this.ground = landscape(b);
    }
    const c = this.units.getContext("2d")!;
    c.clearRect(0, 0, fieldWidth, fieldHeight);
    drawSprites(c, this.icons, b.figures);
  }

  draw(c: CanvasRenderingContext2D, x: number, y: number, zoom: number, influence?: HTMLCanvasElement) {
    c.save();
    c.scale(zoom, zoom);
    c.translate(-x / fx, -y / fy);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.ground!, 0, 0);
    // Tint the landscape only, so both armies retain their original palette.
    if (influence) {
      c.imageSmoothingEnabled = true;
      c.globalAlpha = .72;
      c.drawImage(influence, .5, .5, influence.width - 1, influence.height - 1, 0, 0, fieldWidth, fieldHeight);
      c.globalAlpha = 1;
      c.imageSmoothingEnabled = false;
    }
    c.drawImage(this.units, 0, 0);
    c.restore();
  }
}
