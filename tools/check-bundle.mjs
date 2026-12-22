// 检查打包结果：启动时加载的脚本里不能有 three（3D 只在打开时才下载）。
// 用法：先 pnpm --dir ui build，再 node tools/check-bundle.mjs      不符时退出码非 0
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../ui/dist');
const read = (file) => fs.readFileSync(path.join(dist, file), 'utf8');
const kb = (file) => `${(fs.statSync(path.join(dist, file)).size / 1024).toFixed(0)} KB`;
const fail = (why) => { console.error(`失败  ${why}`); process.exitCode = 1; };
/** Warning texts of the renderer survive minification. */
const isThree = (code) => /THREE\.WebGLRenderer: /.test(code);

const html = read('index.html');
const startup = new Set();
const queue = [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
if (queue.length === 0) fail('index.html 里找不到启动脚本');
while (queue.length > 0) {
  const file = queue.pop();
  if (startup.has(file)) continue;
  startup.add(file);
  // Static imports load along with the startup script; import() does not match.
  for (const m of read(file).matchAll(/(?:\bfrom\s*|\bimport\s*)["']\.\/([^"']+\.js)["']/g)) queue.push(`assets/${m[1]}`);
}

const chunks = fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.endsWith('.js')).map((f) => `assets/${f}`);
const three = chunks.filter((f) => isThree(read(f)));
for (const f of chunks) console.log(`${startup.has(f) ? '启动' : '按需'}  ${f}  ${kb(f)}${three.includes(f) ? '  ← three' : ''}`);
if (three.length === 0) fail('哪个文件里都没认出 three：检查用的特征文字该更新了');
if (three.length > 1) fail(`three 打进了 ${three.length} 个文件，应该只有一份`);
for (const f of three) if (startup.has(f)) fail(`启动时就会加载 three：${f}`);
if (!process.exitCode) console.log('通过  启动包里没有 three，three 单独一份、按需加载');
