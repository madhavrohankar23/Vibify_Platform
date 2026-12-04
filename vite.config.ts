import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  cacheDir: process.env.VIBIFY_VITE_CACHE || 'node_modules/.vite',
  server: {
    host: "::",
    port: 8080,
    strictPort: true,
    proxy: { '/api': { target: process.env.VIBIFY_API_TARGET || 'http://127.0.0.1:3001', changeOrigin: false }, '/socket.io': { target: process.env.VIBIFY_API_TARGET || 'http://127.0.0.1:3001', ws: true, changeOrigin: false } },
    fs: { deny: ['.env', '.env.*', '**/.migration/**', '**/server/**'] },
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
}));
