/* RoyalShess - build del cliente
   Copia public/ a dist/ y ofusca solo los .js del cliente.
   Los comentarios y la estructura legible se pierden en dist/, que es lo que
   se sirve al navegador en produccion. La fuente en public/ queda intacta para
   editar y para que el servidor la siga leyendo (require de config.js/engine.js).

   Uso:  node build.js        (o  npm run build)
   Luego: npm start           sirve dist/ automaticamente si existe. */
const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const SRC = path.join(__dirname, 'public');
const OUT = path.join(__dirname, 'dist');

// Ofuscacion fuerte pero segura: NO renombramos globales porque el cliente
// depende de nombres compartidos entre archivos (RSConfig, RSEngine, i18n...).
const OBFUSCATE_OPTIONS = {
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.75,
  deadCodeInjection: true,
  deadCodeInjectionThreshold: 0.4,
  identifierNamesGenerator: 'hexadecimal',
  numbersToExpressions: true,
  simplify: true,
  splitStrings: true,
  splitStringsChunkLength: 8,
  stringArray: true,
  stringArrayEncoding: ['rc4'],
  stringArrayThreshold: 0.9,
  transformObjectKeys: true,
  unicodeEscapeSequence: false,
  renameGlobals: false,   // CRITICO: mantiene RSConfig/RSEngine/etc. accesibles entre archivos
  sourceMap: false,       // sin source map: no regalamos el codigo original
};

function rmrf(p) {
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}

// Lo que NO se ofusca:
//   vendor/   codigo de terceros (morphicons). Ofuscarlo no protege nada
//             nuestro y encima es ESM, que el ofuscador no digiere bien.
//   morph.js  nuestro, pero tambien ESM: el `import` del principio no puede
//             pasar por el aplanado de flujo sin romperse. Son 30 lineas de
//             pegamento, no hay nada que esconder ahi.
const VENDOR = 'vendor';
//   sw.js     el service worker. Va tal cual por dos razones: se lee desde el
//             navegador como archivo suelto (no pasa por index.html) y el
//             aplanado de flujo del ofuscador rompe los addEventListener de
//             install/activate/fetch. Ademas ahi no hay logica de juego.
const SKIP = new Set(['morph.js', 'sw.js']);

function plain(rel, name) {
  return rel.split(path.sep)[0] === VENDOR || SKIP.has(name);
}

let fileSeq = 0;

function walk(dir, base = dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(base, abs);
    if (entry.isDirectory()) {
      walk(abs, base);
    } else {
      const outPath = path.join(OUT, rel);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      if (entry.name.endsWith('.js') && !plain(rel, entry.name)) {
        const code = fs.readFileSync(abs, 'utf8');
        // Prefijo unico por archivo: sin esto, dos <script> distintos pueden sacar el
        // mismo _0xXXXX global para su tabla de cadenas y pisarse en tiempo de ejecucion.
        const opts = { ...OBFUSCATE_OPTIONS, identifiersPrefix: `rs${fileSeq++}_` };
        const result = JavaScriptObfuscator.obfuscate(code, opts).getObfuscatedCode();
        fs.writeFileSync(outPath, result);
        console.log('  ofuscado  ' + rel);
      } else {
        fs.copyFileSync(abs, outPath);
        console.log('  copiado   ' + rel);
      }
    }
  }
}

console.log('\nRoyalShess build -> dist/');
rmrf(OUT);
fs.mkdirSync(OUT, { recursive: true });
walk(SRC);
console.log('\nListo. El servidor servira dist/ mientras exista.\n');

if (process.argv.includes('--itch')) {
  const { execFileSync } = require('child_process');
  const zipOut = path.join(__dirname, 'royalshess-itch.zip');
  rmrf(zipOut);
  // Usa Python zipfile con barras POSIX (/) obligatorias para el CDN Linux de Itch.io
  const py = [
    'import os, sys, zipfile',
    'src, dst = sys.argv[1], sys.argv[2]',
    'with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:',
    '    for root, _, files in os.walk(src):',
    '        for f in sorted(files):',
    '            full = os.path.join(root, f)',
    '            rel = os.path.relpath(full, src).replace("\\\\", "/")',
    '            zf.write(full, rel)',
  ].join('\n');
  execFileSync('python', ['-c', py, OUT, zipOut], { stdio: 'inherit' });
  const mb = (fs.statSync(zipOut).size / (1024 * 1024)).toFixed(2);
  console.log(`Paquete Itch.io generado: royalshess-itch.zip (${mb} MB)\n`);
}
