// Copies MediaPipe's WebAssembly runtime into public/ so camera input works offline
// and under the app's strict same-origin CSP. Runs after npm install.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('path');

const src = path.join(__dirname, '..', 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const dst = path.join(__dirname, '..', 'public', 'mediapipe');
if (!fs.existsSync(src)) {
  console.warn('copy-mediapipe: @mediapipe/tasks-vision not installed, skipping');
  process.exit(0);
}
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src)) {
  if (!/^vision_wasm_(nosimd_)?internal\.(js|wasm)$/.test(f)) continue;
  fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
console.log('copy-mediapipe: runtime copied to public/mediapipe');
