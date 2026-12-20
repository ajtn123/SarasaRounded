// Experimental nested CFF ranges for the 18 Regular upright faces.
// node --max-old-space-size=8192 tools/otc-six.mjs A|C length|gain|dual|dualall|dual64
import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { baseline, dir, encode, index, layout, leaders, parse, tag } from "./otc-six-common.mjs";

const [, , variant, method] = process.argv;
const wide = method === "dualall" || method === "dual64";
const dual = method === "dual" || wide;
assert(["A", "C"].includes(variant) && (dual || ["length", "gain"].includes(method)));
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
if (!dual) fs.writeFileSync(`${dir}/${variant}-base.otc`, base);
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
// The wide trials cross the bias threshold and exercise negative shortints.
// Each INDEX entry costs 4 bytes. A call including endchar costs 3..5.
const gain = ({ count, s }) => (count - 1) * s.length - 4 - count * 5;
// At least two distinct CFFs must benefit, regardless of how many faces
// reuse a table. Duplicate programs inside a CFF still count as calls.
const candidates = [...entries.values()].filter(x => (x.mask & (x.mask - 1)) !== 0 && gain(x) > 0);
const limit = method === "dual64" ? 65535 : wide ? Math.ceil(candidates.length / 2) : 33899;
const bias = wide ? 32768 : 1131;
assert(limit >= 33899 && limit <= 65535);
console.log(
  "candidates",
  candidates.length,
  "all six",
  candidates.filter(x => x.mask === 63).length,
);
candidates.sort(
  method === "length" ? (a, b) => b.s.length - a.s.length : (a, b) => gain(b) - gain(a),
);
const selected = candidates.slice(0, dual ? 2 * limit : limit);
const capacity = dual ? 2 * limit : limit;
assert(wide ? selected.length === candidates.length : selected.length === capacity);
const slots = Array.from({ length: capacity }, (_, i) => i);
if (method !== "length") {
  selected.sort((a, b) => b.count - a.count);
  // In the full-capacity stress test exercise both extreme operands in
  // each pool as well as all compact operands. Pad unused slots with return.
  const cost = i => {
    const n = i % limit;
    if (method === "dual64" && (n === 0 || n === limit - 1)) return 1132;
    return Math.abs(n - bias);
  };
  slots.sort((a, b) => cost(a) - cost(b));
}
const ids = new Map();
const programs = Array(capacity).fill(Buffer.from([11]));
for (const [i, { s }] of selected.entries()) {
  ids.set(key(s), slots[i]);
  const sub = Buffer.from(s);
  sub[sub.length - 1] = 11;
  programs[slots[i]] = sub;
}
const subs = encode(programs.slice(0, limit));
const globals = dual ? encode(programs.slice(limit)) : Buffer.alloc(0);
console.log({
  shared: ids.size,
  limit,
  padding: capacity - ids.size,
  calls: selected.reduce((n, x) => n + x.count, 0),
  local: subs.length,
  global: globals.length,
});
function rewrite(g, cs) {
  const calls = g.strings.items.map(s => {
    const i = ids.get(key(s));
    if (i === undefined) return s;
    const v = (i % limit) - bias;
    const op = i >= limit ? 29 : 10;
    if (Math.abs(v) <= 107) return Buffer.from([139 + v, op, 14]);
    if (Math.abs(v) <= 1131) {
      const m = Math.abs(v) - 108;
      return Buffer.from([(v < 0 ? 251 : 247) + (m >> 8), m & 255, op, 14]);
    }
    return Buffer.from([28, (v >> 8) & 255, v & 255, op, 14]);
  });
  const chars = encode(calls);
  const delta = cs + chars.length - g.strings.end;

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
    chars,
    g.b.subarray(g.strings.end, g.b.readUInt32BE(g.fd)),
    encode(fds),
    ...privates,
  ]);
  assert.equal(bytes.length + cs, cursor);
  return { bytes, pointers, delta, cs };
}
// A CFF Global Subrs INDEX immediately follows its String INDEX.
// Extend each String INDEX by one unreferenced SID covering the following
// headers, so all six end at the very same Global Subrs INDEX.
function dualLayout() {
  const align = n => (n + 3) & ~3;
  let end = 0;
  const headers = groups.map(g => {
    const top = index(g.b, index(g.b, g.b[2]).end);
    const strings = index(g.b, top.end);
    const charset = strings.end + 2;
    assert.equal(g.b.readUInt32BE(g.charsetField), charset);
    const suffix = encode([...strings.items, Buffer.alloc(0)]);
    const bytes = Buffer.concat([g.b.subarray(0, top.end), suffix]);
    const last = top.end + 3 + 4 * (strings.items.length + 1);
    const start = end;
    end += align(bytes.length + 1);
    return { bytes, last, start, charset };
  });
  const globalStart = end;
  end += globals.length;
  const parts = headers.map(({ start, bytes, last, charset }, i) => {
    const g = groups[i];
    bytes.writeUInt32BE(bytes.readUInt32BE(last) + globalStart - start - bytes.length, last);
    const pre = g.b.subarray(charset, g.cs);
    bytes.writeUInt32BE(end - start, g.charsetField);
    const part = rewrite(g, end - start + pre.length);
    bytes.writeUInt32BE(part.cs, g.csField);
    for (const field of [g.fd, g.sel])
      bytes.writeUInt32BE(g.b.readUInt32BE(field) + part.delta, field);
    const body = end;
    end += pre.length + part.bytes.length;
    return { ...part, start, body, pre };
  });
  const pool = end;
  const data = Buffer.alloc(pool + subs.length);
  globals.copy(data, globalStart);
  subs.copy(data, pool);
  for (const [i, { start, body, bytes, pointers, pre }] of parts.entries()) {
    headers[i].bytes.copy(data, start);
    pre.copy(data, body);
    bytes.copy(data, body + pre.length);
    for (const p of pointers) data.writeUInt32BE(pool - start - p.start, start + p.offset);
  }
  return { data, parts, pool };
}
function localLayout() {
  const parts = groups.map(g => rewrite(g, g.cs));
  for (const [i, part] of parts.entries()) {
    const g = groups[i];
    part.bytes = Buffer.concat([g.b.subarray(0, g.cs), part.bytes]);
    for (const field of [g.fd, g.sel])
      part.bytes.writeUInt32BE(g.b.readUInt32BE(field) + part.delta, field);
  }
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
  return { data, parts, pool };
}
const { data, parts, pool } = dual ? dualLayout() : localLayout();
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
      const top = index(cff, index(cff, cff[2]).end);
      const global = index(cff, index(cff, top.end).end);
      assert.equal(subrs.items.length, limit);
      assert.equal(global.items.length, dual ? limit : 0);
      const cs = cff.readUInt32BE(groups[group].csField);
      assert.equal(cs, parts[group].cs);
      const programs = index(cff, cs);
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
        assert([10, 29].includes(s.at(-2)));
        assert.equal(s.at(-1), 14);
        const sub = (s.at(-2) === 29 ? global : subrs).items[v + bias];
        assert.equal(sub.at(-1), 11);
        assert(sub.subarray(0, -1).equals(old.subarray(0, -1)));
      }
    }
    result.writeUInt32BE(sums.get(start), r + 4);
  }
}

assert.equal(sums.size, 6);
const file = `${dir}/${variant}-${method === "gain" ? "shared" : method}.otc`;
fs.writeFileSync(file, result);
console.log({ file, base: base.length, bytes: result.length, saved: base.length - result.length });
