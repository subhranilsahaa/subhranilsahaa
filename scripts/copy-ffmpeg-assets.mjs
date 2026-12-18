import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const file of fs.readdirSync(src)) {
    fs.copyFileSync(path.join(src, file), path.join(dest, file));
  }
}

copyDir(
  path.join(ROOT, 'node_modules/@ffmpeg/core/dist/esm'),
  path.join(ROOT, 'public/ffmpeg/st')
);
copyDir(
  path.join(ROOT, 'node_modules/@ffmpeg/core-mt/dist/esm'),
  path.join(ROOT, 'public/ffmpeg/mt')
);

console.log('Copied FFmpeg.wasm cores to public/ffmpeg/{st,mt}.');
