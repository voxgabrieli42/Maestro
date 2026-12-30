import { build } from 'esbuild'; import { cpSync, mkdirSync, rmSync } from 'node:fs';
rmSync('dist/web', { recursive: true, force: true }); mkdirSync('dist/web', { recursive: true }); cpSync('web', 'dist/web', { recursive: true });
await build({ entryPoints: ['src/ui/app.ts'], bundle: true, outfile: 'dist/web/app.js', target: ['chrome80'], minify: true, legalComments: 'none' });
