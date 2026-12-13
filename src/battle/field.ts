// Fieldwork coordinates are 900 × 600. The adapter and general use native
// pixels (320 × 200). Scale 1.3 gives influence a radius of about 100 pixels.
import { width, height, type Point } from "../../TacticalBlocksMk2/sim.ts";

export const fx = width / 320, fy = height / 200, fieldScale = 1.3;
export const fieldPoint = (p: Point) => ({ x: p.x * fx, y: p.y * fy });
