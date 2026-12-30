import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

type Product = "snow" | "precip";
type Domain = "pnw" | "cascades";

type FrameProduct = {
  file: string;
  marker: number;
  domainMax: number;
};

type Frame = {
  step: number;
  valid: string;
  snow: FrameProduct;
  precip: FrameProduct;
};

type Manifest = {
  model: string;
  run: string;
  runId: string;
  area: string;
  outdated?: boolean;
  source?: "api" | "assets";
  domains: Record<string, { frames: Frame[] }>;
};

type ApiError = {
  error?: { code?: string; message?: string };
};

const FRAME_MS = 400;
const LAST_FRAME_HOLD_MS = 2000;

function pacificParts(iso: string): { hour: string; weekday: string; month: string; day: string } {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    hour12: true,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const hourNumber = read("hour");
  const period = read("dayPeriod").toLowerCase().startsWith("p") ? "p" : "a";
  return {
    hour: `${hourNumber}${period}`,
    weekday: read("weekday"),
    month: read("month"),
    day: read("day"),
  };
}

export function formatValidLabel(step: number, validIso: string): string {
  const parts = pacificParts(validIso);
  return `Hour ${step} · ${parts.hour} ${parts.weekday} ${parts.month} ${parts.day} PT`;
}

function formatInit(iso: string): string {
  const parts = pacificParts(iso);
  return `${parts.hour} ${parts.weekday} ${parts.month} ${parts.day} PT`;
}

function withOutdated(manifest: Manifest, source: "api" | "assets"): Manifest {
  const runTime = Date.parse(manifest.run);
  const outdated =
    manifest.outdated ?? (Number.isFinite(runTime) && Date.now() - runTime > 18 * 60 * 60 * 1000);
  return { ...manifest, outdated, source };
}

async function fetchAssetManifest(area: string): Promise<Manifest> {
  const latestResponse = await fetch(`/__cursor/assets/${encodeURIComponent(area)}/latest.json`);
  if (!latestResponse.ok) throw new Error("Map not available yet");
  const latest = (await latestResponse.json()) as { runId?: string };
  if (!latest.runId) throw new Error("Map not available yet");
  const manifestResponse = await fetch(
    `/__cursor/assets/${encodeURIComponent(area)}/${encodeURIComponent(latest.runId)}/manifest.json`,
  );
  if (!manifestResponse.ok) throw new Error("Map not available yet");
  const manifest = (await manifestResponse.json()) as Manifest;
  return withOutdated(manifest, "assets");
}

async function fetchManifest(apiBase: string, area: string): Promise<Manifest> {
  try {
    return await fetchAssetManifest(area);
  } catch {
    const response = await fetch(`${apiBase}/manifest?area=${encodeURIComponent(area)}`);
    const body = (await response.json()) as Manifest & ApiError;
    if (!response.ok) {
      const message = body.error?.message ?? "Map not available yet";
      throw new Error(message);
    }
    return withOutdated(body, "api");
  }
}

function frameUrl(manifest: Manifest, apiBase: string, area: string, file: string): string {
  if (manifest.source === "assets") {
    return `/__cursor/assets/${encodeURIComponent(area)}/${encodeURIComponent(manifest.runId)}/${encodeURIComponent(file)}`;
  }
  return `${apiBase}/frame/${encodeURIComponent(area)}/${encodeURIComponent(manifest.runId)}/${encodeURIComponent(file)}`;
}

