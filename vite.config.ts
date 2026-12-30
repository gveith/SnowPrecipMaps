import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";

const clientDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "client");

export default defineConfig({
  root: clientDir,
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        tailwindcss({ config: path.join(clientDir, "tailwind.config.js") }),
        autoprefixer(),
      ],
    },
  },
  build: {
    outDir: path.join(clientDir, "dist"),
    emptyOutDir: true,
  },
});
