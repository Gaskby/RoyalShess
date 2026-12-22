/* Script de mantenimiento para recompilar c-engine/functions.c -> ajedrez.wasm
   y actualizar el binario embebido en public/engine.js + copia en public/ajedrez.wasm.
   Uso: node c-engine/build-wasm.js */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WASM_PATH = path.join(__dirname, 'ajedrez.wasm');
const PUB_WASM = path.join(ROOT, 'public', 'ajedrez.wasm');
const ENGINE_JS = path.join(ROOT, 'public', 'engine.js');

if (process.argv.includes('--compile')) {
  execFileSync('python', [
    '-m', 'ziglang', 'cc',
    '-std=c99', '-Wall', '-Wextra', '-Werror', '-Oz',
    '-target', 'wasm32-freestanding', '-nostdlib',
    '-Wl,--no-entry', '-Wl,--strip-all',
    path.join(__dirname, 'functions.c'),
    '-o', WASM_PATH,
  ], { stdio: 'inherit' });
}

const wasmBytes = fs.readFileSync(WASM_PATH);
fs.copyFileSync(WASM_PATH, PUB_WASM);
const b64 = wasmBytes.toString('base64');

let code = fs.readFileSync(ENGINE_JS, 'utf8');
code = code.replace(/const WASM_B64 = '[^']*';/, `const WASM_B64 = '${b64}';`);
fs.writeFileSync(ENGINE_JS, code);
console.log(`Embedded ajedrez.wasm (${wasmBytes.length} bytes, ${b64.length} b64 chars) into public/engine.js`);
