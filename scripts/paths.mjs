import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function venvPython() {
  return process.platform === "win32"
    ? path.join(root, "renderer", ".venv", "Scripts", "python.exe")
    : path.join(root, "renderer", ".venv", "bin", "python");
}

export function systemPython() {
  return process.platform === "win32" ? "python" : "python3";
}
