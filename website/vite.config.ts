import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The footer's copyright year, fixed at build time so the prerendered page and the browser agree.
  define: { __BUILD_YEAR__: JSON.stringify(new Date().getFullYear()) },
  // 5174 so it can run next to the app's dev server (5173).
  server: { port: Number(process.env.VITE_PORT) || 5174 },
});
