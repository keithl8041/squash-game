import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // Online rooms: `npm run dev:worker` serves them on 8787; the Vite dev server forwards to it.
    proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
  },
});
