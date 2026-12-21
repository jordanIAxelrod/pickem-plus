// Draws the extension icon (gradient tile + check mark) and writes PNGs.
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

// Distance from point to segment.
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function draw(size) {
  const SS = 4; // supersampling
  const out = Buffer.alloc(size * size * 4);
  const r = 0.22; // corner radius (fraction)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let acc = [0, 0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (x + (sx + 0.5) / SS) / size, v = (y + (sy + 0.5) / SS) / size;
          // rounded square
          const qx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0), qy = Math.max(Math.abs(v - 0.5) - (0.5 - r), 0);
          if (Math.hypot(qx, qy) > r) continue;
          const t = (u + v) / 2;
          let c = A.map((a, i) => a + (B[i] - a) * t);
          // check mark
          const d = Math.min(segDist(u, v, 0.27, 0.53, 0.43, 0.69), segDist(u, v, 0.43, 0.69, 0.74, 0.33));
          if (d < 0.065) c = [255, 255, 255];
          acc = [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2], acc[3] + 255];
        }
      }
      const n = SS * SS, a = acc[3] / n;
      const i = (y * size + x) * 4;
      const cov = acc[3] / 255 || 1;
      out[i] = acc[0] / cov; out[i + 1] = acc[1] / cov; out[i + 2] = acc[2] / cov; out[i + 3] = a;
    }
  }
  return png(size, out);
}

fs.mkdirSync(new URL("../icons/", import.meta.url), { recursive: true });
for (const s of [16, 32, 48, 128]) {
  fs.writeFileSync(new URL(`../icons/icon${s}.png`, import.meta.url), draw(s));
  console.log(`icons/icon${s}.png`);
}
