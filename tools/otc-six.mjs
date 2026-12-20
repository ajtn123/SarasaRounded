// Experimental nested CFF ranges for the 18 Regular upright faces.
// node --max-old-space-size=8192 tools/otc-six.mjs A|C length|gain
import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { baseline, dir, encode, index, layout, leaders, parse, tag } from "./otc-six-common.mjs";

const [, , variant, method] = process.argv;
assert(["A", "C"].includes(variant) && ["length", "gain"].includes(method));
const { fonts, bytes } = baseline();
if (variant === "C") {
  const tables = leaders.map((i, n) => {
    const root = `${dir}/C${n}`;
    const file = `${root}/canonical.otf`;
    const base = FontIo.writeSfntOtf(fonts[i]);
    assert(base.equals(fs.readFileSync(`${root}/base.otf`)));
    assert.deepEqual(JSON.parse(fs.readFileSync(`${root}/verified.json`)), [
      base.length,
      fs.statSync(file).size,
    ]);
    return FontIo.readSfntOtf(fs.readFileSync(file)).tables.get(tag);
  });
  for (const [i, n] of layout.entries()) fonts[i].tables.set(tag, tables[n]);
}
const base = variant === "A" ? bytes : FontIo.writeSfntTtc(fonts);
fs.writeFileSync(`${dir}/${variant}-base.otc`, base);
const groups = leaders.map(i => parse(fonts[i].tables.get(tag)));
const key = s => s.toString("base64");
const entries = new Map();
for (const [i, g] of groups.entries()) {
  for (const s of g.strings.items) {
    const k = key(s);
    if (!entries.has(k)) entries.set(k, { s, count: 0, mask: 0 });
    const item = entries.get(k);
    item.mask |= 1 << i;
    item.count++;
  }
}
// Keep the Type 2 bias at 1131. Large negative shortints fail on OTS 9.2.
// Each INDEX entry costs 4 bytes. A call including endchar costs 3..5.
const bias = 1131,
  limit = 33899;
