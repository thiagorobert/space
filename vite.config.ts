import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Orbits is served from https://blog.thiago.pub/space/ (a GitHub project Pages site under the
// user site's custom domain), so every build, dev server and preview uses the /space/ base.
export default defineConfig({
  base: '/space/',
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        about: fileURLToPath(new URL('about/index.html', import.meta.url)),
      },
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
});
