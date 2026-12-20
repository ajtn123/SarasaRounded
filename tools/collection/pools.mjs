import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { encode, index, parse, tag } from "./cff.mjs";

const key = b => b.toString("base64");
const align = n => (n + 3) & ~3;

// Split the original FD selection by local pool. Keep the exact original
// private dictionary (hint zones, stem widths, etc.) for every clone.
function body(g, cs, lookup) {
  const n = g.strings.items.length;
  const src = g.b.subarray(g.strings.end, g.b.readUInt32BE(g.fd));
  assert.equal(src[0], 3);
  assert.equal(src.readUInt16BE(src.length - 2), n);
  const fd = new Uint8Array(n);
  for (let r = 3; r < src.length - 2; r += 3)
    fd.fill(src[r + 2], src.readUInt16BE(r), src.readUInt16BE(r + 3));
  const dicts = [],
    links = [],
    ids = new Map();
  const select = Buffer.alloc(n + 1);
  let last = 0;
  const calls = g.strings.items.map((s, i) => {
    const ref = lookup(s);
    if (ref && ref.bank >= 0) last = ref.bank;
    const k = last * g.fds.items.length + fd[i];
    if (!ids.has(k)) {
      ids.set(k, dicts.length);
      dicts.push(Buffer.from(g.fds.items[fd[i]]));
      links.push({ bank: last, priv: g.privates[fd[i]] });
    }
    select[i + 1] = ids.get(k);
    return ref?.call ?? (Buffer.isBuffer(s) ? s : Buffer.from(s.key, "base64"));
  });
  assert(dicts.length <= 256);
  const chars = encode(calls);
  const sel = cs + chars.length;
  const arr = sel + select.length;
  let start = arr + encode(dicts).length;
  const privs = links.map((p, i) => {
    const item = dicts[i];
    const bytes = Buffer.concat([p.priv, Buffer.from([29, 0, 0, 0, 0, 19])]);
    item[item.length - 7] = 139 + bytes.length;
    item.writeUInt32BE(start, item.length - 5);
    p.start = start;
    p.pos = start + p.priv.length + 1;
    start += bytes.length;
    return bytes;
  });
  return { cs, sel, arr, links, bytes: Buffer.concat([chars, select, encode(dicts), ...privs]) };
}

/** Allocate short Type 2 operands to frequently reused complete programs. */
function pack(entries, global, limit = 33899) {
  const list = [...entries.values()].filter(
    x => x.count > 1 && (x.count - 1) * x.len > 4 + 5 * x.count,
  );
  list.sort((a, b) => b.count - a.count);
  const count = Math.ceil(list.length / limit);
  if (global && count !== 3) return null;
  assert(count > 0, "No shareable glyph programs");
  const banks = Array.from({ length: count }, () => []);
  for (const [i, x] of list.entries()) banks[global ? i % count : Math.floor(i / limit)].push(x);
  console.log(
    "programs",
    list.length,
    "pools",
    banks.map(b => b.length),
  );
  return banks.map((bank, j) => {
    const bias = bank.length < 1240 ? 107 : 1131;
    const slots = bank.map((_, i) => i).sort((a, b) => Math.abs(a - bias) - Math.abs(b - bias));
    const programs = [];
    for (const [k, x] of bank.entries()) {
      const id = slots[k],
        v = id - bias;
      const s = Buffer.from(x.key, "base64");
      s[s.length - 1] = 11;
      programs[id] = s;
      x.bank = global && j === 2 ? -1 : j;
      const op = x.bank < 0 ? 29 : 10;
      const m = Math.abs(v) - 108;
      x.call =
        m < 0
          ? Buffer.from([139 + v, op, 14])
          : m < 1024
            ? Buffer.from([(v < 0 ? 251 : 247) + (m >> 8), m & 255, op, 14])
            : Buffer.from([28, v >> 8, v & 255, op, 14]);
    }
    return encode(programs);
  });
}