const gain = ({ count, s }) => (count - 1) * s.length - 4 - count * 5;
// At least two distinct CFFs must benefit, regardless of how many faces
// reuse a table. Duplicate programs inside a CFF still count as calls.
const candidates = [...entries.values()].filter(x => (x.mask & (x.mask - 1)) !== 0 && gain(x) > 0);
assert(candidates.length >= limit);
console.log(
  "candidates",
  candidates.length,
  "all six",
  candidates.filter(x => x.mask === 63).length,
);
candidates.sort(
  method === "length" ? (a, b) => b.s.length - a.s.length : (a, b) => gain(b) - gain(a),
);
const selected = candidates.slice(0, limit);
const slots = Array.from({ length: limit }, (_, i) => i);
if (method === "gain") {
  // Assign the 215 one-byte operands and then 2048 two-byte operands
  // to the most frequent programs.
  selected.sort((a, b) => b.count - a.count);
  slots.sort((a, b) => Math.abs(a - bias) - Math.abs(b - bias));
}
const shared = [];
for (const [i, item] of selected.entries()) shared[slots[i]] = item.s;
console.log(
  "calls",
  selected.reduce((n, x) => n + x.count, 0),
);
const ids = new Map(shared.map((s, i) => [key(s), i]));
const subs = encode(
  shared.map(s => {
    const sub = Buffer.from(s);
    sub[sub.length - 1] = 11;
    return sub;
  }),
);
console.log("candidates", candidates.length, "shared", shared.length, "pool", subs.length);
function rewrite(g) {
  const calls = g.strings.items.map(s => {
    const i = ids.get(key(s));
    if (i === undefined) return s;
    const v = i - bias;
    if (Math.abs(v) <= 107) return Buffer.from([139 + v, 10, 14]);
    if (Math.abs(v) <= 1131) {
      const m = Math.abs(v) - 108;
      return Buffer.from([(v < 0 ? 251 : 247) + (m >> 8), m & 255, 10, 14]);
    }
    return Buffer.from([28, (v >> 8) & 255, v & 255, 10, 14]);
  });
  const chars = encode(calls);
  const delta = g.cs + chars.length - g.strings.end;

  const fds = g.fds.items.map(item => Buffer.from(item));
  const fdStart = g.b.readUInt32BE(g.fd) + delta;
  let cursor = fdStart + encode(fds).length;
  const pointers = [];
  const privates = g.privates.map((priv, i) => {
    const bytes = Buffer.concat([priv, Buffer.from([29, 0, 0, 0, 0, 19])]);
    const item = fds[i];
    item[item.length - 7] = 139 + bytes.length;
    item.writeUInt32BE(cursor, item.length - 5);
    pointers.push({ start: cursor, offset: cursor + priv.length + 1 });
    cursor += bytes.length;
    return bytes;
  });
  const bytes = Buffer.concat([
    g.b.subarray(0, g.cs),
    chars,
    g.b.subarray(g.strings.end, g.b.readUInt32BE(g.fd)),
    encode(fds),
    ...privates,
  ]);
  assert.equal(bytes.length, cursor);
  for (const field of [g.fd, g.sel]) bytes.writeUInt32BE(g.b.readUInt32BE(field) + delta, field);
  return { bytes, pointers };
}
// Each prefix starts on a 4-byte boundary. Every private DICT points
// forward to the same Local Subrs INDEX, just inside its own CFF range.
const parts = groups.map(rewrite);
let pool = 0;
for (const part of parts) {
  part.start = pool;
  pool = (pool + part.bytes.length + 3) & ~3;
}
const data = Buffer.alloc(pool + subs.length);
subs.copy(data, pool);
for (const { bytes, start, pointers } of parts) {
  for (const p of pointers) bytes.writeUInt32BE(pool - start - p.start, p.offset);
  bytes.copy(data, start);
}
const slices = fonts.map((f, i) => {
  const start = parts[layout[i]].start;
  const tables = new Map();
  for (const [t, b] of f.tables)
    tables.set(
      t,
      t === tag
        ? { data, start, length: data.length - start }
        : { data: b, start: 0, length: b.length },
    );
  return { version: f.version, tables };
});
const result = FontIo.writeSfntTtcFromTableSlices(slices);
// The slice writer emits a whole-blob checksum. Each directory needs its own.
const sums = new Map();
for (let i = 0; i < fonts.length; i++) {
  const dir = result.readUInt32BE(12 + 4 * i);
  for (let j = 0; j < result.readUInt16BE(dir + 4); j++) {
    const r = dir + 12 + 16 * j;
    if (result.toString("ascii", r, r + 4) !== tag) continue;
    const start = result.readUInt32BE(r + 8),
      length = result.readUInt32BE(r + 12);
    if (!sums.has(start)) {
      let n = 0;
      for (let p = start; p < start + length; p += 4) n = (n + result.readUInt32BE(p)) >>> 0;
      sums.set(start, n);
      const cff = result.subarray(start, start + length);

      const group = layout[i];
      const offsets = parts[group].pointers.map(p => p.start + cff.readUInt32BE(p.offset));
      assert(offsets.every(x => x === pool - parts[group].start));
      const subrs = index(cff, offsets[0]);
      const programs = index(cff, groups[group].cs);
      assert.equal(programs.items.length, groups[group].strings.items.length);
      assert.equal(subrs.end, cff.length);
      for (const [k, s] of programs.items.entries()) {
        const old = groups[group].strings.items[k];
        if (s.equals(old)) continue;
        const v =
          s[0] === 28
            ? s.readInt16BE(1)
            : s[0] <= 246
              ? s[0] - 139
              : s[0] <= 250
                ? (s[0] - 247) * 256 + s[1] + 108
                : -(s[0] - 251) * 256 - s[1] - 108;
        assert.equal(s.at(-2), 10);
        assert.equal(s.at(-1), 14);
        const sub = subrs.items[v + bias];
        assert.equal(sub.at(-1), 11);
        assert(sub.subarray(0, -1).equals(old.subarray(0, -1)));
      }
    }
    result.writeUInt32BE(sums.get(start), r + 4);
  }
}

assert.equal(sums.size, 6);
const file = `${dir}/${variant}-${method === "gain" ? "shared" : "length"}.otc`;
fs.writeFileSync(file, result);
console.log({ file, base: base.length, bytes: result.length, saved: base.length - result.length });
