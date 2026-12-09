import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Zahtevi ka /api idu na backend (server/), pa nema CORS problema u razvoju
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:3001" },
  },
});
