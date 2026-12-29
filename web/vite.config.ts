import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolveBuildVersion } from './tools/build-version.ts';
import { previewAssets } from './tools/preview-assets.ts';

const copyPublic = process.env.BRAWL_COPY_PUBLIC === '1';
export default defineConfig({
  plugins: [{
    name: 'build-version',
    transformIndexHtml(html) {
      return html.replace('__BUILD_VERSION__', resolveBuildVersion());
    }
  }, {
    name: 'local-preview-assets',
    configureServer(server) {
      server.middlewares.use(previewAssets(fileURLToPath(new URL('./public/assets/', import.meta.url))));
    },
    configurePreviewServer(server) {
      if (!copyPublic) server.middlewares.use(previewAssets(fileURLToPath(new URL('./public/assets/', import.meta.url))));
      server.middlewares.use(previewAssets(fileURLToPath(new URL('./dist/assets/', import.meta.url))));
    },
  }],
  server: { hmr: false, watch: { ignored: ['**/test-results/**', '**/dist/**'] } },
  build: {
    copyPublicDir: copyPublic,
    target: 'es2022',
    rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/three/') ? 'three' : undefined } }
  }
});
