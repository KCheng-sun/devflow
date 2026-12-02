// 生成 src/icons/devflow.ico（蓝底白点，与 src/main/tray.ts 运行时生成的托盘/弹窗图标同一设计）
// 用法：node scripts/make-icons.mjs（产物提交进仓库，打包配置引用）
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function makePng(size) {
  const dot = Math.max(2, Math.round(size / 4));
  const start = Math.round((size - dot) / 2);
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4);
    for (let x = 0; x < size; x++) {
      const inDot = x >= start && x <= start + dot - 1 && y >= start && y <= start + dot - 1;
      const o = row + 1 + x * 4;
      raw[o] = inDot ? 255 : 37; // #2563eb
      raw[o + 1] = inDot ? 255 : 99;
      raw[o + 2] = inDot ? 255 : 235;
      raw[o + 3] = 255;
    }
  }
  const crcTable = [...Array(256)].map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const t = Buffer.from(type);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const SIZES = [16, 32, 48, 256];
const pngs = SIZES.map(makePng);

// ICO 容器：ICONDIR + ICONDIRENTRY×N + PNG 数据（Vista+ 支持 PNG 条目）
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(SIZES.length, 4);
const entries = Buffer.alloc(16 * SIZES.length);
let offset = 6 + 16 * SIZES.length;
SIZES.forEach((size, i) => {
  const e = i * 16;
  entries.writeUInt8(size >= 256 ? 0 : size, e);
  entries.writeUInt8(size >= 256 ? 0 : size, e + 1);
  entries.writeUInt8(0, e + 2); // palette
  entries.writeUInt8(0, e + 3);
  entries.writeUInt16LE(1, e + 4); // planes
  entries.writeUInt16LE(32, e + 6); // bpp
  entries.writeUInt32LE(pngs[i].length, e + 8);
  entries.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
mkdirSync('src/icons', { recursive: true });
writeFileSync('src/icons/devflow.ico', Buffer.concat([header, entries, ...pngs]));
console.log('written src/icons/devflow.ico');
