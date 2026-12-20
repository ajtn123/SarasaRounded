import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { writePooled } from "./collection/pools.mjs";
import { verifyPools } from "./collection/verify.mjs";

// A manifest avoids Windows command line limits for 180 input paths.
const { files, format, target, limit } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
if (format === "family") {
  // Different styles share little outline data. Keep the optimized CFFs.
  const read = f => FontIo.readSfntOtf(fs.readFileSync(f));
  const bytes = FontIo.writeSfntTtc(files.map(read));
  const faces = FontIo.readSfntTtc(bytes);
  assert.equal(faces.length, files.length);
  for (const [i, font] of faces.entries()) {
    const src = read(files[i]);
    assert.equal(src.tables.size, font.tables.size);
    for (const [t, b] of src.tables) {
      const dest = font.tables.get(t);
      if (t === "head") dest.copy(b, 8, 8, 12);
      assert(b.equals(dest), t);
    }
  }
  fs.writeFileSync(target, bytes);
} else {
  assert(["style", "all"].includes(format));
  writePooled(files, target, limit, format === "style");
  global.gc?.();
  verifyPools(target, files);
}
