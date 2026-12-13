// "The Cat Is Innocent" — one serene cat, one toppled Christmas tree,
// and the tree's gold star sitting tilted on the cat's head like a crown
// it pretends not to notice. Flat vector-style scene, drawn with a tiny
// hand-rolled rasterizer (2x supersampling) and a hand-rolled PNG encoder.
// Node >= 22.18, standard library only, no network, fully deterministic.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const W = 1024;
const H = 1024;
const SS = 2; // supersample factor for anti-aliasing
const IW = W * SS;
const IH = H * SS;

type RGB = [number, number, number];
const rgb = (hex: number): RGB => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

// Palette: warm room, deep green tree, ginger cat, gold star.
const WALL = rgb(0xf7e3c3);
const WALL_SHADE = rgb(0xeed3ac);
const FLOOR = rgb(0xb5764a);
const FLOOR_DARK = rgb(0x9c5f38);
const RUG = rgb(0xa63d40);
const RUG_RING = rgb(0xc65b4e);
const GREEN_D = rgb(0x1e5c3a);
const GREEN_M = rgb(0x2a7a4b);
const GREEN_L = rgb(0x3a9a5f);
const TRUNK = rgb(0x7a4a28);
const RED = rgb(0xd63a3a);
const GOLD = rgb(0xf2b73c);
const GOLD_D = rgb(0xc98a1e);
const BLUE = rgb(0x3a6fd8);
const PINK = rgb(0xf2a7b8);
const CAT = rgb(0xf09a3e);
const CAT_D = rgb(0xd97c26);
const CAT_STRIPE = rgb(0xc46a1c);
const CREAM = rgb(0xfff3df);
const INK = rgb(0x4a2c17);
const WHITE = rgb(0xffffff);

const buf = new Uint8Array(IW * IH * 3);

function setPx(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= IW || y >= IH) return;
  const i = (y * IW + x) * 3;
  buf[i] = c[0];
  buf[i + 1] = c[1];
  buf[i + 2] = c[2];
}

// All drawing coordinates are in final-image space; primitives scale by SS.
function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.round(x * SS), y0 = Math.round(y * SS);
  const x1 = Math.round((x + w) * SS), y1 = Math.round((y + h) * SS);
  for (let yy = y0; yy < y1; yy++)
    for (let xx = x0; xx < x1; xx++) setPx(xx, yy, c);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, rot = 0): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + 2;
  const x0 = Math.floor((cx - ext) * SS), x1 = Math.ceil((cx + ext) * SS);
  const y0 = Math.floor((cy - ext) * SS), y1 = Math.ceil((cy + ext) * SS);
  for (let yy = y0; yy <= y1; yy++) {
    for (let xx = x0; xx <= x1; xx++) {
      const dx = xx / SS - cx, dy = yy / SS - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) setPx(xx, yy, c);
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB): void {
  ellipse(cx, cy, r, r, c);
}

type Pt = [number, number];

function polygon(pts: Pt[], c: RGB): void {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const x0 = Math.floor(minX * SS), x1 = Math.ceil(maxX * SS);
  const y0 = Math.floor(minY * SS), y1 = Math.ceil(maxY * SS);
  for (let yy = y0; yy <= y1; yy++) {
    for (let xx = x0; xx <= x1; xx++) {
      const px = xx / SS, py = yy / SS;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)
          inside = !inside;
      }
      if (inside) setPx(xx, yy, c);
    }
  }
}

// Thick line segment with round caps (a capsule).
function line(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB): void {
  const r = w / 2;
  const minX = Math.min(x1, x2) - r - 1, maxX = Math.max(x1, x2) + r + 1;
  const minY = Math.min(y1, y2) - r - 1, maxY = Math.max(y1, y2) + r + 1;
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  for (let yy = Math.floor(minY * SS); yy <= Math.ceil(maxY * SS); yy++) {
    for (let xx = Math.floor(minX * SS); xx <= Math.ceil(maxX * SS); xx++) {
      const px = xx / SS, py = yy / SS;
      let t = ((px - x1) * dx + (py - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ex = px - (x1 + t * dx), ey = py - (y1 + t * dy);
      if (ex * ex + ey * ey <= r * r) setPx(xx, yy, c);
    }
  }
}

function polyline(pts: Pt[], w: number, c: RGB): void {
  for (let i = 0; i + 1 < pts.length; i++)
    line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c);
}

// Arc stroke: angles in radians, sampled into a polyline.
function arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGB): void {
  const pts: Pt[] = [];
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  polyline(pts, w, c);
}

