// Regular SC experiment. Run with Node from the repository root.
// node tools/hint-trial.mjs prepare|hint|verify Mono|Gothic [B|C]
// node --max-old-space-size=12288 tools/hint-trial.mjs subr|check-subr Mono|Gothic A|C
// The hint stage requires AFDKO 5.0.1 (otfautohint and tx on PATH).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { hint, prepare, verify } from "./font-hint.mjs";
import { checkSubr } from "./verify-subr.mjs";

const [action, family, variant] = process.argv.slice(2);
assert(["Gothic", "Mono"].includes(family));
const root = "build/hint";
const name = `SarasaRounded${family}SC-Regular.otf`;
const base = path.join(root, "A", name);
const grouped = path.join(root, `grouped-${family}.otf`);
const exclude = path.join(root, `skip-${family}.txt`);
const raw = path.join(root, `${variant}-${family}-raw.otf`);
const out = path.join(root, variant ?? "C", name);
const params = {
  base,
  grouped,
  exclude,
  raw,
  out,
  family,
  variant,
  weight: "Regular",
  kanji: "build/kanji/SC-Regular.otf",
  hangul: "build/hangul/SC-Regular.otf",
  pass1: `build/radius-180/parts/${family}SC-Regular.otf`,
  report: path.join(root, `${variant}-${family}.json`),
};
if (action === "prepare") {
  fs.mkdirSync(path.dirname(base), { recursive: true });
  fs.copyFileSync(`build/radius-180/OTF/${name}`, base);
  await prepare(params);
} else if (action === "hint") hint(params);
else if (action === "verify") await verify(params);
else if (action === "subr" || action === "check-subr") {
  assert(["A", "C"].includes(variant));
  const target = path.join(root, "subr", variant, name);
  if (action === "subr") {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const result = spawnSync(
      process.execPath,
      [...process.execArgv, "make/pass2/subroutinize.mjs", out, target],
      { stdio: "inherit" },
    );
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
  }
  await checkSubr(out, target);
} else throw new Error("Unknown action");
