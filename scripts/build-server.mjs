import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.resolve(rootDir, 'dist-server');

fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.resolve(rootDir, 'server.ts')],
  outfile: path.resolve(outDir, 'server.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  minify: false,
  // Bundle runtime dependencies into the server artifact so it can be imported
  // safely from app.asar.unpacked without depending on node_modules resolution.
  // Vite is used only in development and is intentionally left external.
  external: ['vite'],
  banner: {
    // Preserve Node's CommonJS require() for bundled dependencies that still
    // load built-in modules dynamically (for example dotenv -> require('fs')).
    js: `import { createRequire as __marketProCreateRequire } from 'node:module';
const require = __marketProCreateRequire(import.meta.url);
// MARKET PRO — Production Local Backend Bundle (Loopback Offline SQLite Server)
`,
  },
});

console.log('[MarketPro] Built production backend bundle -> dist-server/server.mjs');
