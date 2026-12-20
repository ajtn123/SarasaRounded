import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { encode, index, parse, tag } from "../../tools/collection/cff.mjs";

/** Scan canonical Type 2 instructions, keeping masks and their variable-length data inline. */
export function scan(s, visit) {
  let operands = 0,
    stems = 0,
    start = 0;
  for (let i = 0; i < s.length; ) {
    const op = s[i++];
    if (op >= 32 || op === 28) {
      operands++;
      if (op === 28) i += 2;
      else if (op === 255) i += 4;
      else if (op >= 247) i++;
      continue;
    }
    if (op === 1 || op === 3 || op === 18 || op === 23 || op === 19 || op === 20) {
      stems += operands >> 1;
      if (op === 19 || op === 20) i += (stems + 7) >> 3;
    } else if (op === 12) {
      const esc = s[i++];
      assert(esc >= 34 && esc <= 37);
      visit(start, i);
    } else if (op !== 14) {
      assert([4, 5, 6, 7, 8, 21, 22, 24, 25, 26, 27, 30, 31].includes(op), String(op));
      visit(start, i);
    }
    start = i;
    operands = 0;
  }
  assert.equal(start, s.length);
}

/** Rank exact, stack-neutral drawing sequences by bytes saved per INDEX entry. */
function dictionary(items, limit) {
  const counts = new Map();
  for (const s of items)
    scan(s, (a, b) => {
      if (b - a < 5) return;
      const key = s.toString("latin1", a, b);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
  const list = [];
  for (const [key, n] of counts) {
    const gain = (key.length - 4) * n - key.length - 5;
    if (gain > 0) list.push({ key, n, gain });
  }
  list.sort((a, b) => b.gain - a.gain);
  list.length = Math.min(limit, list.length);
  const bias = list.length < 1240 ? 107 : 1131;
  const slots = list.map((_, i) => i).sort((a, b) => Math.abs(a - bias) - Math.abs(b - bias));
  const subs = [],
    calls = new Map();
  list.sort((a, b) => b.n - a.n);
  for (const [j, { key }] of list.entries()) {
    const i = slots[j],
      v = i - bias,
      m = Math.abs(v) - 108;
    subs[i] = Buffer.from(`${key}\x0b`, "latin1");
    calls.set(
      key,
      Buffer.from(
        m < 0
          ? [v + 139, 29]
          : m < 1024
            ? [(v < 0 ? 251 : 247) + (m >> 8), m & 255, 29]
            : [28, v >> 8, v & 255, 29],
      ),
    );
  }
  return { subs, calls };
}

/** Change only Global Subrs and CharStrings. Relocate all affected absolute DICT offsets. */
export function compact(b, limit = 33899) {
  assert(Number.isInteger(limit) && limit > 0 && limit <= 33899);
  const g = parse(b);
  const { subs, calls } = dictionary(g.strings.items, limit);
  if (!subs.length) return b;
  const globals = encode(subs);
  const chars = encode(
    g.strings.items.map(s => {
      let p = 0,
        start = 0;
      const out = Buffer.allocUnsafe(s.length);
      scan(s, (a, b) => {
        if (b - a < 5) return;
        const call = calls.get(s.toString("latin1", a, b));
        if (!call) return;
        p += s.copy(out, p, start, a);
        p += call.copy(out, p);
        start = b;
      });
      p += s.copy(out, p, start);
      return out.subarray(0, p);
    }),
  );
  const charset = b.readUInt32BE(g.charsetField);
  const shift = globals.length - 2;
  const delta = shift + chars.length - (g.strings.end - g.cs);
  if (delta >= 0) return b;
  assert.equal(b.readUInt16BE(charset - 2), 0);
  const result = Buffer.concat([
    b.subarray(0, charset - 2),
    globals,
    b.subarray(charset, g.cs),
    chars,
    b.subarray(g.strings.end),
  ]);
  for (const f of [g.charsetField, g.csField]) result.writeUInt32BE(b.readUInt32BE(f) + shift, f);
  for (const f of [g.sel, g.fd]) result.writeUInt32BE(b.readUInt32BE(f) + delta, f);
  for (const item of index(result, result.readUInt32BE(g.fd)).items) {
    const pos = item.length - 5;
    item.writeUInt32BE(item.readUInt32BE(pos) + delta, pos);
  }
  return result;
}
if (import.meta.main) {
  const [, , input, output, limit = "33899"] = process.argv;
  const sfnt = FontIo.readSfntOtf(fs.readFileSync(input));
  sfnt.tables.set(tag, compact(sfnt.tables.get(tag), Number(limit)));
  fs.writeFileSync(output, FontIo.writeSfntOtf(sfnt));
  console.log({
    output,
    bytes: fs.statSync(output).size,
    seconds: process.uptime(),
    maxRSSKiB: process.resourceUsage().maxRSS,
  });
}
