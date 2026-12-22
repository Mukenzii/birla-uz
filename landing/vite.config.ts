import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  resolve: { dedupe: ["react", "react-dom"] },
  plugins: [react()],
  server: { proxy: { "/api/store-trial": { target:"http://127.0.0.1:8877", changeOrigin:true,
    headers:{origin:"http://127.0.0.1:8877"} } }, host: "127.0.0.1", port: 5179, strictPort: true },
  preview: { host: "127.0.0.1", port: 5179, strictPort: true },
});
