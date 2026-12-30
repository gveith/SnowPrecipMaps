import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { root, systemPython, venvPython } from "./paths.mjs";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const venvDir = path.join(root, "renderer", ".venv");
if (!existsSync(venvPython())) {
  run(systemPython(), ["-m", "venv", venvDir]);
}

const python = venvPython();
run(python, ["-m", "pip", "install", "--upgrade", "pip"]);
run(python, ["-m", "pip", "install", "-r", path.join(root, "renderer", "requirements.txt")]);
run(python, [path.join(root, "renderer", "render_snow_precip.py"), "--prefetch-boundaries"]);
run(process.platform === "win32" ? "npm.cmd" : "npm", ["install"]);

console.log("Setup complete. Next: npm run render, then npm run dev.");
