import assert from "node:assert/strict";

import { concurrency, runFaces } from "./face-queue.mjs";

/** Keep benchmark settings explicit for comparable results across architectures. */
export async function runBenchmark(jobs) {
  const workers = Number(process.env.BENCH_WORKERS ?? 2);
  assert([1, 2, 4, 8].includes(workers), "BENCH_WORKERS must be 1, 2, 4 or 8");
  const limits = concurrency(jobs.length, { ...process.env, RELEASE_WORKERS: String(workers) });
  console.log("Benchmark workers", limits.workers, "hints", limits.hints);
  const start = performance.now();
  await runFaces(jobs, { variants: ["A", "C"], benchmark: true }, limits);
  console.log("Benchmark completed", {
    faces: jobs.length,
    seconds: (performance.now() - start) / 1000,
  });
}
