import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { readFont } from "../make/helpers/font-io.mjs";

import { sameShape } from "./font-hint.mjs";

const load = file => FontIo.readSfntOtf(fs.readFileSync(file));
const order = f => f.glyphs.decideOrder();
const cffTag = "CFF ";

/**
 * Compare the decoded CFF programs before and after changing their encoding.
 * Width operands may use different defaults when decoded advances match.
 * @param {string} out Original OTF
 * @param {string} target Canonicalized or subroutinized OTF
 */
export async function checkSubr(out, target) {
  const before = load(out).tables;
  const after = load(target).tables;
  assert.equal(before.size, after.size);
  for (const [tag, data] of before) {
    if (tag === cffTag) continue;
    const actual = after.get(tag);
    assert(actual, `Missing table ${tag}`);
    if (tag === "head") {
      // The SFNT checkSumAdjustment changes with the CFF bytes.
      assert(data.subarray(0, 8).equals(actual.subarray(0, 8)), tag);
      assert(data.subarray(12).equals(actual.subarray(12)), tag);
    } else assert(data.equals(actual), tag);
  }
  const left = await readFont(out);
  const right = await readFont(target);
  assert.equal(left.cff.fdArray.length, right.cff.fdArray.length);
  for (const [index, fd] of left.cff.fdArray.entries()) {
    const priv = right.cff.fdArray[index].privateDict;
    for (const [key, value] of Object.entries(fd.privateDict)) {
      if (["defaultWidthX", "nominalWidthX"].includes(key)) continue;
      assert.deepEqual(priv[key], value, `FD ${index} ${key}`);
    }
  }
  const glyphs = order(right);
  assert.equal(order(left).length, glyphs.length);
  for (const [i, g] of order(left).entries()) {
    const other = glyphs.at(i);
    assert.equal(left.cff.fdSelect.get(g), right.cff.fdSelect.get(other), `FD ${i}`);
    assert.equal(g.horizontal.end, other.horizontal.end);
    assert(sameShape(g.geometry?.contours ?? [], other.geometry?.contours ?? []), `Shape ${i}`);
    assert.deepEqual(other.hints, g.hints, `Hints ${i}`);
  }
  const bytes = fs.statSync(out).size;
  const compressed = fs.statSync(target).size;
  console.log({
    target,
    glyphs: glyphs.length,
    bytes,
    compressed,
    saved: bytes - compressed,
  });
}
