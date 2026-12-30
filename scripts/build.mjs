import { spawnSync } from "node:child_process";
import path from "node:path";
import { root } from "./paths.mjs";

const vite = path.join(root, "node_modules", "vite", "bin", "vite.js");
const result = spawnSync(process.execPath, [vite, "build"], {
  cwd: path.join(root, "client"),
  stdio: "inherit",
  env: process.env,
});
process.exit(result.status ?? 1);