export function SevenDaySnowPrecipMap({ area, apiBase }: { area: string; apiBase: string }) {
  const manifestQuery = useQuery({
    queryKey: ["snow-precip-manifest", apiBase, area],
    queryFn: () => fetchManifest(apiBase, area),
    refetchInterval: (query) => (query.state.data ? false : 5000),
    retry: false,
  });

  const manifest = manifestQuery.data;
  const [product, setProduct] = useState<Product>("snow");
  const [domain, setDomain] = useState<Domain>("pnw");
  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [readySrc, setReadySrc] = useState<string | null>(null);
  const initialized = useRef(false);
  const reduceMotion = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  const frames = manifest?.domains[domain]?.frames ?? manifest?.domains.pnw?.frames ?? [];
  const lastIndex = Math.max(0, frames.length - 1);

  useEffect(() => {
    if (!manifest || initialized.current) return;
    const initialFrames = manifest.domains.pnw?.frames ?? [];
    setFrameIndex(Math.max(0, initialFrames.length - 1));
    setPlaying(false);
    initialized.current = true;
  }, [manifest]);

  const current = frames[Math.min(frameIndex, lastIndex)];
  const currentFile = current?.[product]?.file;
  const currentSrc =
    manifest && currentFile ? frameUrl(manifest, apiBase, area, currentFile) : null;

  useEffect(() => {
    if (!currentSrc) return;
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (!cancelled) setReadySrc(currentSrc);
    };
    image.src = currentSrc;
    return () => {
      cancelled = true;
    };
  }, [currentSrc]);

  useEffect(() => {
    if (!manifest || frames.length === 0) return;
    const handle = window.setTimeout(() => {
      for (const frame of frames) {
        const file = frame[product].file;
        const image = new Image();
        image.src = frameUrl(manifest, apiBase, area, file);
      }
    }, 0);
    return () => window.clearTimeout(handle);
  }, [apiBase, area, frames, manifest, product]);

  useEffect(() => {
    if (!playing || frames.length === 0 || reduceMotion) return;
    const atEnd = frameIndex >= lastIndex;
    const delay = atEnd ? LAST_FRAME_HOLD_MS : FRAME_MS;
    const handle = window.setTimeout(() => {
      setFrameIndex((index) => (index >= lastIndex ? 0 : index + 1));
    }, delay);
    return () => window.clearTimeout(handle);
  }, [playing, frameIndex, frames.length, lastIndex, reduceMotion]);

  const togglePlay = () => {
    if (reduceMotion) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (frameIndex >= lastIndex) setFrameIndex(0);
    setPlaying(true);
  };

  if (manifestQuery.isError || (!manifestQuery.isLoading && !manifest)) {
    return (
      <p className="rounded-md bg-slate-50 px-3 py-6 text-center text-sm text-slate-600" role="status">
        Map not available yet
      </p>
    );
  }

  if (!manifest || !current) {
    return (
      <p className="rounded-md bg-slate-50 px-3 py-6 text-center text-sm text-slate-600" role="status">
        Loading map…
      </p>
    );
  }

  const dayMarks = frames
    .map((frame, index) => ({ frame, index }))
    .filter(({ frame }) => frame.step % 24 === 0);

  return (
    <div className="flex flex-col gap-3">
      {manifest.outdated ? (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
          Forecast may be outdated · Init {formatInit(manifest.run)}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-slate-300 p-0.5" role="group" aria-label="Product">
          {(["snow", "precip"] as Product[]).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={product === value}
              className={`rounded px-3 py-1.5 text-sm font-medium ${
                product === value ? "bg-slate-900 text-white" : "text-slate-700"
              }`}
              onClick={() => setProduct(value)}
            >
              {value === "snow" ? "Snow" : "Precip"}
            </button>
          ))}
        </div>
        <div className="inline-flex rounded-md border border-slate-300 p-0.5" role="group" aria-label="Domain">
          {(["pnw", "cascades"] as Domain[]).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={domain === value}
              className={`rounded px-3 py-1.5 text-sm font-medium ${
                domain === value ? "bg-slate-900 text-white" : "text-slate-700"
              }`}
              onClick={() => setDomain(value)}
            >
              {value === "pnw" ? "PNW" : "Cascades"}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
        {readySrc ? (
          <img
            src={readySrc}
            alt={`${product === "snow" ? "Snow" : "Precipitation"} accumulation map, ${formatValidLabel(current.step, current.valid)}`}
            className="block h-auto w-full"
          />
        ) : (
          <div className="flex min-h-48 items-center justify-center text-sm text-slate-500">Loading frame…</div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium"
          onClick={togglePlay}
          aria-pressed={playing}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <p className="text-sm font-medium text-slate-800">{formatValidLabel(current.step, current.valid)}</p>
      </div>

      <div>
        <label className="sr-only" htmlFor="snow-precip-scrubber">
          Forecast hour
        </label>
        <input
          id="snow-precip-scrubber"
          className="w-full"
          type="range"
          min={0}
          max={lastIndex}
          step={1}
          value={Math.min(frameIndex, lastIndex)}
          onChange={(event) => {
            setPlaying(false);
            setFrameIndex(Number(event.target.value));
          }}
        />
        <div className="relative mt-1 h-5 text-[10px] text-slate-500" aria-hidden="true">
          {dayMarks.map(({ frame, index }) => (
            <span
              key={frame.step}
              className="absolute -translate-x-1/2"
              style={{ left: `${lastIndex === 0 ? 0 : (index / lastIndex) * 100}%` }}
            >
              <span className="mx-auto mb-0.5 block h-2 w-px bg-slate-400" />
              {frame.step}h
            </span>
          ))}
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Based on data and products of the European Centre for Medium-Range Weather Forecasts (ECMWF), CC BY 4.0.
        Modified by PowRecon. Boundaries: Natural Earth.
      </p>
    </div>
  );
}
