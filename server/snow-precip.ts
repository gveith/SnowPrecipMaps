import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Router, type Request, type Response } from "express";
import { logEvent } from "./log.js";
import type { ObjectStore } from "./storage.js";

const here = path.dirname(fileURLToPath(import.meta.url));
export const projectRoot = path.resolve(here, "..");

const AREA_RE = /^[a-z0-9-]+$/;
const RUN_RE = /^[0-9]{10}$/;
const FILE_RE = /^[a-z0-9-]+_(pnw|cascades)_(snow|precip)_[0-9]{3}h\.webp$/;

export type JobState = {
  running: boolean;
  lastError: string | null;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
};

export type SnowPrecipOptions = {
  store: ObjectStore;
  outputDir: string;
  pythonPath: string;
  areasPath?: string;
  jobEnabled?: boolean;
  checkIntervalMs?: number;
};

type AreaConfig = Record<string, { name: string; domains: Record<string, number[]> }>;

type LatestPointer = {
  area: string;
  run: string;
  runId: string;
  completedAt: string;
  model: string;
};

function correlationId(req: Request): string {
  return String(req.headers["x-request-id"] ?? "");
}

function sendError(res: Response, status: number, code: string, message: string, req: Request): void {
  res.status(status).json({
    error: {
      code,
      message,
      correlationId: correlationId(req) || undefined,
    },
  });
}

export function loadAreas(areasPath = path.join(projectRoot, "renderer", "areas.json")): AreaConfig {
  return JSON.parse(readFileSync(areasPath, "utf8")) as AreaConfig;
}

export function defaultPythonPath(): string {
  if (process.env.SNOW_PRECIP_PYTHON) return process.env.SNOW_PRECIP_PYTHON;
  const windows = process.platform === "win32";
  const venvPython = windows
    ? path.join(projectRoot, "renderer", ".venv", "Scripts", "python.exe")
    : path.join(projectRoot, "renderer", ".venv", "bin", "python");
  if (existsSync(venvPython)) return venvPython;
  return windows ? "python" : "python3";
}

export function createSnowPrecipRouter(options: SnowPrecipOptions): Router {
  const router = Router();
  const areas = loadAreas(options.areasPath);

  router.get("/manifest", async (req, res) => {
    const area = String(req.query.area ?? "");
    if (!AREA_RE.test(area) || !areas[area]) {
      sendError(res, 400, "INVALID_AREA", "Unknown or invalid area", req);
      return;
    }
    try {
      const latestRaw = await options.store.read(`${area}/latest.json`);
      if (!latestRaw) {
        sendError(res, 404, "MAP_NOT_AVAILABLE", "Map not available yet", req);
        return;
      }
      const latest = JSON.parse(latestRaw.toString("utf8")) as LatestPointer;
      const manifestRaw = await options.store.read(`${area}/${latest.runId}/manifest.json`);
      if (!manifestRaw) {
        sendError(res, 404, "MAP_NOT_AVAILABLE", "Map not available yet", req);
        return;
      }
      const manifest = JSON.parse(manifestRaw.toString("utf8")) as Record<string, unknown>;
      const runTime = Date.parse(String(manifest.run ?? latest.run));
      const outdated = Number.isFinite(runTime) && Date.now() - runTime > 18 * 60 * 60 * 1000;
      res.setHeader("Cache-Control", "no-cache");
      res.json({
        ...manifest,
        outdated,
        completedAt: latest.completedAt,
      });
    } catch (error) {
      logEvent("manifest_read_failed", {
        requestId: correlationId(req),
        area,
        error: error instanceof Error ? error.message : "unknown",
      });
      sendError(res, 500, "MANIFEST_READ_FAILED", "Could not read the forecast manifest", req);
    }
  });

  router.get("/frame/:area/:run/:file", async (req, res) => {
    const area = String(req.params.area ?? "");
    const run = String(req.params.run ?? "");
    const file = String(req.params.file ?? "");
    if (!AREA_RE.test(area) || !areas[area] || !RUN_RE.test(run) || !FILE_RE.test(file) || !file.startsWith(`${area}_`)) {
      sendError(res, 400, "INVALID_FRAME", "Invalid frame request", req);
      return;
    }
    try {
      const body = await options.store.read(`${area}/${run}/${file}`);
      if (!body) {
        sendError(res, 404, "FRAME_NOT_FOUND", "Frame not found", req);
        return;
      }
      res.setHeader("Content-Type", "image/webp");
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.send(body);
    } catch (error) {
      logEvent("frame_read_failed", {
        requestId: correlationId(req),
        area,
        run,
        error: error instanceof Error ? error.message : "unknown",
      });
      sendError(res, 500, "FRAME_READ_FAILED", "Could not read the frame", req);
    }
  });

  return router;
}

export function startSnowPrecipJob(options: SnowPrecipOptions): { state: JobState; stop: () => void; checkNow: () => Promise<void> } {
  const state: JobState = {
    running: false,
    lastError: null,
    lastStartedAt: null,
    lastFinishedAt: null,
  };
  const intervalMs = options.checkIntervalMs ?? 60 * 60 * 1000;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;

  const runRenderer = (): Promise<void> =>
    new Promise((resolve, reject) => {
      const script = path.join(projectRoot, "renderer", "render_snow_precip.py");
      const child = spawn(options.pythonPath, [script, "--output", options.outputDir], {
        cwd: projectRoot,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (chunk: Buffer) => {
        for (const line of chunk.toString("utf8").split(/\r?\n/)) {
          if (line.trim()) logEvent("renderer_stdout", { line });
        }
      });
      child.stderr.on("data", (chunk: Buffer) => {
        for (const line of chunk.toString("utf8").split(/\r?\n/)) {
          if (line.trim()) logEvent("renderer_stderr", { line });
        }
      });
      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`renderer exited with code ${code}`));
      });
    });

  const checkNow = async (): Promise<void> => {
    if (stopped || state.running || options.jobEnabled === false) return;
    state.running = true;
    state.lastStartedAt = new Date().toISOString();
    state.lastError = null;
    logEvent("render_started", { python: options.pythonPath });
    try {
      await runRenderer();
      state.lastFinishedAt = new Date().toISOString();
      logEvent("render_finished", { ok: true });
    } catch (error) {
      state.lastError = error instanceof Error ? error.message : "render failed";
      state.lastFinishedAt = new Date().toISOString();
      logEvent("render_failed", { error: state.lastError });
    } finally {
      state.running = false;
    }
  };

  if (options.jobEnabled !== false) {
    void checkNow();
    timer = setInterval(() => {
      void checkNow();
    }, intervalMs);
    timer.unref?.();
  }

  return {
    state,
    checkNow,
    stop: () => {
      stopped = true;
      if (timer) clearInterval(timer);
    },
  };
}

export async function readLastSuccessfulRun(store: ObjectStore, area = "bachelor"): Promise<LatestPointer | null> {
  const raw = await store.read(`${area}/latest.json`);
  if (!raw) return null;
  return JSON.parse(raw.toString("utf8")) as LatestPointer;
}

export async function storageReady(store: ObjectStore): Promise<boolean> {
  try {
    await store.list("");
    return true;
  } catch {
    return false;
  }
}
