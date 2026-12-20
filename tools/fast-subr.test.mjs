import assert from "node:assert/strict";
import test from "node:test";

import { compact, scan } from "../make/pass2/fast-subr.mjs";

import { encode, index } from "./collection/cff.mjs";

test("Type 2 masks, width and multi-byte operands stay intact", () => {
  const move = [28, 10, 29, 255, 0, 1, 0, 0, 21];
  const flex = [...Array(7).fill(139), 12, 34];
  const bytes = Buffer.from([
    139,
    ...Array(16).fill(139),
    18,
    247,
    29,
    251,
    10,
    19,
    10,
    29,
    ...move,
    20,
    12,
    34,
    ...flex,
    14,
  ]);
  const ops = [];
  scan(bytes, (a, b) => ops.push([...bytes.subarray(a, b)]));
  assert.deepEqual(ops, [move, flex]);
});

test("reject existing calls, arithmetic and truncated masks", () => {
  for (const seq of [
    [139, 10, 14],
    [139, 29, 14],
    [12, 10, 14],
    [139, 139, 19],
  ]) {
    assert.throws(() => scan(Buffer.from(seq), () => {}));
  }
});

test("relocate CFF indexes and preserve private data after a global call", () => {
  const header = Buffer.from([1, 0, 4, 4]);
  const name = encode([Buffer.from("Test")]);
  const empty = Buffer.alloc(2);
  const offset = (n, ...op) => [29, 0, 0, n >> 8, n & 255, ...op];
  const charset = header.length + name.length + encode([Buffer.alloc(26)]).length + 4;
  const cs = charset + 5;
  const line = [139, 140, 141, 142, 143, 144, 5];
  const glyph = Buffer.from([139, 22, ...Array(8).fill(line).flat(), 14]);
  const chars = encode([glyph, glyph, glyph]);
  const sel = cs + chars.length;
  const fd = sel + 4;
  const top = encode([
    Buffer.from([
      ...offset(charset, 15),
      ...offset(cs, 17),
      ...offset(sel, 12, 37),
      ...offset(fd, 12, 36),
    ]),
  ]);
  const priv = Buffer.from([250, 124, 20]);
  const data = Buffer.concat([
    header,
    name,
    top,
    empty,
    empty,
    Buffer.from([0, 0, 1, 0, 2]),
    chars,
    Buffer.alloc(4),
    encode([Buffer.from([142, ...offset(fd + 18, 18)])]),
    priv,
  ]);
  const out = compact(data);
  assert(out.length < data.length);
  const dict = index(out, header.length + name.length).items[0];
  const globals = index(out, charset - 2);
  assert.equal(globals.end, dict.readUInt32BE(1));
  assert.deepEqual([...globals.items[0]], [...line, 11]);
  const packed = index(out, dict.readUInt32BE(7));
  assert.equal(packed.end, dict.readUInt32BE(13));
  for (const s of packed.items)
    assert.deepEqual([...s], [139, 22, ...Array(8).fill([32, 29]).flat(), 14]);
  const fds = index(out, dict.readUInt32BE(20));
  assert.equal(fds.items[0].readUInt32BE(2), fds.end);
  assert.deepEqual(out.subarray(fds.end), priv);
});
