// Convert RP's proportional text face to scalable outlines on the host. FONTS.SAM
// stores each scanline across all characters, with advances before the header.
import opentype from "opentype.js";

export function campaignFont(data: Buffer) {
  const start = data.readUInt16LE(2 * 3);
  const [first, last, stride, , height, gap] = data.subarray(start - 8, start);
  const count = last - first + 1;
  const glyphs = [new opentype.Glyph({ name: ".notdef", advanceWidth: 600, path: new opentype.Path() })];
  for (let i = 0; i < count; i++) {
    const width = data[start - 8 - count + i];
    if (!width) continue;
    const path = new opentype.Path();
    for (let row = 0; row < height; row++) {
      const offset = start + (row * count + i) * stride;
      const ink = (x: number) => x < width && (data[offset + (x >> 3)] & (128 >> (x % 8)));
      for (let x = 0; x < width;) {
        if (!ink(x)) { x++; continue; }
        const left = x, top = (7 - row) * 100;
        while (ink(x)) x++;
        path.moveTo(left * 100, top);
        path.lineTo(x * 100, top);
        path.lineTo(x * 100, top - 100);
        path.lineTo(left * 100, top - 100);
        path.close();
      }
    }
    glyphs.push(new opentype.Glyph({ name: "uni" + (first + i).toString(16).padStart(4, "0"),
      unicode: first + i, advanceWidth: (width + gap) * 100, path }));
  }
  const font = new opentype.Font({ familyName: "Samurai", styleName: "Regular", unitsPerEm: 1000,
    ascender: 700, descender: -300, glyphs });
  return Buffer.from(font.toArrayBuffer()).toString("base64");
}
