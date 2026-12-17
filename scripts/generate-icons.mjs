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
  ihdr[8] = 8;
  ihdr[9] = 6;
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

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(pngBuf) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 2;
  const idatParts = [];

  while (offset + 8 <= pngBuf.length) {
    const length = pngBuf.readUInt32BE(offset);
    const type = pngBuf.slice(offset + 4, offset + 8).toString('ascii');
    const data = pngBuf.slice(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const stride = width * bpp;
  const recon = Buffer.alloc(width * height * bpp);

  for (let y = 0; y < height; y++) {
    const filterType = raw[y * (stride + 1)];
    const srcRow = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const dstOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = srcRow[x];
      const a = x >= bpp ? recon[dstOff + x - bpp] : 0;
      const b = y > 0 ? recon[dstOff - stride + x] : 0;
      const c = y > 0 && x >= bpp ? recon[dstOff - stride + x - bpp] : 0;
      let out = val;
      if (filterType === 1) out = (val + a) & 0xff;
      else if (filterType === 2) out = (val + b) & 0xff;
      else if (filterType === 3) out = (val + ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) out = (val + paeth(a, b, c)) & 0xff;
      recon[dstOff + x] = out;
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (bpp === 4) {
      rgba[i * 4] = recon[i * 4];
      rgba[i * 4 + 1] = recon[i * 4 + 1];
      rgba[i * 4 + 2] = recon[i * 4 + 2];
      rgba[i * 4 + 3] = recon[i * 4 + 3];
    } else {
      rgba[i * 4] = recon[i * 3];
      rgba[i * 4 + 1] = recon[i * 3 + 1];
      rgba[i * 4 + 2] = recon[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    }
  }
  return { width, height, rgba };
}

function sampleAreaRgba(src, sx0, sy0, sx1, sy1) {
  const x0 = Math.max(0, Math.floor(sx0));
  const y0 = Math.max(0, Math.floor(sy0));
  const x1 = Math.min(src.width - 1, Math.floor(sx1));
  const y1 = Math.min(src.height - 1, Math.floor(sy1));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sa = 0;
  let wtSum = 0;

  for (let y = y0; y <= y1; y++) {
    const wy = y0 === y1 ? 1 : y === y0 ? y + 1 - sy0 : y === y1 ? sy1 - y : 1;
    for (let x = x0; x <= x1; x++) {
      const wx = x0 === x1 ? 1 : x === x0 ? x + 1 - sx0 : x === x1 ? sx1 - x : 1;
      const w = Math.max(0.001, wx) * Math.max(0.001, wy);
      const i = (y * src.width + x) * 4;
      sr += src.rgba[i] * w;
      sg += src.rgba[i + 1] * w;
      sb += src.rgba[i + 2] * w;
      sa += src.rgba[i + 3] * w;
      wtSum += w;
    }
  }
  return [
    Math.round(sr / wtSum),
    Math.round(sg / wtSum),
    Math.round(sb / wtSum),
    Math.round(sa / wtSum),
  ];
}

function roundedSquircleAlpha(nx, ny, size, radiusFrac = 0.215) {
  const half = size * 0.5;
  const r = size * radiusFrac;
  const dx = Math.abs(nx - half) - (half - r);
  const dy = Math.abs(ny - half) - (half - r);
  if (dx <= 0 || dy <= 0) return 1;
  const dist = Math.hypot(dx, dy);
  if (dist <= r - 0.8) return 1;
  if (dist >= r + 0.8) return 0;
  return Math.max(0, Math.min(1, (r + 0.8 - dist) / 1.6));
}

function renderBrandIcon(
  master,
  width,
  height,
  {
    bgRgb = [5, 8, 13],
    transparentBg = false,
    circleMask = false,
    squircleMask = false,
    logoScale = 1.0,
  } = {}
) {
  const out = Buffer.alloc(width * height * 4);
  const logoSize = Math.min(width, height) * logoScale;
  const offX = (width - logoSize) / 2;
  const offY = (height - logoSize) / 2;
  const cx = width / 2;
  const cy = height / 2;
  const circleRadius = Math.min(width, height) * 0.485;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const di = (y * width + x) * 4;
      const nx = x + 0.5;
      const ny = y + 0.5;

      if (circleMask) {
        const d = Math.hypot(nx - cx, ny - cy);
        if (d > circleRadius + 0.8) {
          continue;
        }
      }

      const lx = nx - offX;
      const ly = ny - offY;
      let r = bgRgb[0];
      let g = bgRgb[1];
      let b = bgRgb[2];
      let a = transparentBg ? 0 : 255;

      if (lx >= 0 && lx < logoSize && ly >= 0 && ly < logoSize) {
        const sx0 = (lx - 0.5) * (master.width / logoSize);
        const sy0 = (ly - 0.5) * (master.height / logoSize);
        const sx1 = (lx + 0.5) * (master.width / logoSize);
        const sy1 = (ly + 0.5) * (master.height / logoSize);
        const [sr, sg, sb, sa] = sampleAreaRgba(master, sx0, sy0, sx1, sy1);

        let edgeMask = sa / 255;
        if (squircleMask) {
          edgeMask *= roundedSquircleAlpha(lx, ly, logoSize, 0.21);
        }

        if (transparentBg) {
          r = sr;
          g = sg;
          b = sb;
          a = Math.round(255 * edgeMask);
        } else {
          r = Math.round(bgRgb[0] * (1 - edgeMask) + sr * edgeMask);
          g = Math.round(bgRgb[1] * (1 - edgeMask) + sg * edgeMask);
          b = Math.round(bgRgb[2] * (1 - edgeMask) + sb * edgeMask);
          a = 255;
        }
      }

      if (circleMask) {
        const d = Math.hypot(nx - cx, ny - cy);
        if (d > circleRadius - 0.8) {
          const cov = Math.max(0, Math.min(1, (circleRadius + 0.8 - d) / 1.6));
          a = Math.round(a * cov);
        }
      }

      out[di] = r;
      out[di + 1] = g;
      out[di + 2] = b;
      out[di + 3] = a;
    }
  }
  return encodePng(width, height, out);
}

