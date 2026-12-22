import fs from 'node:fs';
import path from 'node:path';

const output = path.resolve('docs/qa/fixtures');
fs.mkdirSync(output, { recursive: true });

function variableLength(value) {
  const bytes = [value & 0x7f];
  while ((value >>= 7)) bytes.unshift((value & 0x7f) | 0x80);
  return bytes;
}

function midi(noteCount) {
  const track = [0x00, 0xff, 0x51, 0x03, 0x0f, 0x42, 0x40];
  for (let index = 0; index < noteCount; index += 1) {
    track.push(0x00, 0x90, 60 + (index % 8), 0x64);
    track.push(...variableLength(240), 0x80, 60 + (index % 8), 0x00);
  }
  track.push(0x00, 0xff, 0x2f, 0x00);
  const header = Buffer.from([
    ...Buffer.from('MThd'), 0x00, 0x00, 0x00, 0x06,
    0x00, 0x00, 0x00, 0x01, 0x01, 0xe0,
    ...Buffer.from('MTrk'), (track.length >>> 24) & 0xff,
    (track.length >>> 16) & 0xff, (track.length >>> 8) & 0xff, track.length & 0xff,
  ]);
  return Buffer.concat([header, Buffer.from(track)]);
}

for (const [name, count] of [['short8.mid', 8], ['short3.mid', 3]]) {
  fs.writeFileSync(path.join(output, name), midi(count));
}
console.log('Generated short8.mid and short3.mid');
