// Draw the app icons and write them as PNG files (no image libraries needed).
// Usage: npm run icons
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), out.length - 4);
  return out;
}

function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 3 + 1)); // each row starts with filter byte 0
  const samples = 3;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sum = [0, 0, 0];
      for (let i = 0; i < samples * samples; i += 1) {
        const u = (x + ((i % samples) + 0.5) / samples) / size;
        const v = (y + (Math.floor(i / samples) + 0.5) / samples) / size;
        pixel(u, v).forEach((value, c) => (sum[c] += value));
      }
      const at = y * (size * 3 + 1) + 1 + x * 3;
      for (let c = 0; c < 3; c += 1) raw[at + c] = Math.round(sum[c] / (samples * samples));
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);

/** A breath ring around a soft orb. Content stays inside the maskable safe zone. */
function artwork(u, v) {
  const dx = u - 0.5;
  const dy = v - 0.5;
  const r = Math.hypot(dx, dy);
  let colour = mix([14, 55, 82], [2, 11, 18], v);
  if (r < 0.2) colour = mix([63, 214, 196], colour, (r / 0.2) ** 2 * 0.85);

  const radius = 0.29;
  const half = 0.032;
  const turn = (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1; // 0 at the top, clockwise
  const filled = 0.75;
  const cap = (t) =>
    Math.hypot(dx - radius * Math.sin(2 * Math.PI * t), dy + radius * Math.cos(2 * Math.PI * t)) < half;
  if (Math.abs(r - radius) < half) colour = [22, 66, 94];
  if ((Math.abs(r - radius) < half && turn <= filled) || cap(0) || cap(filled)) colour = [56, 198, 217];
  return colour;
}

const folder = new URL('../icons/', import.meta.url);
mkdirSync(folder, { recursive: true });
for (const size of [180, 192, 512]) {
  writeFileSync(new URL(`icon-${size}.png`, folder), png(size, artwork));
  console.log(`icons/icon-${size}.png`);
}
