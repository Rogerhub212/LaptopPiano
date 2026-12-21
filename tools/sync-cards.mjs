#!/usr/bin/env node
// Snapshot the achievement-card design (cards.js, cards.css, emblem images) into ui/public/cards/.
// Usage: node tools/sync-cards.mjs <design dir, e.g. ../cards/docs/design/achievement-cards>
// Read-only on the source: copies files and reads its git HEAD. PLAN-next §3.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) {
  console.error('usage: node tools/sync-cards.mjs <design dir>');
  process.exit(2);
}
const from = resolve(src);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const to = join(root, 'ui', 'public', 'cards');

for (const required of ['cards.js', 'cards.css', 'emb']) {
  if (!existsSync(join(from, required))) {
    console.error(`missing ${required} in ${from}`);
    process.exit(1);
  }
}

rmSync(to, { recursive: true, force: true });
mkdirSync(join(to, 'emb'), { recursive: true });

const files = ['cards.js', 'cards.css'];
for (let no = 1; no <= 36; no += 1) {
  const name = `emb/${String(no).padStart(2, '0')}-m.png`;
  if (existsSync(join(from, name))) files.push(name);
}
for (const name of ['emb/p34.jpg', 'emb/p35.jpg', 'emb/p36.jpg']) {
  if (existsSync(join(from, name))) files.push(name);
}
for (const name of files) copyFileSync(join(from, name), join(to, name));

let commit = 'unknown';
try {
  commit = execFileSync('git', ['-C', from, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  // not a git checkout: keep "unknown"
}
writeFileSync(
  join(to, 'SOURCE.txt'),
  `source: design/achievement-cards\ncommit: ${commit}\nfiles: ${files.length}\n${files.join('\n')}\n`,
);
console.log(`synced ${files.length} files from ${commit.slice(0, 7)} -> ${to}`);
