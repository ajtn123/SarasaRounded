import assert from "node:assert/strict";

import { runFaces } from "./face-queue.mjs";

/** Keep benchmark settings explicit for comparable results across architectures. */
export async function runBenchmark(jobs) {
  const workers = Number(process.env.BENCH_WORKERS ?? 2);
  assert([2, 4, 8].includes(workers), "BENCH_WORKERS must be 2, 4 or 8");
  const hints = process.env.HINT_JOBS ?? String(8 / workers);
  console.log("Benchmark concurrency", { workers, hints });
  const start = performance.now();
  await runFaces(jobs, { variants: ["A", "C"], benchmark: true }, { workers, hints, slots: 4 });
  console.log("Benchmark completed", {
    faces: jobs.length,
    seconds: (performance.now() - start) / 1000,
  });
}
