import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  build: {
    rollupOptions: {
      input: {
        app: resolve(import.meta.dirname, "index.html"),
        finance: resolve(import.meta.dirname, "finance.html"),
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5178,
    proxy: { "/api": "http://127.0.0.1:8877" },
  },
});
