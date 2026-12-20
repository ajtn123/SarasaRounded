// Experimental Regular A only. No hints, existing subroutines or multiple FDs.
// node tools/otc-share.mjs [maximum shared subroutines]
import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

const root = "build/otc-trial";
// At 33900 entries the Type 2 bias jumps from 1131 to 32768. Staying
// below this threshold avoids negative shortint operands in OTS 9.2.0.
const limit = Number(process.argv[2] ?? 33899);
assert(Number.isInteger(limit) && limit > 0 && limit <= 65535);
const out = `${root}/share${limit}`;
fs.mkdirSync(out, { recursive: true });
const tag = "CFF ";
const save = (name, b) => {
  fs.writeFileSync(`${out}/${name}.otc`, b);
  console.log(name, b.length);
};
function index(b, offset) {
  const n = b.readUInt16BE(offset);
  if (!n) return { items: [], end: offset + 2 };
  const w = b[offset + 2];
  const start = offset + 3 + w * (n + 1) - 1;
  const pos = i => start + b.readUIntBE(offset + 3 + i * w, w);
  assert.equal(pos(0), start + 1);
  const items = Array.from({ length: n }, (_, i) => b.subarray(pos(i), pos(i + 1)));
  return { items, end: pos(n) };
}
function encode(items) {
  const header = Buffer.alloc(3 + (items.length + 1) * 4);
  header.writeUInt16BE(items.length);
  header[2] = 4;
  let offset = 1;
  for (const [i, b] of items.entries()) {
    header.writeUInt32BE(offset, 3 + 4 * i);
    offset += b.length;
  }
  header.writeUInt32BE(offset, 3 + 4 * items.length);
  return Buffer.concat([header, ...items]);
}
function parse(b) {
  assert.equal(b[0], 1);
  const names = index(b, b[2]);
  const top = index(b, names.end);
  const global = index(b, index(b, top.end).end);
  assert.equal(global.items.length, 0);
  const d = top.items[0];
  const field = opcode => {
    const i = d.lastIndexOf(Buffer.from(opcode)) - 5;
    assert.equal(d[i], 29);
    return d.byteOffset - b.byteOffset + i + 1;
  };
  const cs = b.readUInt32BE(field([17]));
  const fd = field([12, 36]),
    sel = field([12, 37]);
  const strings = index(b, cs);
  assert.equal(strings.end, b.readUInt32BE(sel));
  const fds = index(b, b.readUInt32BE(fd));
  assert.equal(fds.items.length, 1);
  assert.equal(fds.items[0].at(-1), 18);
  assert.equal(b[fds.end - 7], 142);
  assert.equal(b[fds.end - 6], 29);
  assert.equal(b.readUInt32BE(fds.end - 5), fds.end);
  assert.equal(b.subarray(fds.end).toString("hex"), "fa7c14");
  for (const s of strings.items) assert.equal(s.at(-1), 14);
  return { b, cs, fd, sel, priv: fds.end, strings };
}
const collections = ["China2", "JKCL2"].map(n =>
  FontIo.readSfntTtc(fs.readFileSync(`${root}/${n}.otc`)),
);
const fonts = collections.flat();
const groups = collections.map(faces => {
  const cff = faces[0].tables.get(tag);
  for (const f of faces) assert(cff.equals(f.tables.get(tag)));
  return parse(cff);
});
save("base", FontIo.writeSfntTtc(fonts));
const key = b => b.toString("base64");
const sets = groups.map(g => new Set(g.strings.items.map(key)));
const candidates = [...sets[0]]
  .filter(k => sets[1].has(k))
  .map(k => Buffer.from(k, "base64"))
  .filter(b => b.length > 14)
  .sort((a, b) => b.length - a.length);
const shared = candidates.slice(0, limit);
const bias = shared.length < 1240 ? 107 : shared.length < 33900 ? 1131 : 32768;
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
  const priv = g.priv + delta;
  const bytes = Buffer.concat([
    g.b.subarray(0, g.cs),
    chars,
    g.b.subarray(g.strings.end),
    Buffer.from([29, 0, 0, 0, 0, 19]),
  ]);
  for (const field of [g.fd, g.sel]) bytes.writeUInt32BE(g.b.readUInt32BE(field) + delta, field);
  bytes[priv - 7] = 139 + 9;
  bytes.writeUInt32BE(priv, priv - 5);
  return { bytes, priv };
}
const parts = groups.map(rewrite);
function point({ bytes, priv }, end) {
  const b = Buffer.from(bytes);
  b.writeUInt32BE(end - priv, priv + 4);
  return b;
}
// Physical layout: [A prefix][padding][B prefix][one Local Subrs INDEX].
// A's table spans B. This overlap is experimental and readers may reject it.
const headA = (parts[0].bytes.length + 3) & ~3;
const pool = headA + parts[1].bytes.length;
const data = Buffer.concat([
  point(parts[0], pool),
  Buffer.alloc(headA - parts[0].bytes.length),
  point(parts[1], parts[1].bytes.length),
  subs,
]);
const slices = [];
for (const [i, faces] of collections.entries()) {
  const start = i ? headA : 0;
  const { bytes } = parts[i];
  const standalone = Buffer.concat([point(parts[i], bytes.length), subs]);
  for (const f of faces) {
    f.tables.set(tag, standalone);
    const tables = new Map();
    for (const [t, b] of f.tables)
      tables.set(
        t,
        t === tag
          ? { data, start, length: data.length - start }
          : { data: b, start: 0, length: b.length },
      );
    slices.push({ version: f.version, tables });
  }
}
save("control", FontIo.writeSfntTtc(fonts));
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
      const priv = parts[sums.size - 1].priv;
      const subrs = index(cff, priv + cff.readUInt32BE(priv + 4));
      const programs = index(cff, groups[sums.size - 1].cs);
      assert.equal(subrs.end, cff.length);
      for (const [k, s] of programs.items.entries()) {
        const old = groups[sums.size - 1].strings.items[k];
        if (s.equals(old)) continue;
        const v =
          s[0] === 28
            ? s.readInt16BE(1)
            : s[0] <= 246
              ? s[0] - 139
              : s[0] <= 250
                ? (s[0] - 247) * 256 + s[1] + 108
                : -(s[0] - 251) * 256 - s[1] - 108;
        const sub = subrs.items[v + bias];
        assert.equal(sub.at(-1), 11);
        assert(sub.subarray(0, -1).equals(old.subarray(0, -1)));
      }
    }
    result.writeUInt32BE(sums.get(start), r + 4);
  }
}
assert.equal(sums.size, 2);
save("shared", result);
