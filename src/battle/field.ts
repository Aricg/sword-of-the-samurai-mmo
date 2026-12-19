// The simulation uses sixteenths of a pixel. Fieldwork always spans 900 × 600,
// so halve its scale to preserve rank spacing and the ~100 px influence radius.
import { width, height, type Point } from "../../TacticalBlocksMk2/sim.ts";

export const fieldWidth = 640, fieldHeight = 400, cellSize = 4, border = 2;
export const gridWidth = fieldWidth / cellSize + 2 * border, gridHeight = fieldHeight / cellSize + 2 * border;
export const gridSize = gridWidth * gridHeight;
export const fx = width / fieldWidth, fy = height / fieldHeight, fieldScale = 0.65;
export const fieldPoint = (p: Point) => ({ x: p.x * fx, y: p.y * fy });
export const gridCell = (x: number, y: number) =>
  (Math.floor(y / cellSize) + border) * gridWidth + Math.floor(x / cellSize) + border;
