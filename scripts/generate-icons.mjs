import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function renderIconBuffer(size, { transparentBg = false, circleMask = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const pad = size * 0.25;
  const stroke = size * 0.068;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = x + 0.5;
      const ny = y + 0.5;

      // Circular mask check for ic_launcher_round
      const distCenter = Math.hypot(nx - cx, ny - cy);
      if (circleMask && distCenter > size * 0.48) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
        continue;
      }

      // Base background: obsidian #0D0D12 with subtle radial indigo glow
      let r = 13;
      let g = 13;
      let b = 18;
      let a = transparentBg ? 0 : 255;

      if (!transparentBg) {
        const glow = Math.max(0, 1 - distCenter / (size * 0.65));
        r = Math.round(13 + glow * 16);
        g = Math.round(13 + glow * 20);
        b = Math.round(18 + glow * 42);
      }

      // Left chevron + Right chevron forming sleek split-prism X
      const d1 = distToSegment(nx, ny, pad, pad, cx - size * 0.03, cy);
      const d2 = distToSegment(nx, ny, cx - size * 0.03, cy, pad, size - pad);
      const d3 = distToSegment(nx, ny, size - pad, pad, cx + size * 0.03, cy);
      const d4 = distToSegment(nx, ny, cx + size * 0.03, cy, size - pad, size - pad);
      const strokeDist = Math.min(d1, d2, d3, d4);

      const dotDist = Math.hypot(nx - cx, ny - cy);
      const dotRadius = size * 0.055;

      const t = (nx + ny) / (2 * size);
      const gradR = Math.round(56 + (129 - 56) * t);
      const gradG = Math.round(189 + (140 - 189) * t);
      const gradB = Math.round(248 + (248 - 248) * t);

      if (strokeDist < stroke + 1.2) {
        const cov = Math.max(0, Math.min(1, (stroke + 0.8 - strokeDist) / 1.8));
        r = Math.round(r * (1 - cov) + gradR * cov);
        g = Math.round(g * (1 - cov) + gradG * cov);
        b = Math.round(b * (1 - cov) + gradB * cov);
        a = transparentBg ? Math.round(255 * cov) : 255;
      }

      if (dotDist < dotRadius + 1.2) {
        const cov = Math.max(0, Math.min(1, (dotRadius + 0.8 - dotDist) / 1.8));
        r = Math.round(r * (1 - cov) + 235 * cov);
        g = Math.round(g * (1 - cov) + 245 * cov);
        b = Math.round(b * (1 - cov) + 255 * cov);
        a = transparentBg ? Math.max(a, Math.round(255 * cov)) : 255;
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }
  return encodePng(size, size, buf);
}

async function writeIfDirExists(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, data);
}

async function main() {
  await writeIfDirExists(path.join(root, 'public/icon-192.png'), renderIconBuffer(192));
  await writeIfDirExists(path.join(root, 'public/icon-512.png'), renderIconBuffer(512));

  const androidResDir = path.join(root, 'android/app/src/main/res');
  try {
    await fs.access(androidResDir);
    const densities = [
      ['mdpi', 48, 108],
      ['hdpi', 72, 162],
      ['xhdpi', 96, 216],
      ['xxhdpi', 144, 324],
      ['xxxhdpi', 192, 432],
    ];
    for (const [name, legacySize, adaptiveSize] of densities) {
      const dir = path.join(androidResDir, `mipmap-${name}`);
      await writeIfDirExists(path.join(dir, 'ic_launcher.png'), renderIconBuffer(legacySize));
      await writeIfDirExists(
        path.join(dir, 'ic_launcher_round.png'),
        renderIconBuffer(legacySize, { circleMask: true })
      );
      await writeIfDirExists(
        path.join(dir, 'ic_launcher_foreground.png'),
        renderIconBuffer(adaptiveSize, { transparentBg: true })
      );
    }
    await writeIfDirExists(
      path.join(androidResDir, 'values/ic_launcher_background.xml'),
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0D0D12</color>\n</resources>\n`
    );
    console.log('Generated web & Android mipmap icons for Clone X Pro.');
  } catch {
    console.log('Generated public/icon-192.png and public/icon-512.png (android/ not added yet).');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
