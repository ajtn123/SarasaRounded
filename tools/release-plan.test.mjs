import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { releasePlan } from "./release-plan.mjs";

const config = JSON.parse(fs.readFileSync("config.json"));

test("A and C each cover all 180 faces exactly once per format", () => {
  const jobs = releasePlan(config);
  assert.equal(jobs.length, 418);
  for (const v of ["A", "C"]) {
    const rows = jobs.filter(j => j.variant === v);
    const names = rows.find(j => j.format === "all").members;
    assert.equal(new Set(names).size, 180);
    for (const [fmt, n] of Object.entries({ otf: 1, style: 18, family: 10, all: 180 })) {
      const group = rows.filter(j => j.format === fmt);
      assert.equal(group.length, 180 / n);
      for (const j of group) {
        assert.equal(j.members.length, n);
        if (fmt === "style")
          assert(j.members.every(m => m.endsWith(j.file.slice(j.file.lastIndexOf("-"), -4))));
        if (fmt === "family")
          assert(j.members.every(m => m.startsWith(`${j.file.split("/").at(-1).slice(0, -4)}-`)));
      }
      assert.deepEqual(group.flatMap(j => j.members).sort(), [...names].sort());
    }
  }
});
test("reject duplicate axes and incompatible pool sizes", () => {
  assert.throws(() => releasePlan({ ...config, styleOrder: ["Regular", "Regular"] }));
  assert.throws(() => releasePlan({ ...config, release: { ...config.release, poolLimit: 33900 } }));
});

test("reject invalid face or memory limits before preparing outlines", () => {
  for (const patch of [{ workers: 9 }, { memorySlots: 0 }, { parallelHeapMiB: -1 }]) {
    assert.throws(() => releasePlan({ ...config, release: { ...config.release, ...patch } }));
  }
});
