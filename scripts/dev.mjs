import { spawn } from "node:child_process";
import path from "node:path";
import { root } from "./paths.mjs";

const tsx = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
const child = spawn(process.execPath, [tsx, path.join(root, "server", "index.ts")], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? "development",
  },
});

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
