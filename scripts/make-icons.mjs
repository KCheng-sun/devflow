// 从 src/icons/devflow.svg 生成：
//  1) src/icons/devflow.ico  —— exe/快捷方式/Alt-Tab 图标（16/32/48 用 BMP 条目，256 用 PNG 条目）
//  2) src/main/icon-data.ts  —— 256px PNG 的 base64，主进程运行时用（托盘/弹窗），不依赖文件路径
// 用法：npm run icons
import sharp from 'sharp';
import { writeFileSync } from 'node:fs';

const svg = 'src/icons/devflow.svg';
const sizes = [16, 32, 48, 256];

async function rgba(size) {
  return sharp(svg)
    .resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

// ICO BMP 条目：BITMAPINFOHEADER + 自底向上 BGRA + 全零 AND 掩码
function bmpEntry(size, rgbaTopDown) {
  const w = size;
  const h = size;
  const rowMask = Math.ceil(w / 32) * 4;
  const bmp = Buffer.alloc(40 + h * (w * 4 + rowMask));
  bmp.writeUInt32LE(40, 0); // biSize
  bmp.writeInt32LE(w, 4);
  bmp.writeInt32LE(h * 2, 8); // XOR + AND 双倍高
  bmp.writeUInt16LE(1, 12); // planes
  bmp.writeUInt16LE(32, 14); // bpp
  for (let y = 0; y < h; y++) {
    const src = (h - 1 - y) * w * 4; // 自底向上
    for (let x = 0; x < w; x++) {
      const s = src + x * 4;
      const d = 40 + (y * w + x) * 4;
      bmp[d] = rgbaTopDown[s + 2]; // B
      bmp[d + 1] = rgbaTopDown[s + 1]; // G
      bmp[d + 2] = rgbaTopDown[s]; // R
      bmp[d + 3] = rgbaTopDown[s + 3]; // A
    }
  }
  return bmp;
}

const png256 = await sharp(svg)
  .resize(256, 256, {
    fit: 'contain',
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  })
  .png()
  .toBuffer();

const images = [];
for (const s of [16, 32, 48]) images.push(bmpEntry(s, await rgba(s)));
images.push(png256); // 256 用 PNG 条目（Vista+ 支持）

const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(images.length, 4);
const entries = Buffer.alloc(16 * images.length);
let offset = 6 + 16 * images.length;
images.forEach((buf, i) => {
  const e = i * 16;
  const size = sizes[i];
  entries.writeUInt8(size >= 256 ? 0 : size, e);
  entries.writeUInt8(size >= 256 ? 0 : size, e + 1);
  entries.writeUInt16LE(1, e + 4);
  entries.writeUInt16LE(32, e + 6);
  entries.writeUInt32LE(buf.length, e + 8);
  entries.writeUInt32LE(offset, e + 12);
  offset += buf.length;
});
writeFileSync(
  'src/icons/devflow.ico',
  Buffer.concat([header, entries, ...images]),
);

writeFileSync(
  'src/main/icon-data.ts',
  `// 自动生成（scripts/make-icons.mjs）：256px 应用图标 PNG，base64 内嵌，运行时零路径依赖\nexport const ICON_PNG_B64 = '${png256.toString('base64')}';\n`,
);
console.log('written devflow.ico + icon-data.ts');
