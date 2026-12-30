import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { root, venvPython } from "./paths.mjs";

const python = venvPython();
if (!existsSync(python)) {
  console.error("Python virtualenv is missing. Run npm run setup first.");
  process.exit(1);
}

const unit = spawnSync(python, ["-m", "unittest", "discover", "-s", path.join(root, "renderer", "tests"), "-v"], {
  cwd: root,
  stdio: "inherit",
});
if (unit.status !== 0) process.exit(unit.status ?? 1);

const tsx = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
const serverTest = spawnSync(process.execPath, [tsx, "--test", path.join(root, "server", "validate.test.ts")], {
  cwd: root,
  stdio: "inherit",
});
if (serverTest.status !== 0) process.exit(serverTest.status ?? 1);

const typecheck = spawnSync(process.execPath, [path.join(root, "scripts", "typecheck.mjs")], {
  cwd: root,
  stdio: "inherit",
});
process.exit(typecheck.status ?? 1);
