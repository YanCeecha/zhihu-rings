/**
 * 生成鸿蒙应用图标：暗底 + 金色年轮同心环。
 * 零依赖：PNG 编码用内置 zlib（IHDR/IDAT/IEND 手写）。
 */
const zlib = require("node:zlib");
const fs = require("node:fs");

const SIZE = 512;
const pixels = Buffer.alloc(SIZE * SIZE * 4);

function blend(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  const srcA = a / 255;
  const dstA = pixels[i + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA === 0) return;
  pixels[i] = Math.round((r * srcA + pixels[i] * dstA * (1 - srcA)) / outA);
  pixels[i + 1] = Math.round((g * srcA + pixels[i + 1] * dstA * (1 - srcA)) / outA);
  pixels[i + 2] = Math.round((b * srcA + pixels[i + 2] * dstA * (1 - srcA)) / outA);
  pixels[i + 3] = Math.round(outA * 255);
}

const CX = SIZE / 2, CY = SIZE / 2;

// 背景：径向暗底（中心略亮的深炭色）
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const dx = x - CX, dy = y - CY;
    const d = Math.sqrt(dx * dx + dy * dy);
    const t = Math.min(1, d / (SIZE * 0.75));
    const r = Math.round(25 + (7 - 25) * t);
    const g = Math.round(19 + (8 - 19) * t);
    const b = Math.round(8 + (16 - 8) * t);
    blend(x, y, r, g, b, 255);
  }
}

// 年轮环：由内到外交替的琥珀 / 青 / 锈红弧段，宽度渐薄，模拟树轮
const RINGS = [
  { radius: 46, width: 10, color: [232, 176, 75], alpha: 255 },   // 中心环 · 琥珀
  { radius: 74, width: 14, color: [185, 91, 66], alpha: 235 },    // 锈红
  { radius: 104, width: 12, color: [92, 138, 152], alpha: 235 },  // 青
  { radius: 132, width: 10, color: [217, 162, 76], alpha: 225 },
  { radius: 158, width: 8, color: [185, 91, 66], alpha: 215 },
  { radius: 182, width: 7, color: [92, 138, 152], alpha: 205 },
  { radius: 204, width: 6, color: [217, 162, 76], alpha: 195 },
  { radius: 224, width: 5, color: [185, 91, 66], alpha: 180 },
  { radius: 242, width: 4, color: [92, 138, 152], alpha: 165 },
];
for (const ring of RINGS) {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x - CX, dy = y - CY;
      const d = Math.sqrt(dx * dx + dy * dy);
      const half = ring.width / 2;
      if (d > ring.radius - half && d < ring.radius + half) {
        blend(x, y, ring.color[0], ring.color[1], ring.color[2], ring.alpha);
      }
    }
  }
}

// 中心实心圆（琥珀）
const coreR = 30;
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const dx = x - CX, dy = y - CY;
    if (dx * dx + dy * dy < coreR * coreR) {
      blend(x, y, 232, 176, 75, 255);
    }
  }
}

// PNG 编码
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
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

// 每行前置 filter byte 0
const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0;
  pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const out = process.argv[2];
fs.writeFileSync(out, png);
console.log(`icon written: ${out} (${png.length} bytes, ${SIZE}x${SIZE})`);
