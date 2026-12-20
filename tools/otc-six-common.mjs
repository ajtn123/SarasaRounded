import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

export const dir = "build/otc-trial/six";
export const layout = [0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1, 2, 3, 3, 4, 4, 5];
export const leaders = [0, 3, 12, 13, 15, 17];
export const tag = "CFF ";
export function baseline() {
  fs.mkdirSync(dir, { recursive: true });
  const bytes = fs.readFileSync("build/otc-trial/SarasaRounded-Regular-optimized.otc");
  const fonts = FontIo.readSfntTtc(bytes);
  assert.equal(fonts.length, layout.length);
  for (const [i, n] of layout.entries())
    assert(fonts[i].tables.get(tag).equals(fonts[leaders[n]].tables.get(tag)));
  return { fonts, bytes };
}
export function index(b, offset) {
  const n = b.readUInt16BE(offset);
  if (!n) return { items: [], end: offset + 2 };
  const w = b[offset + 2];
  const start = offset + 3 + w * (n + 1) - 1;
  const pos = i => start + b.readUIntBE(offset + 3 + i * w, w);
  assert.equal(pos(0), start + 1);
  const items = Array.from({ length: n }, (_, i) => b.subarray(pos(i), pos(i + 1)));
  return { items, end: pos(n) };
}
export function encode(items) {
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
export function parse(b) {
  assert.equal(b[0], 1);
  const names = index(b, b[2]);
  const top = index(b, names.end);
  const global = index(b, index(b, top.end).end);
  assert.equal(global.items.length, 0);
  const d = top.items[0];

  // ot-builder emits fixed-width offsets at the end of the Top DICT.
  const field = (back, ...op) => {
    const p = d.length - back;
    assert.equal(d[p], 29);
    assert(d.subarray(p + 5, p + 5 + op.length).equals(Buffer.from(op)));
    return d.byteOffset - b.byteOffset + p + 1;
  };
  const charsetField = field(26, 15),
    csField = field(20, 17),
    cs = b.readUInt32BE(csField),
    sel = field(14, 12, 37),
    fd = field(7, 12, 36);
  const strings = index(b, cs);
  assert.equal(strings.end, b.readUInt32BE(sel));
  const fds = index(b, b.readUInt32BE(fd));
  let end = fds.end;
  const privates = fds.items.map(item => {
    assert.equal(item.at(-1), 18);
    assert.equal(item.at(-6), 29);
    assert.equal(item.readUInt32BE(item.length - 5), end);
    const len = item.at(-7) - 139;
    assert(len >= 3 && len <= 101);
    const priv = b.subarray(end, end + len);
    assert.equal(priv.subarray(-3).toString("hex"), "fa7c14");
    end += len;
    return priv;
  });
  assert.equal(end, b.length);
  for (const s of strings.items) assert.equal(s.at(-1), 14);
  return { b, cs, charsetField, csField, fd, sel, strings, fds, privates };
}
