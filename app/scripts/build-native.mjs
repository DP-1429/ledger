// Bundles native/native.js (Capacitor plugins + offline Manrope font) into web/.
import { build } from 'esbuild';
await build({
  entryPoints: ['native/native.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2019',
  outfile: 'web/native.js',
  loader: { '.woff2': 'file', '.woff': 'file' },
  assetNames: 'fonts/[name]-[hash]',
  logLevel: 'info',
});
console.log('native bundle ready');
