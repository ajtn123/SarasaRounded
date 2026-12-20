import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { profiles } from "../make/hint-profiles.mjs";

import { cached } from "./release.mjs";

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sarasa-release-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "sample.otf");
}

test("reuse a verified stage, rebuild on recipe, input or artifact changes", t => {
  const file = fixture(t);
  let runs = 0;
  const stage = (input, version) =>
    cached(file, [input, version], temp => {
      runs++;
      fs.writeFileSync(temp, input);
    });
  const hash = stage("a", 1);
  assert.equal(stage("a", 1), hash);
  assert.equal(runs, 1);
  assert.equal(stage("a", 2), hash);
  assert.notEqual(stage("b", 2), hash);
  fs.writeFileSync(file, "x");
  stage("b", 2);
  assert.equal(fs.readFileSync(file, "utf8"), "b");
  fs.writeFileSync(`${file}.json`, "{");
  stage("b", 2);
  fs.unlinkSync(file);
  stage("b", 2);
  assert.equal(runs, 6);
});

test("failed work leaves the last successful cache entry intact", t => {
  const file = fixture(t);
  const hash = cached(file, ["ok"], temp => fs.writeFileSync(temp, "good"));
  assert.throws(
    () =>
      cached(file, ["bad"], temp => {
        fs.writeFileSync(temp, "partial");
        throw new Error("verification failed");
      }),
    /verification failed/,
  );
  assert.equal(
    cached(file, ["ok"], () => assert.fail("unexpected miss")),
    hash,
  );
  assert.equal(fs.readFileSync(file, "utf8"), "good");
});

test("all configured styles resolve to six hint groups and protect tiles", () => {
  const config = JSON.parse(fs.readFileSync("config.json", "utf8"));
  const font = { head: { unitsPerEm: 1000 } };
  for (const style of config.styleOrder) {
    const weight = config.styles[style].uprightStyleMap ?? style;
    for (const family of ["Mono", "Gothic", "Ui"]) {
      const groups = profiles(font, family, weight);
      assert.deepEqual(
        groups.map(row => row[0]),
        ["Latin", "Han", "Kana", "Hangul", "Symbols", "Tiles"],
      );
      assert.deepEqual(groups[5].slice(1), [[], [], []]);
      for (const [, , h, v, hw = h[0], vw = v[0]] of groups.slice(0, 5)) {
        assert(h.includes(hw) && v.includes(vw));
      }
    }
  }
});
