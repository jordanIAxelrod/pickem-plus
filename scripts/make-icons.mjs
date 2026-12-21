// Draws the extension icon (gradient tile, football, AI sparkle) and writes PNGs.
// Usage: node scripts/make-icons.mjs
import fs from "fs";
import zlib from "zlib";

const A = [0xd9, 0x77, 0x57]; // orange
const B = [0x7c, 0x5c, 0xff]; // purple

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Color of one sample point (u, v in 0..1), or null when outside the tile.
function shade(u, v, small) {
  // Rounded-square tile with a diagonal orange -> purple gradient.
  const r = 0.22;
  const qx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0), qy = Math.max(Math.abs(v - 0.5) - (0.5 - r), 0);
  if (Math.hypot(qx, qy) > r) return null;
  const t = (u + v) / 2;
  const bg = A.map((a, i) => a + (B[i] - a) * t);
  const W = [255, 255, 255];

  // AI sparkle: four-point star, top right.
  const sx = Math.abs(u - 0.75), sy = Math.abs(v - 0.25), sr = small ? 0.2 : 0.15;
  if (Math.sqrt(sx) + Math.sqrt(sy) < Math.sqrt(sr)) return W;

  // Football: a lens tilted 35 degrees, centered lower left.
  const a = (-35 * Math.PI) / 180, cx = 0.44, cy = 0.57;
  const dx = u - cx, dy = v - cy;
  const x = dx * Math.cos(a) + dy * Math.sin(a); // along the ball
  const y = -dx * Math.sin(a) + dy * Math.cos(a); // across the ball
  const R = 0.4136, d = 0.2036; // half-length 0.36, half-height 0.21
  if (Math.hypot(x, y - d) < R && Math.hypot(x, y + d) < R) {
    // Laces cut out of the ball, showing the tile color through.
    if (small) return W; // at 16px laces blur, so the ball is solid
    const lw = 0.022;
    if (Math.abs(y) < lw && Math.abs(x) < 0.15) return bg;
    for (const lx of [-0.1, -0.033, 0.033, 0.1]) if (Math.abs(x - lx) < lw && Math.abs(y) < 0.055) return bg;
    // End stripes.
    if (Math.abs(Math.abs(x) - 0.25) < 0.02) return bg;
    return W;
  }
  return bg;
}

function draw(size) {
  const SS = 6; // supersampling
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let acc = [0, 0, 0], n = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = shade((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size, size <= 16);
          if (!c) continue;
          acc = [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2]];
          n++;
        }
      }
      const i = (y * size + x) * 4;
      if (n) { out[i] = acc[0] / n; out[i + 1] = acc[1] / n; out[i + 2] = acc[2] / n; }
      out[i + 3] = (255 * n) / (SS * SS);
    }
  }
  return png(size, out);
}

fs.mkdirSync(new URL("../icons/", import.meta.url), { recursive: true });
for (const s of [16, 32, 48, 128]) {
  fs.writeFileSync(new URL(`../icons/icon${s}.png`, import.meta.url), draw(s));
  console.log(`icons/icon${s}.png`);
}
