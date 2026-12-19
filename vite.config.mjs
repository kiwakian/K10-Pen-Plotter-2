import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Preserve the ordered classic scripts also used by the Windows desktop host.
function classicScripts() {
  let root;
  return {
    name: 'k10-classic-scripts',
    configResolved(config) { root = config.root; },
    generateBundle() {
      for (const name of ['core.js', 'svg.js', 'sample.js', 'trace.js', 'image-studio.js', 'app.js', 'Rosette.svg']) {
        this.emitFile({ type: 'asset', fileName: name, source: readFileSync(resolve(root, name)) });
      }
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [classicScripts()],
  build: {
    outDir: 'site-dist',
    emptyOutDir: true
  }
});
