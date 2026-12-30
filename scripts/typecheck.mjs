import { spawnSync } from "node:child_process";
import path from "node:path";
import { root } from "./paths.mjs";

function check(project) {
  const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
  const result = spawnSync(process.execPath, [tsc, "-p", project, "--noEmit"], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

check(path.join(root, "server", "tsconfig.json"));
check(path.join(root, "client", "tsconfig.json"));
