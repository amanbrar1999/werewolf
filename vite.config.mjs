import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The React client lives in client/ and builds into public/, which the
// Express server serves as static files. public/ is build output only.
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: '../public', emptyOutDir: true },
  server: {
    proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } },
  },
});
