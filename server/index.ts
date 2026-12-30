import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import express from "express";
import { logEvent } from "./log.js";
import { metricsSnapshot, recordRequest } from "./metrics.js";
import {
  createSnowPrecipRouter,
  defaultPythonPath,
  projectRoot,
  readLastSuccessfulRun,
  startSnowPrecipJob,
  storageReady,
} from "./snow-precip.js";
import { LocalDiskStore } from "./storage.js";

const startedAt = Date.now();
const port = Number(process.env.PORT ?? 3000);
const outputDir = process.env.SNOW_PRECIP_OUTPUT
  ? path.resolve(process.env.SNOW_PRECIP_OUTPUT)
  : path.join(projectRoot, "output");
const pythonPath = defaultPythonPath();
const jobEnabled = process.env.SNOW_PRECIP_JOB_ENABLED !== "0" && existsSync(pythonPath);
const version = JSON.parse(readFileSync(path.join(projectRoot, "package.json"), "utf8")).version as string;

const store = new LocalDiskStore(outputDir);
const app = express();

app.disable("x-powered-by");
app.use((req, res, next) => {
  const requestId = String(req.headers["x-request-id"] || randomUUID());
  req.headers["x-request-id"] = requestId;
  res.setHeader("x-request-id", requestId);
  const started = Date.now();
  res.on("finish", () => {
    const durationMs = Date.now() - started;
    recordRequest(durationMs, res.statusCode);
    logEvent("http_request", {
      requestId,
      endpoint: req.path,
      method: req.method,
      status: res.statusCode,
      durationMs,
    });
  });
  next();
});

const job = startSnowPrecipJob({
  store,
  outputDir,
  pythonPath,
  jobEnabled,
});

app.get("/health", async (req, res) => {
  const requestId = String(req.headers["x-request-id"] ?? "");
  const storageOk = await storageReady(store);
  let lastSuccessfulRun = null;
  try {
    lastSuccessfulRun = await readLastSuccessfulRun(store);
  } catch (error) {
    logEvent("health_latest_failed", {
      requestId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
  const runAgeMs = lastSuccessfulRun ? Date.now() - Date.parse(lastSuccessfulRun.run) : null;
  let status: "healthy" | "degraded" | "unhealthy" = "healthy";
  if (!storageOk) status = "unhealthy";
  else if (!lastSuccessfulRun || job.state.lastError || (runAgeMs !== null && runAgeMs > 18 * 60 * 60 * 1000)) {
    status = "degraded";
  }
  res.status(status === "unhealthy" ? 503 : 200).json({
    status,
    lastSuccessfulRun,
    runtime: {
      version,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      environment: process.env.NODE_ENV ?? "development",
    },
    dependencies: {
      storage: storageOk ? "ok" : "unavailable",
      renderer: job.state.running ? "running" : job.state.lastError ? "failed" : "idle",
    },
    render: {
      lastError: job.state.lastError,
      lastStartedAt: job.state.lastStartedAt,
      lastFinishedAt: job.state.lastFinishedAt,
    },
    metrics: metricsSnapshot(),
  });
});

app.use(
  "/api/snow-precip",
  createSnowPrecipRouter({
    store,
    outputDir,
    pythonPath,
  }),
);

app.use((req, res, next) => {
  if (req.path.startsWith("/api/") || req.path === "/health") {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Not found",
        correlationId: req.headers["x-request-id"],
      },
    });
    return;
  }
  next();
});

async function attachClient(): Promise<void> {
  const clientRoot = path.join(projectRoot, "client");
  const distCandidates = [path.join(projectRoot, "dist"), path.join(clientRoot, "dist")];
  const dist = distCandidates.find((candidate) => existsSync(path.join(candidate, "index.html"))) ?? distCandidates[0];
  const publishedAssets = path.join(clientRoot, "public", "__cursor", "assets");
  if (existsSync(publishedAssets)) {
    app.use("/__cursor/assets", express.static(publishedAssets));
  }
  if (process.env.NODE_ENV === "production" && existsSync(path.join(dist, "index.html"))) {
    app.use(express.static(dist));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(dist, "index.html"));
    });
    return;
  }
  const { createServer } = await import("vite");
  const vite = await createServer({
    root: clientRoot,
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}

await attachClient();

app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logEvent("unhandled_error", {
    requestId: req.headers["x-request-id"],
    endpoint: req.path,
    error: error instanceof Error ? error.message : "unknown",
  });
  if (!res.headersSent) {
    res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
        correlationId: req.headers["x-request-id"],
      },
    });
  }
});

app.listen(port, () => {
  logEvent("server_started", { port, outputDir, jobEnabled });
});
