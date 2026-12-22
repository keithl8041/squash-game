import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Some scene tests play and draw minutes of squash; GitHub's runners take about twice as long as a desktop.
  test: { testTimeout: 30_000 },
  server: {
    // Online rooms: `npm run dev:worker` serves them on 8787; the Vite dev server forwards to it.
    proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
  },
});
