import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { publish } from "./release.mjs";

/** Partition by face so that two children never write the same cache entry. */
export async function runBenchmark(jobs) {
  const workers = Number(process.env.BENCH_WORKERS ?? 2);
  assert([2, 4, 8].includes(workers), "BENCH_WORKERS must be 2, 4 or 8");
  const hints = process.env.HINT_JOBS ?? String(8 / workers);
  console.log("Benchmark concurrency", { workers, hints });
  const start = performance.now();
  assert.equal(new Set(jobs.map(j => j.input)).size, jobs.length);
  const queue = jobs.slice();
  const slots = workers === 8 ? fs.mkdtempSync(path.join(os.tmpdir(), "font-slots-")) : "";
  let failed = false;
  async function run() {
    while (queue.length && !failed) {
      const job = queue.shift();
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), JSON.stringify(job)], {
        stdio: "inherit",
        windowsHide: true,
        env: { ...process.env, HINT_JOBS: hints, BENCH_SLOTS: slots },
      });
      const [code] = await once(child, "close");
      if (code !== 0) {
        failed = true;
        throw new Error(`Benchmark failed for ${job.input}`);
      }
    }
  }
  const results = await Promise.allSettled(Array.from({ length: workers }, run));
  if (slots) fs.rmSync(slots, { recursive: true, force: true });
  for (const r of results) if (r.status === "rejected") throw r.reason;
  console.log("Benchmark completed", {
    faces: jobs.length,
    seconds: (performance.now() - start) / 1000,
  });
}
if (import.meta.main) {
  const job = JSON.parse(process.argv[2]);
  for (const variant of ["A", "C"]) {
    const start = performance.now();
    const output = publish({ ...job, variant, benchmark: true });
    console.log("Face benchmark", {
      output,
      seconds: (performance.now() - start) / 1000,
      bytes: fs.statSync(output).size,
    });
  }
}
