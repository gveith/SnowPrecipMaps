const MAX_SAMPLES = 500;

type Sample = { durationMs: number; status: number };

const samples: Sample[] = [];
let requests = 0;
let errors = 0;

export function recordRequest(durationMs: number, status: number): void {
  requests += 1;
  if (status >= 500) errors += 1;
  samples.push({ durationMs, status });
  if (samples.length > MAX_SAMPLES) samples.shift();
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[index] * 10) / 10;
}

export function metricsSnapshot(): {
  requestRate: number;
  errorRate: number;
  latencyMs: { p50: number | null; p95: number | null; p99: number | null };
  samples: number;
} {
  const durations = samples.map((sample) => sample.durationMs).sort((a, b) => a - b);
  return {
    requestRate: requests,
    errorRate: requests === 0 ? 0 : Math.round((errors / requests) * 1000) / 1000,
    latencyMs: {
      p50: percentile(durations, 50),
      p95: percentile(durations, 95),
      p99: percentile(durations, 99),
    },
    samples: samples.length,
  };
}
