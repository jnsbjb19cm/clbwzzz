/**
 * 2026-11-16 海底神殿（海洋神殿）野外冒险 BOSS 选择页素材处理。
 *
 * 输入：resources/xinsucai/
 *   - 海底神殿BOSS图背景.png（带 EXIF 旋转标记；sharp 读取时按标记还原成正确横版 1672x941）
 *   - 鲨鱼战士/龙虾战士/蓝贝贝/龟老师/人鱼公主琴音.png（白底立绘）
 * 输出（只影响野外冒险页面，不影响战斗内地图）：
 *   - assets/adventure-reset/temple-boss-bg.webp（1672x941 场景背景）
 *   - assets/adventure-reset/temple/boss_{shark,lobster,bluebaby,turtle,princess}.webp（去白底、裁边）
 *
 * 用法： node scripts/prepare-temple-assets-20261116.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'resources/xinsucai');
const PUBLIC = path.join(ROOT, 'assets');

const BOSS_ART = [
  ['鲨鱼战士.png', 'boss_shark.webp'],
  ['龙虾战士.png', 'boss_lobster.webp'],
  ['蓝贝贝.png', 'boss_bluebaby.webp'],
  ['龟老师.png', 'boss_turtle.webp'],
  ['人鱼公主琴音.png', 'boss_princess.webp'],
];

/** 从四边泛洪去掉与外边缘连通的白底；被角色轮廓包住的白（牙齿/眼白）会保留。 */
async function removeWhiteBackground(input, output) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const nearWhite = (offset) => {
    const alpha = data[offset + 3];
    if (alpha === 0) return true;
    return data[offset] >= 240 && data[offset + 1] >= 240 && data[offset + 2] >= 240;
  };
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (visited[index]) return;
    if (!nearWhite(index * channels)) return;
    visited[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x += 1) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y += 1) { push(0, y); push(width - 1, y); }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    const y = (index - x) / width;
    push(x - 1, y); push(x + 1, y); push(x, y - 1); push(x, y + 1);
  }
  let removed = 0;
  for (let index = 0; index < width * height; index += 1) {
    if (!visited[index]) continue;
    const offset = index * channels;
    data[offset + 3] = 0;
    removed += 1;
  }
  const rgba = await sharp(data, { raw: { width, height, channels } }).webp({ quality: 90 }).toBuffer();
  const trimmed = await sharp(rgba).trim({ threshold: 1 }).webp({ quality: 90 }).toBuffer();
  await fs.promises.mkdir(path.dirname(output), { recursive: true });
  await fs.promises.writeFile(output, trimmed);
  const meta = await sharp(trimmed).metadata();
  console.log(`  ${path.relative(ROOT, output)}  ${meta.width}x${meta.height}  ${Math.round(trimmed.length / 1024)}KB  (去白底像素 ${removed})`);
}

async function main() {
  console.log('① 野外冒险·海底神殿 场景背景（保持原图方向，不做旋转）');
  const bgSrc = path.join(SRC, '海底神殿BOSS图背景.png');
  const bgOut = path.join(PUBLIC, 'adventure-reset/temple-boss-bg.webp');
  await sharp(bgSrc).resize({ width: 1672, height: 941, fit: 'fill' })
    .webp({ quality: 84 }).toFile(bgOut);
  const bgMeta = await sharp(bgOut).metadata();
  console.log(`  ${path.relative(ROOT, bgOut)}  ${bgMeta.width}x${bgMeta.height}  ${Math.round(fs.statSync(bgOut).size / 1024)}KB`);

  console.log('② 海底神殿 BOSS 立绘（去白底 + 裁边）');
  for (const [source, target] of BOSS_ART) {
    await removeWhiteBackground(path.join(SRC, source), path.join(PUBLIC, 'adventure-reset/temple', target));
  }
  console.log('完成。');
}

await main();
