import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { releasePlan } from "./release-plan.mjs";

const manifest = "build/release-inputs.json";
const hash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** Fingerprint build recipes and pinned source versions, not CI-only changes. */
function recipe() {
  const files = execFileSync("git", [
    "ls-files",
    "-z",
    "--",
    "make",
    "config.json",
    "package.json",
    "pnpm-lock.yaml",
    "verdafile.mjs",
    "tools/release-plan.mjs",
    "tools/release-inputs.mjs",
  ])
    .toString()
    .split("\0")
    .filter(Boolean)
    .sort();
  return createHash("sha256")
    .update(JSON.stringify(files.map(file => [file, hash(file)])))
    .digest("hex");
}

function relativeFile(file) {
  const relative = path.relative(process.cwd(), path.resolve(file)).split(path.sep).join("/");
  assert(relative.startsWith("build/") && relative.endsWith(".otf"), relative);
  return relative;
}

export function writeReleaseInputs(inputs) {
  const files = {};
  const faces = inputs.map(([id, { input, kanji, hangul, family, weight }]) => {
    const job = {
      input: relativeFile(input),
      kanji: relativeFile(kanji),
      hangul: relativeFile(hangul),
      family,
      weight,
    };
    for (const file of [job.input, job.kanji, job.hangul]) files[file] ??= hash(file);
    return [id, job];
  });
  fs.writeFileSync(manifest, JSON.stringify({ recipe: recipe(), faces, files }, null, 2));
}

export function readReleaseInputs(plan) {
  const data = JSON.parse(fs.readFileSync(manifest, "utf8"));
  assert.equal(data.recipe, recipe(), "Outline source or recipe changed; rebuild inputs");
  const expected = new Set(plan.flatMap(job => job.members));
  const faces = new Map(data.faces);
  assert.equal(faces.size, expected.size, "Outline manifest has wrong face count");
  const verified = new Set();
  for (const id of expected) {
    const job = faces.get(id);
    assert(job && path.basename(job.input) === `${id}.otf`, id);
    for (const file of [job.input, job.kanji, job.hangul]) {
      assert.equal(file, relativeFile(file));
      if (verified.has(file)) continue;
      assert.equal(hash(file), data.files[file], `Invalid outline input: ${file}`);
      verified.add(file);
    }
  }
  return faces;
}

if (import.meta.main) {
  const variant = process.argv[2];
  assert(["A", "C"].includes(variant), "Expected A or C");
  const plan = releasePlan(JSON.parse(fs.readFileSync("config.json", "utf8"))).filter(
    job => job.variant === variant,
  );
  const faces = readReleaseInputs(plan);
  const { publishPlan } = await import("./face-queue.mjs");
  await publishPlan(plan, id => faces.get(id));
}
