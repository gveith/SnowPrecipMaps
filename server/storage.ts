import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export interface ObjectStore {
  read(key: string): Promise<Buffer | null>;
  write(key: string, data: Buffer | string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  delete(key: string): Promise<void>;
}

function assertSafeKey(key: string): void {
  if (!key || key.includes("\0") || path.isAbsolute(key) || key.split(/[\\/]/).includes("..")) {
    throw new Error("unsafe storage key");
  }
}

export class LocalDiskStore implements ObjectStore {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    assertSafeKey(key);
    const resolved = path.resolve(this.root, key);
    const root = path.resolve(this.root);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error("unsafe storage key");
    }
    return resolved;
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.resolve(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async write(key: string, data: Buffer | string): Promise<void> {
    const target = this.resolve(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }

  async list(prefix: string): Promise<string[]> {
    const start = prefix ? this.resolve(prefix) : path.resolve(this.root);
    const found: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
        throw error;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else found.push(path.relative(this.root, full).split(path.sep).join("/"));
      }
    };
    const info = await stat(start).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!info) return [];
    if (info.isFile()) return [path.relative(this.root, start).split(path.sep).join("/")];
    await walk(start);
    return found.sort();
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }
}
