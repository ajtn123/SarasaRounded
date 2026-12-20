import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { concurrency, runFaces } from "./face-queue.mjs";

const GiB = 2 ** 30;
const options = { variants: ["A"], compress: false, standalone: false };

test("release shares the hint budget across faces and reduces concurrency under memory pressure", () => {
  assert.deepEqual(concurrency(180, {}, 30 * GiB), { workers: 8, hints: 1, slots: 4 });
  assert.deepEqual(concurrency(180, {}, 16 * GiB), { workers: 4, hints: 2, slots: 2 });
  assert.deepEqual(concurrency(180, {}, 7 * GiB), { workers: 1, hints: 8, slots: 1 });
  assert.deepEqual(concurrency(2, {}, 32 * GiB), { workers: 2, hints: 4, slots: 4 });
  assert.deepEqual(concurrency(180, { RELEASE_WORKERS: "3", HINT_JOBS: "5" }, 17 * GiB), {
    workers: 3,
    hints: 5,
    slots: 2,
  });
  assert.throws(() => concurrency(12, { RELEASE_WORKERS: "9" }), /RELEASE_WORKERS/);
  assert.throws(() => concurrency(12, { HINT_JOBS: "0" }), /HINT_JOBS/);
});

test("never schedule two inputs with the same destination", async () => {
  await assert.rejects(
    runFaces([{ input: "a/S.otf" }, { input: "b/S.otf" }], options, concurrency(2)),
    /Duplicate face/,
  );
});

test("A pool-only workers preserve member order without invoking AFDKO or installing OTFs", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sarasa-inputs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const inputs = Array.from({ length: 10 }, (_, i) => {
    const input = path.join(dir, `fixture-${9 - i}.otf`);
    fs.writeFileSync(input, String(i));
    return { input };
  });
  const paths = await runFaces(inputs, options, concurrency(inputs.length, {}, 32 * GiB));
  assert.deepEqual(
    paths,
    inputs.map(({ input }) => ({ A: { pooled: input } })),
  );
});
