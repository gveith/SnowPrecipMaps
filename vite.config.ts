import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.join(projectRoot, "client");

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
    outDir: path.join(projectRoot, "dist"),
    emptyOutDir: true,
  },
});
