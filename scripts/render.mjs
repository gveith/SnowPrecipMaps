import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { root, venvPython } from "./paths.mjs";

const python = process.env.SNOW_PRECIP_PYTHON || venvPython();
if (!existsSync(python) && !process.env.SNOW_PRECIP_PYTHON) {
  console.error("Python virtualenv is missing. Run npm run setup first.");
  process.exit(1);
}

const result = spawnSync(python, [path.join(root, "renderer", "render_snow_precip.py"), ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});
process.exit(result.status ?? 1);
