// One character per map pixel. Use the province's palette, including the household sash (s).
const ink: Record<string, number> = {
  ".": 0, "#": 5, g: 8, w: 15, s: 14, y: 63, r: 4, b: 48, o: 52, t: 54, n: 96, u: 99,
};

// A split straw cape, broad hat and staff.
const pilgrim = [
  ".....###.....",
  "....#yto#....",
  "..##ytoto##..",
  ".#yttototob#.",
  "#############",
  "....#bbtw#.#.",
  "...#otbb#..#.",
  "..#totou##tw.",
  "..#otobun#.#.",
  ".#ootbnss#.#.",
  ".#obnunuu#.#.",
  ".##nnunnn#.#.",
];
const sandals = [
  ["..###..##..#.", "..#ww..#ww.#."],
  ["...##.##...#.", "....#ww....#."],
  ["..##....##.#.", ".#ww....#ww#."],
  ["....##.##..#.", ".....#ww...#."],
];

// A gold-crested helmet, lacquered armour and a chestnut horse in the house colours.
const rider = [
  ".....y.###.y......",
  ".....#y#g#y#......",
  "......#yyy#.......",
  ".....##gg###......",
  ".....#s#tw#..#.#..",
  "....##s###...###..",
  "....#gs#ss###bo##.",
  "....#ss#g#tw#owbo#",
  ".####r#ss##b#boyb#",
  "#gbosss#gb#oob#tt#",
  "#.#obss#w#bob#.##.",
  "#.#bob#####bb#....",
  "..#bbbooooobb#....",
  "...##########.....",
];
const hooves = [
  ["...#b#....#b#.....", "...##......##.....", "...#g......#g....."],
  ["..#b#.....##b#....", "..##......#..##...", ".#g.......#g......"],
  [".#b#.#...#b#.#b#..", ".##..##..##...##..", "#g....#g.#g....#g."],
  ["...##b#..#b##.....", "....##....##......", "....#g....#g......"],
];
const guard = [
  "...###...",
  "..#gg##..",
  ".#######.",
  "..#btw#..",
  ".#s###s#.",
  ".#g#ss#w.",
  "..#sss##.",
  ".##g#g#..",
];
const boots = [
  ["..##.##..", "..#w.#w.."],
  ["...###...", "...#w...."],
  ["..##..##.", ".#w...#w."],
  ["....##...", "....#w..."],
];
const standard = [
  "#######..",
  "#sssss#..",
  "#sswss#..",
  "#sw#ws#..",
  "#sswss#..",
  "#sssss#..",
  "#######..",
];

export function travellerArt(picture: (data: Uint8Array, start: number, width: number, height: number, sash: string) => HTMLCanvasElement, sash: string) {
  function sprite(rows: string[]) {
    return picture(Uint8Array.from(rows.join(""), pixel => ink[pixel]), 0, rows[0].length, rows.length, sash);
  }
  return {
    disguised: sandals.map(feet => sprite([...pilgrim, ...feet])),
    troops: hooves.map(feet => sprite([...rider, ...feet])),
    spearman: boots.map(feet => sprite(["........w", "........w", "........#", "........#", "........#",
      ...guard.map(line => line.slice(0, 8) + "#"), ...feet])),
    bearer: boots.map(feet => sprite([...standard, ...guard.map(line => "#" + line.slice(1)), ...feet])),
  };
}

// Two spearmen abreast, with the banner behind. Mirror the eastern formations for the return journey.
const ranks = [
  [[-7, 13], [7, 13], [0, 23]],
  [[-16, 2], [-7, 13], [-19, 14]],
  [[-15, -5], [-13, 6], [-25, 1]],
  [[-9, -12], [-16, 1], [-22, -9]],
  [[-8, -12], [8, -12], [0, -22]],
];
export function escort(x: number, y: number, direction: number) {
  const rank = ranks[Math.min(direction, 8-direction)];
  const side = direction > 4 ? -1 : 1;
  // At a border, form up alongside the horse on the inland side.
  if (rank.some(([dx, dy]) => x + dx*side < 5 || x + dx*side > 315 || y + dy < 12 || y + dy > 195)) {
    const across = x < 30 ? -1 : x > 290 ? 1 : side;
    const centre = Math.min(189, Math.max(17, y));
    return ranks[2].map(([dx, dy]) => ({ x: x + dx*across, y: centre + dy }));
  }
  return rank.map(([dx, dy]) => ({ x: x + dx*side, y: y + dy }));
}

/** Anchor every pose at the feet, including when the horse rises in its stride. */
export function stamp(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, x: number, feet: number, west: boolean) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(feet));
  if (west) ctx.scale(-1, 1);
  ctx.drawImage(image, -(image.width >> 1), -image.height);
  ctx.restore();
}