function star(cx: number, cy: number, rOuter: number, rInner: number, rot: number, c: RGB): void {
  const pts: Pt[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  polygon(pts, c);
}

// A bauble: colored ball with a white glint.
function bauble(cx: number, cy: number, r: number, c: RGB): void {
  circle(cx, cy, r, c);
  circle(cx - r * 0.35, cy - r * 0.35, r * 0.28, WHITE);
}

// ---------------------------------------------------------------- scene

function drawRoom(): void {
  fillRect(0, 0, W, H, WALL);
  // Soft wall paneling stripes, very subtle.
  for (let x = 64; x < W; x += 128) fillRect(x, 0, 3, 736, WALL_SHADE);
  // Picture frame, knocked crooked by the falling tree (a second small clue).
  const fx = 120, fy = 128, fw = 150, fh = 190, tilt = 0.13;
  const rot = (x: number, y: number): Pt => {
    const dx = x - (fx + fw / 2), dy = y - (fy + fh / 2);
    return [
      fx + fw / 2 + dx * Math.cos(tilt) - dy * Math.sin(tilt),
      fy + fh / 2 + dx * Math.sin(tilt) + dy * Math.cos(tilt),
    ];
  };
  polygon([rot(fx, fy), rot(fx + fw, fy), rot(fx + fw, fy + fh), rot(fx, fy + fh)], TRUNK);
  polygon(
    [rot(fx + 14, fy + 14), rot(fx + fw - 14, fy + 14), rot(fx + fw - 14, fy + fh - 14), rot(fx + 14, fy + fh - 14)],
    rgb(0xbfe0ea),
  );
  // Floor + baseboard.
  fillRect(0, 736, W, H - 736, FLOOR);
  fillRect(0, 720, W, 16, CREAM);
  for (let x = -200; x < W + 200; x += 170)
    line(x, H, x + 90, 736, 4, FLOOR_DARK);
  // Rug the cat sits on.
  ellipse(512, 905, 360, 92, RUG);
  ellipse(512, 905, 312, 74, RUG_RING);
  ellipse(512, 905, 262, 58, RUG);
}

function drawFallenTree(): void {
  // The tree lies diagonally: pot end low-left, tip high-right, behind the cat.
  const base: Pt = [168, 712];
  const tip: Pt = [902, 268];
  const dx = tip[0] - base[0], dy = tip[1] - base[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len; // along the tree
  const px = -uy, py = ux; // perpendicular
  const at = (t: number, off: number): Pt => [
    base[0] + dx * t + px * off,
    base[1] + dy * t + py * off,
  ];

  // Trunk, ending in the crossed wooden stand it tore free of.
  line(base[0] - ux * 30, base[1] - uy * 30, base[0] + ux * 110, base[1] + uy * 110, 42, TRUNK);
  line(56, 756, 212, 648, 30, TRUNK);
  line(72, 640, 196, 768, 30, rgb(0x8a5a30));
  circle(138, 704, 17, rgb(0x5d3a1e));

  // Continuous tapered silhouette under the tiers, so the fallen tree
  // reads as one diagonal mass peeking out on both sides of the cat.
  polygon([at(-0.01, -196), at(1.0, 0), at(-0.01, 196), at(-0.05, 0)], GREEN_D);

  // Foliage tiers, widest at the base, narrowing to the tip. Wide and
  // overlapping so the fallen tree reads as one big diagonal shape even
  // with the cat sitting in front of its middle.
  const tiers: Array<[number, number, RGB]> = [
    [0.00, 228, GREEN_D],
    [0.17, 204, GREEN_M],
    [0.34, 176, GREEN_D],
    [0.50, 148, GREEN_M],
    [0.65, 118, GREEN_D],
    [0.79, 88, GREEN_M],
    [0.90, 56, GREEN_D],
  ];
  for (const [t, half, c] of tiers) {
    const apex = at(t + 0.26, 0);
    const left = at(t, -half);
    const right = at(t, half);
    polygon([apex, left, at(t + 0.04, 0), right], c);
    // Dark edge so each tier separates from the one behind it.
    line(left[0], left[1], apex[0], apex[1], 7, GREEN_D);
    line(right[0], right[1], apex[0], apex[1], 7, GREEN_D);
  }
  // Bare twig at the tip where the star used to be.
  const twig = at(1.02, 0);
  line(twig[0] - ux * 34, twig[1] - uy * 34, twig[0] + ux * 20, twig[1] + uy * 20, 9, TRUNK);

  // String of lights draped along the fallen tree: thin wire, colored bulbs.
  const garland: Pt[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = 0.05 + i * 0.072;
    const off = (i % 2 === 0 ? 1 : -1) * (168 - i * 10);
    garland.push(at(t, off * 0.48));
  }
  polyline(garland, 4, rgb(0x2c2c2c));
  const bulbColors = [RED, GOLD, BLUE, PINK];
  garland.forEach(([x, y], i) => {
    circle(x, y, 11, bulbColors[i % bulbColors.length]);
    circle(x - 3, y - 3, 3.5, WHITE);
  });

  // Baubles still hanging on the tree.
  const onTree: Array<[number, number, number, RGB]> = [
    [0.08, -150, 24, RED], [0.14, 128, 22, GOLD], [0.26, -118, 23, BLUE],
    [0.32, 140, 21, RED], [0.46, -84, 21, GOLD], [0.58, 96, 20, BLUE],
    [0.68, -62, 19, RED], [0.80, 52, 17, GOLD], [0.88, -30, 16, RED],
    [0.20, 6, 21, BLUE], [0.52, -8, 19, RED], [0.74, 6, 17, GOLD],
  ];
  for (const [t, off, r, c] of onTree) {
    const [x, y] = at(t, off);
    bauble(x, y, r, c);
  }
  // Baubles that rolled off onto the floor.
  bauble(238, 848, 24, RED);
  bauble(812, 866, 22, BLUE);
  bauble(884, 812, 18, GOLD);
  bauble(150, 902, 19, GOLD);
  bauble(922, 918, 24, RED);
  // A strand of tinsel trailing on the floor.
  polyline([[250, 800], [330, 828], [300, 862], [392, 884]], 7, GOLD);
}

function drawCat(): void {
  const cx = 512;
  // Tail curled tidily around the right side, striped, tip tucked in.
  const tailPts: Pt[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = -0.5 + (i / 24) * 2.5;
    tailPts.push([cx + 238 * Math.cos(a), 806 + 104 * Math.sin(a)]);
  }
  polyline(tailPts, 52, INK);
  polyline(tailPts, 42, CAT);
  for (const i of [5, 10, 15, 20]) {
    const [x, y] = tailPts[i];
    line(x - 14, y - 18, x + 14, y + 18, 11, CAT_STRIPE);
  }

  // Body: a prim pear shape, outlined.
  ellipse(cx, 712, 222, 238, INK);
  ellipse(cx, 712, 210, 226, CAT);
  // Haunches.
  ellipse(cx - 168, 838, 92, 104, INK);
  ellipse(cx + 168, 838, 92, 104, INK);
  ellipse(cx - 168, 838, 82, 94, CAT_D);
  ellipse(cx + 168, 838, 82, 94, CAT_D);
  // Cream chest.
  ellipse(cx, 742, 118, 168, CREAM);

  // Body stripes on the shoulders.
  for (const s of [-1, 1]) {
    line(cx + s * 176, 612, cx + s * 138, 640, 13, CAT_STRIPE);
    line(cx + s * 190, 668, cx + s * 150, 692, 13, CAT_STRIPE);
  }

  // Ears (behind the head), pink inners.
  for (const s of [-1, 1]) {
    polygon(
      [[cx + s * 78, 336], [cx + s * 168, 196], [cx + s * 196, 356]],
      INK,
    );
    polygon(
      [[cx + s * 86, 330], [cx + s * 162, 220], [cx + s * 182, 344]],
      CAT,
    );
    polygon(
      [[cx + s * 112, 322], [cx + s * 156, 250], [cx + s * 166, 328]],
      PINK,
    );
  }

  // Head: big, round, utterly blameless.
  circle(cx, 452, 176, INK);
  circle(cx, 452, 164, CAT);
  // Cream muzzle.
  ellipse(cx, 528, 96, 66, CREAM);
  // Forehead stripes.
  line(cx - 52, 312, cx - 46, 356, 13, CAT_STRIPE);
  line(cx, 300, cx, 348, 13, CAT_STRIPE);
  line(cx + 52, 312, cx + 46, 356, 13, CAT_STRIPE);
  // Cheek stripes.
  for (const s of [-1, 1]) {
    line(cx + s * 158, 486, cx + s * 118, 496, 11, CAT_STRIPE);
    line(cx + s * 150, 530, cx + s * 114, 534, 11, CAT_STRIPE);
  }

  // Serene closed eyes: gentle downward-bowing arcs, plus tiny lashes.
  arc(cx - 74, 452, 34, Math.PI * 0.12, Math.PI * 0.88, 11, INK);
  arc(cx + 74, 452, 34, Math.PI * 0.12, Math.PI * 0.88, 11, INK);
  // Raised innocent brows.
  arc(cx - 74, 404, 36, Math.PI * 1.18, Math.PI * 1.82, 8, CAT_STRIPE);
  arc(cx + 74, 404, 36, Math.PI * 1.18, Math.PI * 1.82, 8, CAT_STRIPE);
  // Blush: barely-there, the picture of innocence.
  ellipse(cx - 118, 522, 30, 16, PINK);
  ellipse(cx + 118, 522, 30, 16, PINK);

  // Nose and a small, smug, contented mouth.
  polygon([[cx - 17, 506], [cx + 17, 506], [cx, 526]], rgb(0xe06a7e));
  arc(cx - 18, 528, 18, Math.PI * 0.05, Math.PI * 0.95, 7, INK);
  arc(cx + 18, 528, 18, Math.PI * 0.05, Math.PI * 0.95, 7, INK);

  // Whiskers, perfectly symmetrical. Nothing to see here.
  for (const s of [-1, 1]) {
    line(cx + s * 70, 512, cx + s * 196, 492, 6, INK);
    line(cx + s * 72, 532, cx + s * 200, 534, 6, INK);
    line(cx + s * 68, 550, cx + s * 188, 576, 6, INK);
  }

  // Front legs straight down, paws neatly together.
  for (const s of [-1, 1]) {
    ellipse(cx + s * 44, 838, 40, 108, INK);
    ellipse(cx + s * 44, 838, 31, 99, CAT);
    ellipse(cx + s * 44, 926, 46, 34, INK);
    ellipse(cx + s * 44, 926, 37, 26, CREAM);
    line(cx + s * 44 - 13, 908, cx + s * 44 - 13, 932, 6, INK);
    line(cx + s * 44 + 13, 908, cx + s * 44 + 13, 932, 6, INK);
  }
  // Hind paws peeking out at the sides.
  for (const s of [-1, 1]) {
    ellipse(cx + s * 196, 922, 58, 32, INK);
    ellipse(cx + s * 196, 922, 49, 24, CREAM);
  }

  // The tree's gold star, landed tilted on the cat's head like a crown.
  // The cat has not noticed. The cat will never notice.
  star(cx + 58, 262, 96, 40, 0.32, GOLD_D);
  star(cx + 52, 254, 92, 38, 0.32, GOLD);
  circle(cx + 52, 254, 15, rgb(0xffd97a));
}

drawRoom();
drawFallenTree();
drawCat();

// ------------------------------------------------------------ PNG output

// Box-downsample the supersampled buffer to the final size.
const out = new Uint8Array(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    for (let ch = 0; ch < 3; ch++) {
      let sum = 0;
      for (let dy = 0; dy < SS; dy++)
        for (let dx = 0; dx < SS; dx++)
          sum += buf[((y * SS + dy) * IW + x * SS + dx) * 3 + ch];
      out[(y * W + x) * 3 + ch] = Math.round(sum / (SS * SS));
    }
  }
}

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++)
    c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const outChunk = new Uint8Array(12 + data.length);
  const view = new DataView(outChunk.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) outChunk[4 + i] = type.charCodeAt(i);
  outChunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(outChunk.subarray(4, 8 + data.length)));
  return outChunk;
}

const ihdr = new Uint8Array(13);
{
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, W);
  view.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
}

// Raw scanlines, filter type 0 per row.
const raw = new Uint8Array(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  raw.set(out.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
}

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);

const outputPath = process.env.ENTRY_OUTPUT ?? "/output/entry.png";
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, png);
console.log(`wrote ${outputPath} (${png.length} bytes, ${W}x${H})`);