async function writeIfDirExists(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, data);
}

async function main() {
  const brandPngPath = path.join(root, 'scripts/brand-logo.png');
  const master = decodePng(await fs.readFile(brandPngPath));

  // Web & Header Brand Assets
  await writeIfDirExists(
    path.join(root, 'public/favicon.png'),
    renderBrandIcon(master, 64, 64, { transparentBg: true, squircleMask: true, logoScale: 1.0 })
  );
  await writeIfDirExists(
    path.join(root, 'public/logo.png'),
    renderBrandIcon(master, 256, 256, { transparentBg: true, squircleMask: true, logoScale: 1.0 })
  );
  await writeIfDirExists(
    path.join(root, 'public/icon-192.png'),
    renderBrandIcon(master, 192, 192, { transparentBg: true, squircleMask: true, logoScale: 1.0 })
  );
  await writeIfDirExists(
    path.join(root, 'public/icon-512.png'),
    renderBrandIcon(master, 512, 512, { transparentBg: true, squircleMask: true, logoScale: 1.0 })
  );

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
      await writeIfDirExists(
        path.join(dir, 'ic_launcher.png'),
        renderBrandIcon(master, legacySize, legacySize, { squircleMask: true, logoScale: 0.94 })
      );
      await writeIfDirExists(
        path.join(dir, 'ic_launcher_round.png'),
        renderBrandIcon(master, legacySize, legacySize, { circleMask: true, logoScale: 0.96 })
      );
      await writeIfDirExists(
        path.join(dir, 'ic_launcher_foreground.png'),
        renderBrandIcon(master, adaptiveSize, adaptiveSize, {
          transparentBg: true,
          squircleMask: true,
          logoScale: 0.66,
        })
      );
    }

    const splashTargets = [
      ['drawable/splash.png', 480, 320],
      ['drawable-land-mdpi/splash.png', 480, 320],
      ['drawable-land-hdpi/splash.png', 800, 480],
      ['drawable-land-xhdpi/splash.png', 1280, 720],
      ['drawable-land-xxhdpi/splash.png', 1600, 960],
      ['drawable-land-xxxhdpi/splash.png', 1920, 1280],
      ['drawable-port-mdpi/splash.png', 320, 480],
      ['drawable-port-hdpi/splash.png', 480, 800],
      ['drawable-port-xhdpi/splash.png', 720, 1280],
      ['drawable-port-xxhdpi/splash.png', 960, 1600],
      ['drawable-port-xxxhdpi/splash.png', 1280, 1920],
    ];
    for (const [rel, sw, sh] of splashTargets) {
      await writeIfDirExists(
        path.join(androidResDir, rel),
        renderBrandIcon(master, sw, sh, {
          bgRgb: [5, 8, 13],
          transparentBg: false,
          squircleMask: true,
          logoScale: 0.42,
        })
      );
    }

    await writeIfDirExists(
      path.join(androidResDir, 'values/ic_launcher_background.xml'),
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#05080D</color>\n</resources>\n`
    );
    console.log('Generated Clone X Pro brand web icons, Android mipmaps, and splash screens.');
  } catch {
    console.log('Generated public brand icons (android/ not added yet).');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
