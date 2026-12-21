import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

import { publish, publishCollection } from "./release.mjs";

const { release, hint } = JSON.parse(fs.readFileSync("config.json"));

/** Reserve space for the parent, native allocations and the hint processes. */
export function concurrency(count, env = process.env, available = process.availableMemory()) {
  const requested = Number(env.RELEASE_WORKERS ?? release.workers);
  assert(
    Number.isInteger(requested) && requested >= 1 && requested <= 8,
    "Invalid RELEASE_WORKERS",
  );
  const jobs = Number(env.HINT_JOBS ?? hint.jobs);
  assert(Number.isSafeInteger(jobs) && jobs > 0, "Invalid HINT_JOBS");
  const usable = Math.floor(available / 2 ** 20) - release.reserveMiB;
  const base = release.parallelHeapMiB + release.nativeMiB;
  const slots = Math.floor(usable / (base + release.hintJobMiB));
  assert(slots >= 1, "Insufficient available memory for a release worker");
  const workers = Math.min(count, requested, release.memorySlots, slots, hint.jobs);
  const perFace = Math.floor(usable / workers);
  const hints = Math.min(
    jobs,
    Math.floor(hint.jobs / workers),
    Math.floor((perFace - base) / release.hintJobMiB),
  );
  return { workers, hints };
}

/** Run each face in its own process. Return paths in input order even if workers finish out of order. */
export async function runFaces(inputs, options, { workers, hints }) {
  const names = inputs.map(job => path.basename(job.input));
  assert.equal(new Set(names).size, inputs.length, "Duplicate face cache key");
  const results = [];
  let next = 0;
  let failure;
  async function run() {
    while (!failure && next < inputs.length) {
      const i = next++;
      try {
        const child = fork(
          new URL(import.meta.url),
          [JSON.stringify({ job: inputs[i], options })],
          {
            execArgv: [],
            windowsHide: true,
            env: {
              ...process.env,
              HINT_JOBS: String(hints),
              FONT_QUEUE: "1",
            },
          },
        );
        child.once("message", paths => {
          results[i] = paths;
        });
        const [code, signal] = await once(child, "close");
        if (code !== 0 || !results[i]) throw new Error(`Worker exited with ${signal ?? code}`);
      } catch (cause) {
        failure ??= new Error(`Failed to publish ${names[i]}`, { cause });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(workers, inputs.length) }, run));
  if (failure) throw failure;
  return results;
}

/** Build shared prerequisites once and wait for all face workers before serial OTC assembly. */
export async function publishPlan(plan, getInput) {
  const ids = [...new Set(plan.flatMap(j => j.members))];
  const variants = [...new Set(plan.map(j => j.variant))];
  const standalone = plan.some(j => j.format === "otf");
  const compress = standalone || plan.some(j => j.format === "family");
  const inputs = [];
  for (const id of ids) inputs.push(await getInput(id));
  const limits = concurrency(inputs.length);
  console.log("Release concurrency", limits);
  const paths = await runFaces(inputs, { variants, standalone, compress }, limits);
  const byId = new Map(ids.map((id, i) => [id, paths[i]]));
  for (const job of plan) {
    if (job.format === "otf") continue;
    const key = job.format === "family" ? "otf" : "pooled";
    publishCollection(
      job,
      job.members.map(id => byId.get(id)[job.variant][key]),
    );
  }
}

if (import.meta.main) {
  const { job, options } = JSON.parse(process.argv[2]);
  const { variants, ...flags } = options;
  const paths = {};
  for (const variant of variants) {
    const start = performance.now();
    const result = publish({ ...job, ...flags, variant });
    paths[variant] = result;
    if (flags.benchmark) {
      console.log("Face benchmark", {
        output: result.otf,
        seconds: (performance.now() - start) / 1000,
        bytes: fs.statSync(result.otf).size,
      });
    }
  }
  process.send(paths);
}
