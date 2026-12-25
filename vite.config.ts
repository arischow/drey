import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 },
  // For server/mcp.ts in the Mac app, which has no packages next to it (mac/build.sh).
  ssr: { noExternal: true },
});
