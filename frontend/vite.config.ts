import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The FastAPI backend (uvicorn app.main:app --port 8000).
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  build: {
    // three.js lives in its own lazily loaded chunk (the 3D view).
    chunkSizeWarningLimit: 1500,
  },
});
