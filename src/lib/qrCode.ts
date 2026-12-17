// Standards-compliant ISO/IEC 18004 Byte-mode QR Code matrix & SVG generator (Versions 1..10, ECC-L)

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeRsEcc(data: Uint8Array, eccCount: number): Uint8Array {
  const gen = buildRsGenerator(eccCount);
  const res = new Uint8Array(eccCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    for (let j = 0; j < eccCount - 1; j++) {
      res[j] = res[j + 1];
    }
    res[eccCount - 1] = 0;
    for (let j = 0; j < eccCount; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

interface QrVersionSpec {
  version: number;
  size: number;
  dataBytes: number;
  eccPerBlock: number;
  blocks: Array<{ count: number; dataCount: number }>;
  alignCenters: number[];
}

// ECC Level L capacity & block layout (Versions 1..10)
const QR_SPECS: QrVersionSpec[] = [
  { version: 1, size: 21, dataBytes: 19, eccPerBlock: 7, blocks: [{ count: 1, dataCount: 19 }], alignCenters: [] },
  { version: 2, size: 25, dataBytes: 34, eccPerBlock: 10, blocks: [{ count: 1, dataCount: 34 }], alignCenters: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, eccPerBlock: 15, blocks: [{ count: 1, dataCount: 55 }], alignCenters: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, eccPerBlock: 20, blocks: [{ count: 1, dataCount: 80 }], alignCenters: [6, 26] },
  { version: 5, size: 37, dataBytes: 108, eccPerBlock: 26, blocks: [{ count: 1, dataCount: 108 }], alignCenters: [6, 30] },
  { version: 6, size: 41, dataBytes: 136, eccPerBlock: 18, blocks: [{ count: 2, dataCount: 68 }], alignCenters: [6, 34] },
  { version: 7, size: 45, dataBytes: 156, eccPerBlock: 20, blocks: [{ count: 2, dataCount: 78 }], alignCenters: [6, 22, 38] },
  { version: 8, size: 49, dataBytes: 194, eccPerBlock: 24, blocks: [{ count: 2, dataCount: 97 }], alignCenters: [6, 24, 42] },
  {
    version: 9,
    size: 53,
    dataBytes: 232,
    eccPerBlock: 30,
    blocks: [{ count: 2, dataCount: 116 }],
    alignCenters: [6, 26, 46],
  },
  {
    version: 10,
    size: 57,
    dataBytes: 274,
    eccPerBlock: 18,
    blocks: [
      { count: 2, dataCount: 68 },
      { count: 2, dataCount: 69 },
    ],
    alignCenters: [6, 28, 50],
  },
];

function encodeBytePayload(bytes: Uint8Array, spec: QrVersionSpec): number[] {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode indicator 0100 (Byte), 8-bit count for versions 1..9, 16-bit for >=10
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const maxDataBits = spec.dataBytes * 8;
  const terminator = Math.min(4, maxDataBits - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    codewords.push(b);
  }

  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < spec.dataBytes) {
    codewords.push(pads[padIdx % 2]);
    padIdx++;
  }

  // Split blocks & interleave data + ECC
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const grp of spec.blocks) {
    for (let b = 0; b < grp.count; b++) {
      const slice = new Uint8Array(codewords.slice(offset, offset + grp.dataCount));
      offset += grp.dataCount;
      dataBlocks.push(slice);
      eccBlocks.push(computeRsEcc(slice, spec.eccPerBlock));
    }
  }

  const finalBytes: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) finalBytes.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const blk of eccBlocks) {
      if (i < blk.length) finalBytes.push(blk[i]);
    }
  }

  return finalBytes;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text.slice(0, 260));
  const spec =
    QR_SPECS.find((s) => {
      const headerBytes = s.version >= 10 ? 3 : 2;
      return bytes.length + headerBytes <= s.dataBytes;
    }) || QR_SPECS[QR_SPECS.length - 1];

  const trimmedBytes = bytes.slice(0, spec.dataBytes - 3);
  const codewords = encodeBytePayload(trimmedBytes, spec);
  const size = spec.size;

  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && c >= 0 && r < size && c < size) {
      modules[r][c] = dark;
      isFunc[r][c] = true;
    }
  };

  const drawFinder = (top: number, left: number) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const onOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
        const dark =
          onOuter &&
          (dy === 0 ||
            dy === 6 ||
            dx === 0 ||
            dx === 6 ||
            (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4));
        setFunc(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.alignCenters;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) {
        continue;
      }
      const cr = centers[i];
      const cc = centers[j];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dark = Math.max(Math.abs(dy), Math.abs(dx)) !== 1;
          setFunc(cr + dy, cc + dx, dark);
        }
      }
    }
  }

  // Reserve format + dark module
  setFunc(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }

  // Reserve version info for version >= 7
  if (spec.version >= 7) {
    let rem = spec.version;
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const verBits = (spec.version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((verBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data bits zig-zag
  const streamBits: number[] = [];
  for (const byte of codewords) {
    for (let b = 7; b >= 0; b--) streamBits.push((byte >>> b) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunc[r][c]) {
          modules[r][c] = bitIdx < streamBits.length ? streamBits[bitIdx] === 1 : false;
          bitIdx++;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate mask 0 (clean even checkerboard (r + c) % 2 == 0 -> format ECC-L bits 0x77c4)
  // Using mask 0 (or pick lowest penalty across 0..7)
  const drawFormat = (mask: number) => {
    const data = (0b01 << 3) | mask; // ECC-L = 01
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const formatBits = ((data << 10) | rem) ^ 0x5412;

    for (let i = 0; i <= 5; i++) setFunc(8, i, ((formatBits >>> i) & 1) === 1);
    setFunc(8, 7, ((formatBits >>> 6) & 1) === 1);
    setFunc(8, 8, ((formatBits >>> 7) & 1) === 1);
    setFunc(7, 8, ((formatBits >>> 8) & 1) === 1);
    for (let i = 9; i < 15; i++) setFunc(14 - i, 8, ((formatBits >>> i) & 1) === 1);

    for (let i = 0; i < 8; i++) setFunc(size - 1 - i, 8, ((formatBits >>> i) & 1) === 1);
    for (let i = 8; i < 15; i++) setFunc(8, size - 15 + i, ((formatBits >>> i) & 1) === 1);
    setFunc(size - 8, 8, true);
  };

  let bestMask = 0;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const cond = (r: number, c: number) => {
      switch (m) {
        case 0:
          return (r + c) % 2 === 0;
        case 1:
          return r % 2 === 0;
        case 2:
          return c % 3 === 0;
        case 3:
          return (r + c) % 3 === 0;
        case 4:
          return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5:
          return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6:
          return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        default:
          return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      }
    };

    let penalty = 0;
    for (let r = 0; r < size; r++) {
      let run = 0;
      let prev = false;
      for (let c = 0; c < size; c++) {
        const cur = modules[r][c] !== (!isFunc[r][c] && cond(r, c));
        if (c > 0 && cur === prev) run++;
        else run = 1;
        if (run === 5) penalty += 3;
        else if (run > 5) penalty += 1;
        prev = cur;
      }
    }
    if (penalty < bestScore) {
      bestScore = penalty;
      bestMask = m;
    }
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunc[r][c]) {
        const flip =
          bestMask === 0
            ? (r + c) % 2 === 0
            : bestMask === 1
              ? r % 2 === 0
              : bestMask === 2
                ? c % 3 === 0
                : bestMask === 3
                  ? (r + c) % 3 === 0
                  : bestMask === 4
                    ? (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
                    : bestMask === 5
                      ? ((r * c) % 2) + ((r * c) % 3) === 0
                      : bestMask === 6
                        ? (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
                        : (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        if (flip) modules[r][c] = !modules[r][c];
      }
    }
  }
  drawFormat(bestMask);
  return modules;
}

export function renderQrSvg(text: string, pxSize = 180): string {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const quiet = 2;
  const total = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        d += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pxSize}" height="${pxSize}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${d}" fill="#0b0d12"/></svg>`;
}
