import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { verifyFaces, verifyPools } from "./collection/verify.mjs";
import { dir, leaders } from "./otc-six-common.mjs";

const mode = process.argv[2];
assert(["A", "C", "all"].includes(mode));
if (mode === "all") {
  const folder = "build/radius-180/OTF";
  verifyPools(
    `${dir}/A-180-pools.otc`,
    fs
      .readdirSync(folder)
      .filter(f => f.endsWith(".otf"))
      .sort()
      .map(f => `${folder}/${f}`),
  );
} else {
  const load = s => FontIo.readSfntTtc(fs.readFileSync(`${dir}/${mode}-${s}.otc`));
  const base = load("base");
  verifyFaces(load("triple"), 18, i => base[i], leaders);
}
