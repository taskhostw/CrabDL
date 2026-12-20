import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iconsDir = path.resolve(__dirname, "../icons");
fs.mkdirSync(iconsDir, { recursive: true });

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Rounded-square violet/magenta gradient badge with a crisp white download arrow & vinyl arc.
 */
function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size;
  const rCorner = s * 0.24;

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      // Normalized coords [-1, 1]
      const nx = ((x + 0.5) / s) * 2 - 1;
      const ny = ((y + 0.5) / s) * 2 - 1;

      // Signed distance to rounded box
      const bx = Math.abs(x + 0.5 - s / 2) - (s / 2 - rCorner - 0.5);
      const by = Math.abs(y + 0.5 - s / 2) - (s / 2 - rCorner - 0.5);
      const distBox =
        Math.hypot(Math.max(bx, 0), Math.max(by, 0)) +
        Math.min(Math.max(bx, by), 0) -
        rCorner;

      const bgAlpha = 1 - smoothstep(-0.7, 0.7, distBox);
      if (bgAlpha <= 0.001) continue;

      // Clean studio cobalt slate gradient: #1d4ed8 -> #2563eb -> #3b82f6
      const t = clamp((nx + ny + 2) / 4, 0, 1);
      let r = 29 + (59 - 29) * t;
      let g = 78 + (130 - 78) * t;
      let b = 216 + (246 - 216) * t;

      // Subtle inner specular glow at top-left
      const glow = Math.exp(-((nx + 0.45) ** 2 + (ny + 0.55) ** 2) * 2.2) * 0.25;
      r = clamp(r + 255 * glow, 0, 255);
      g = clamp(g + 255 * glow, 0, 255);
      b = clamp(b + 255 * glow, 0, 255);

      // Subtle vinyl ring outline
      const rad = Math.hypot(nx, ny);
      const ringDist = Math.abs(rad - 0.7);
      const ringAlpha = (1 - smoothstep(0.03, 0.07, ringDist)) * 0.22;

      // Bold white download arrow glyph
      let glyphAlpha = 0;

      // Vertical shaft
      if (Math.abs(nx) < 0.13 && ny > -0.46 && ny < 0.16) {
        const sx = 1 - smoothstep(0.09, 0.13, Math.abs(nx));
        const sy =
          smoothstep(-0.46, -0.41, ny) * (1 - smoothstep(0.12, 0.16, ny));
        glyphAlpha = Math.max(glyphAlpha, sx * sy);
      }

      // Arrow chevron head pointing down (apex at y = 0.34, wings at y = -0.02, |x| = 0.38)
      if (ny >= -0.05 && ny <= 0.38) {
        const wingWidth = Math.max(0, (0.35 - ny) * 1.05);
        if (Math.abs(nx) <= wingWidth + 0.05) {
          const edge = 1 - smoothstep(wingWidth - 0.04, wingWidth + 0.04, Math.abs(nx));
          const topCut = smoothstep(-0.04, 0.02, ny);
          glyphAlpha = Math.max(glyphAlpha, edge * topCut);
        }
      }

      // Bottom tray bar
      if (Math.abs(nx) < 0.44 && ny > 0.42 && ny < 0.57) {
        const tx = 1 - smoothstep(0.39, 0.44, Math.abs(nx));
        const ty =
          smoothstep(0.42, 0.46, ny) * (1 - smoothstep(0.53, 0.57, ny));
        glyphAlpha = Math.max(glyphAlpha, tx * ty);
      }

      const overlay = clamp(glyphAlpha + ringAlpha, 0, 1);
      const finalR = Math.round(r * (1 - overlay) + 255 * overlay);
      const finalG = Math.round(g * (1 - overlay) + 255 * overlay);
      const finalB = Math.round(b * (1 - overlay) + 255 * overlay);
      const finalA = Math.round(bgAlpha * 255);

      const idx = (y * s + x) * 4;
      buf[idx] = finalR;
      buf[idx + 1] = finalG;
      buf[idx + 2] = finalB;
      buf[idx + 3] = finalA;
    }
  }

  return encodePng(s, s, buf);
}

for (const size of [16, 32, 48, 128]) {
  const png = renderIcon(size);
  const outPath = path.join(iconsDir, `icon${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${png.length} bytes)`);
}
