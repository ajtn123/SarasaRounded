// Decode every replacement against the input glyph's Type 2 program.
import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { index, parse, tag } from "./cff.mjs";
/** Validate expanded CFF programs and metrics for every member in source order. */
export function verifyPools(target, inputs) {
  return verifyFaces(FontIo.readSfntTtc(fs.readFileSync(target)), inputs.length, i =>
    FontIo.readSfntOtf(fs.readFileSync(inputs[i])),
  );
}
/** Verify a collection against a lazy face loader, optionally skipping duplicate trial outlines. */
export function verifyFaces(output, count, load, leaders) {
  assert.equal(output.length, count);
  const pools = new Map();
  let total = 0,
    replaced = 0;
  function bank(b, p) {
    const key = b.byteOffset + p;
    if (!pools.has(key)) pools.set(key, index(b, p).items);
    return pools.get(key);
  }
  for (const [i, font] of output.entries()) {
    const input = load(i);
    assert.equal(font.tables.size, input.tables.size);
    for (const [t, b] of input.tables) {
      if (t === tag) continue;
      const dest = font.tables.get(t);
      if (t === "head") {
        assert(b.subarray(0, 8).equals(dest.subarray(0, 8)));
        assert(b.subarray(12).equals(dest.subarray(12)));
      } else assert(b.equals(dest), t);
    }
    if (leaders && !leaders.includes(i)) continue;
    const ref = parse(input.tables.get(tag)),
      b = font.tables.get(tag);
    const top = index(b, index(b, b[2]).end);
    const global = bank(b, index(b, top.end).end);
    const programs = index(b, b.readUInt32BE(ref.csField)).items;
    assert.equal(ref.strings.items.length, programs.length);
    const sel = b.readUInt32BE(ref.sel);
    assert.equal(b[sel], 0);
    const dicts = index(b, b.readUInt32BE(ref.fd)).items.map(d => {
      const p = d.readUInt32BE(d.length - 5),
        len = d.at(-7) - 139;
      assert.equal(b[p + len - 1], 19);
      return { priv: b.subarray(p, p + len - 6), pool: bank(b, p + b.readUInt32BE(p + len - 5)) };
    });
    let range = ref.strings.end + 3;
    for (const [gid, s] of programs.entries()) {
      total++;
      if (gid >= ref.b.readUInt16BE(range + 3)) range += 3;
      const dict = dicts[b[sel + gid + 1]];
      assert(dict.priv.equals(ref.privates[ref.b[range + 2]]));
      const original = ref.strings.items[gid];
      if (original.equals(s)) continue;
      assert.equal(s.at(-1), 14);
      const op = s.at(-2);
      assert(op === 10 || op === 29);
      const pool = op === 10 ? dict.pool : global;
      assert(pool.length <= 33899);
      const v =
        s[0] === 28
          ? s.readInt16BE(1)
          : s[0] <= 246
            ? s[0] - 139
            : s[0] <= 250
              ? (s[0] - 247) * 256 + s[1] + 108
              : -(s[0] - 251) * 256 - s[1] - 108;
      const sub = pool[v + (pool.length < 1240 ? 107 : 1131)];
      assert.equal(sub.at(-1), 11);
      assert(sub.subarray(0, -1).equals(original.subarray(0, -1)));
      replaced++;
    }
  }
  console.log({ total, replaced });
}