/** Intern whole Type 2 programs, counting a repeated GID in every physical input. */
export function register(entries, g) {
  return g.strings.items.map(s => {
    const k = key(s);
    let x = entries.get(k);
    if (!x) {
      x = { key: k, count: 0, len: s.length };
      entries.set(k, x);
    }
    x.count++;
    return x;
  });
}
/** Make one shared global and two local pools across all faces of one style. */
export function assemble(groups, entries, global, limit = 33899) {
  const banks = pack(entries, global, limit);
  if (!banks) return null;
  const globals = global ? banks.pop() : Buffer.from([0, 0]);
  let end = 0;
  const heads = groups.map(g => {
    const top = index(g.b, index(g.b, g.b[2]).end);
    const strings = index(g.b, top.end);
    const pre = g.b.subarray(strings.end + 2, g.cs);
    assert.equal(g.b.readUInt32BE(g.charsetField), strings.end + 2);
    const bytes = Buffer.concat([
      g.b.subarray(0, top.end),
      encode([...strings.items, Buffer.alloc(0)]),
    ]);
    const start = end;
    end += align(bytes.length + 1);
    return { start, bytes, pre, last: top.end + 3 + 4 * (strings.items.length + 1) };
  });
  const globalStart = end;
  end += globals.length;
  const parts = heads.map(({ start, bytes, pre, last }, i) => {
    const g = groups[i];
    bytes.writeUInt32BE(bytes.readUInt32BE(last) + globalStart - start - bytes.length, last);
    const p = body(g, end - start + pre.length, s => entries.get(key(s)));
    bytes.writeUInt32BE(end - start, g.charsetField);
    bytes.writeUInt32BE(p.cs, g.csField);
    bytes.writeUInt32BE(p.sel, g.sel);
    bytes.writeUInt32BE(p.arr, g.fd);
    const pos = end;
    end += pre.length + p.bytes.length;
    return { ...p, pos, start };
  });
  const offsets = banks.map(b => {
    const pos = end;
    end += b.length;
    return pos;
  });
  const data = Buffer.alloc(end);
  globals.copy(data, globalStart);
  for (const [i, b] of banks.entries()) b.copy(data, offsets[i]);
  for (const [i, p] of parts.entries()) {
    heads[i].bytes.copy(data, p.start);
    heads[i].pre.copy(data, p.pos);
    p.bytes.copy(data, p.start + p.cs);
    for (const l of p.links)
      data.writeUInt32BE(offsets[l.bank] - p.start - l.start, p.start + l.pos);
  }
  return parts.map(p => ({ data, start: p.start, length: end - p.start }));
}
/** Serialize table slices and recompute each overlapping CFF checksum. */
export function save(name, fonts, ranges, write = true, output, large = false) {
  const slices = fonts.map((f, i) => {
    const tables = new Map();
    for (const [t, b] of f.tables)
      if (t !== tag) tables.set(t, { data: b, start: 0, length: b.length });
    tables.set(tag, ranges[i]);
    return { version: f.version, tables };
  });
  // With 180 faces the slice writer would hash the same half-gigabyte
  // buffer 180 times. Reserve the records and append the shared data once.
  if (large) {
    const empty = { data: Buffer.alloc(0), start: 0, length: 0 };
    for (const slice of slices) slice.tables.set(tag, empty);
  }
  const prefix = FontIo.writeSfntTtcFromTableSlices(slices);
  const data = ranges[0].data;
  const result = large ? Buffer.concat([prefix, data], prefix.length + align(data.length)) : prefix;
  const records = [];
  for (let i = 0; i < fonts.length; i++) {
    const d = result.readUInt32BE(12 + 4 * i);
    for (let j = 0; j < result.readUInt16BE(d + 4); j++) {
      const r = d + 12 + 16 * j;
      if (result.toString("ascii", r, r + 4) === tag) {
        if (large) {
          assert(ranges[i].data === data);
          result.writeUInt32BE(prefix.length + ranges[i].start, r + 8);
          result.writeUInt32BE(ranges[i].length, r + 12);
        }
        records.push({ r, start: result.readUInt32BE(r + 8), len: result.readUInt32BE(r + 12) });
      }
    }
  }
  assert.equal(records.length, fonts.length);
  const sums = new Map();
  for (const { r, start, len } of records.sort((a, b) => b.start - a.start)) {
    const end = align(start + len);
    let [p, n] = sums.get(end) ?? [end, 0];
    while (p > start) {
      p -= 4;
      n = (n + result.readUInt32BE(p)) >>> 0;
    }
    result.writeUInt32BE(n, r + 4);
    sums.set(end, [start, n]);
  }
  console.log(name, result.length);
  if (write) fs.writeFileSync(output, result);
  return result.length;
}
// Keep the original GIDs and all non-CFF tables. Intern the program data
// before retaining the faces, to avoid keeping the 4.96 GB of OTFs live.
function loadFace(file, entries) {
  const font = FontIo.readSfntOtf(fs.readFileSync(file));
  const g = parse(font.tables.get(tag));

  font.tables.delete(tag);
  for (const [t, b] of font.tables) font.tables.set(t, Buffer.from(b));
  const items = register(entries, g);
  const b = Buffer.concat([
    g.b.subarray(0, g.cs),
    g.b.subarray(g.strings.end, g.b.readUInt32BE(g.fd)),
  ]);
  b.writeUInt32BE(b.length, g.fd);
  return {
    font,
    g: {
      ...g,
      b,
      strings: { items, end: g.cs },
      fds: { items: g.fds.items.map(x => Buffer.from(x)) },
      privates: g.privates.map(x => Buffer.from(x)),
    },
  };
}
/** Preserve face-specific offsets while sharing local pools across the collection. */
export function localCollection(name, files, write, output, limit) {
  const entries = new Map();
  const faces = files.map(f => loadFace(f, entries));
  const banks = pack(entries, false, limit);
  let end = 0;
  const parts = faces.map(({ g }) => {
    const p = body(g, g.cs, x => x);
    const header = g.b.subarray(0, g.cs);
    header.writeUInt32BE(p.sel, g.sel);
    header.writeUInt32BE(p.arr, g.fd);
    const start = end;
    end += align(header.length + p.bytes.length);
    return { ...p, start, header };
  });
  const offsets = banks.map(b => {
    const pos = end;
    end += b.length;
    return pos;
  });
  const data = Buffer.alloc(end);
  for (const [i, b] of banks.entries()) b.copy(data, offsets[i]);
  for (const p of parts) {
    p.header.copy(data, p.start);
    p.bytes.copy(data, p.start + p.cs);
    for (const l of p.links)
      data.writeUInt32BE(offsets[l.bank] - p.start - l.start, p.start + l.pos);
  }
  return save(
    name,
    faces.map(x => x.font),
    parts.map(p => ({ data, start: p.start, length: end - p.start })),
    write,
    output,
    true,
  );
}
/**
 * Preserve the order and GIDs of independent release faces. Use three
 * pools when possible and allocate more local pools for larger sets.
 * @param {string[]} files Unsubroutinized canonical OTF inputs.
 * @param {string} output Temporary OTC path.
 * @param {boolean} style Whether to try a shared Global Subrs INDEX.
 * @param {number} limit Maximum entries per INDEX below the high bias.
 */
export function writePooled(files, output, limit, style) {
  if (style) {
    const fonts = files.map(f => FontIo.readSfntOtf(fs.readFileSync(f)));
    const groups = fonts.map(f => parse(f.tables.get(tag)));
    const entries = new Map();
    for (const g of groups) register(entries, g);
    const slices = assemble(groups, entries, true, limit);
    if (slices) return save("style", fonts, slices, true, output, true);
  }
  return localCollection("all", files, true, output, limit);
}
