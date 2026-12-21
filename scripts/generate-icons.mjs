import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

/** @param {Buffer} buf */
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] ?? 0;
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * @param {string} type
 * @param {Buffer} data
 */
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * @param {number} width
 * @param {number} height
 * @param {Buffer} rgba
 */
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** @param {number} size */
function drawIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x + 0.5;
      const ny = y + 0.5;
      const idx = (y * size + x) * 4;

      const cx = Math.max(radius, Math.min(size - radius, nx));
      const cy = Math.max(radius, Math.min(size - radius, ny));
      const dist = Math.hypot(nx - cx, ny - cy);

      if (dist > radius) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      // Crisp graphite (#18181B) base
      let r = 24;
      let g = 24;
      let b = 27;

      if (dist > radius - Math.max(1, size * 0.04)) {
        r = 39;
        g = 39;
        b = 42;
      }

      const ux = nx / size;
      const uy = ny / size;

      const inShieldTop = ux >= 0.28 && ux <= 0.72 && uy >= 0.24 && uy <= 0.52;
      const shieldBottomHalfWidth = 0.22 * Math.max(0, 1 - (uy - 0.52) / 0.26);
      const inShieldBottom =
        uy > 0.52 && uy <= 0.78 && Math.abs(ux - 0.5) <= shieldBottomHalfWidth;

      if (inShieldTop || inShieldBottom) {
        const innerTop = ux >= 0.36 && ux <= 0.64 && uy >= 0.32 && uy <= 0.51;
        const innerBottomHalf = 0.14 * Math.max(0, 1 - (uy - 0.51) / 0.19);
        const innerBottom =
          uy > 0.51 && uy <= 0.70 && Math.abs(ux - 0.5) <= innerBottomHalf;

        const isCenterBar =
          Math.abs(ux - 0.5) <= 0.04 && uy >= 0.37 && uy <= 0.63;

        if (!(innerTop || innerBottom) || isCenterBar) {
          r = 255;
          g = 255;
          b = 255;
        }
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }

  return encodePng(size, size, buf);
}

const iconDir = resolve(process.cwd(), 'public', 'icon');
mkdirSync(iconDir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const png = drawIcon(size);
  writeFileSync(resolve(iconDir, `${size}.png`), png);
  console.log(`Generated icon ${size}x${size}`);
}
