// 用软件里的同一套 3D 徽章离线渲染静态图，写进 ui/public/badges/。无头浏览器，不弹窗。
// 用法：node tools/render-badge-stills.mjs
//   {heart,run,orbit}-still.webp  收藏册格子用：正面，透明底，680×952（卡格 5:7，2 倍清晰度），≤ 200 KB
//   orbit-face.jpg                星轨的平面卡面：800×800 黑底，和 cards/emb/p36.jpg 同规格，≤ 300 KB
import fs from 'node:fs';
import path from 'node:path';
import { openLab, root } from './check-badge3d.mjs';

const out = path.join(root, 'ui/public/badges');
const { page, close } = await openLab();
try {
  const save = async (file, limit, shot) => {
    for (let quality = 0.92; quality > 0.4; quality -= 0.04) {
      const { url } = await page.evaluate((o) => window.lab.still(o), { cert: { locale: 'en', name: '-' }, scale: 2, quality, ...shot });
      const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
      if (!url.startsWith(`data:${shot.type}`)) throw new Error(`${file}: 浏览器不支持 ${shot.type}`);
      if (bytes.length > limit) continue;
      fs.writeFileSync(path.join(out, file), bytes);
      console.log(`${file}: ${shot.width}×${shot.height}，${(bytes.length / 1024).toFixed(0)} KB，质量 ${quality.toFixed(2)}`);
      return;
    }
    throw new Error(`${file}: 压不到 ${limit} 字节以内`);
  };
  for (const kind of ['heart', 'run', 'orbit']) {
    await save(`${kind}-still.webp`, 200 * 1024, { kind, width: 680, height: 952, type: 'image/webp' });
  }
  await save('orbit-face.jpg', 300 * 1024, { kind: 'orbit', width: 800, height: 800, zoom: 1.06, background: '#000', type: 'image/jpeg' });
} finally {
  await close();
}
