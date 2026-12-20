// With harfbuzzjs 1.6.4 in the workspace or local/preview:
// node --expose-gc tools/otc-six-check.mjs A-base A-shared

import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

import { FontIo } from "ot-builder";

import { dir, layout, leaders, tag } from "./otc-six-common.mjs";
import { all, source } from "./otc-stats.mjs";

process.env.OTC_MONO_DIR = "build/otc-trial/mono";
const resolve = createRequire(new URL("../local/preview/package.json", import.meta.url)).resolve;
const hb = await import(pathToFileURL(resolve("harfbuzzjs")).href);
const sample = [
  ["AV ffi fl Il1 0123456789 != === -> => << >> #@{} rn"],
  ["AV ffi fl Il1 0123456789 != === -> => << >> #@{} rn", "tnum,ss01,ss09,cv01,liga,calt"],
  ["海张城圆角编程字体，。、！？國骨曜辻直體國東門碼過角令遍髙邊神社神韓"],
  ["中文「」。（）■！？①㊙", "vert,vrt2", true],
  ["かなアイウエオパッピー・。角辻"],
  ["한글 한국어 하늘 漢字"],
  ["ＡＢＣ。中，。—…①Ⓐ", "ss09,hwid"],
  ["Áäô ăêǚ ÿ Œ‰ é ₫ العربية"],
];
function shape(font, [str, features = "", v]) {
  const buf = new hb.Buffer();
  buf.addText(str);
  buf.guessSegmentProperties();
  if (v) buf.setDirection(hb.Direction.TTB);
  hb.shape(font, buf, features ? features.split(",").map(x => hb.Feature.fromString(x)) : []);
  const pos = buf.getGlyphPositions();
  return buf
    .getGlyphInfos()
    .map(({ codepoint, cluster }, i) => [cluster, pos[i], font.glyphToPath(codepoint)]);
}
const load = f => new hb.Blob(fs.readFileSync(f).buffer);

const [left, right] = process.argv.slice(2).map(n => fs.readFileSync(`${dir}/${n}.otc`));
const fonts = FontIo.readSfntTtc(left);
const targets = FontIo.readSfntTtc(right);
assert.equal(fonts.length, all.length);
assert.equal(targets.length, all.length);
for (const [i, font] of fonts.entries()) {
  const target = targets[i].tables;
  assert.equal(target.size, font.tables.size);
  for (const [name, bytes] of font.tables) {
    if (name === tag) continue;
    const actual = target.get(name);
    if (name === "head") {
      assert(bytes.subarray(0, 8).equals(actual.subarray(0, 8)));
      assert(bytes.subarray(12).equals(actual.subarray(12)));
    } else assert(bytes.equals(actual), all[i] + name);
  }
  for (const faces of [fonts, targets]) {
    const first = faces[leaders[layout[i]]].tables.get(tag);
    assert(first.equals(faces[i].tables.get(tag)));
  }
}
const base = new hb.Blob(left.buffer),
  shared = new hb.Blob(right.buffer);
let slots = 0,
  paths = 0,
  shapes = 0;
for (const [index, id] of all.entries()) {
  const a = new hb.Font(new hb.Face(base, index)),
    current = new hb.Font(new hb.Face(shared, index));
  const n = fonts[index].tables.get("maxp").readUInt16BE(4);
  for (let j = 0; j < n; j++) {
    assert.equal(a.glyphHAdvance(j), current.glyphHAdvance(j));
    assert.equal(a.glyphVAdvance(j), current.glyphVAdvance(j));
    slots++;
    if (leaders[layout[index]] === index) {
      assert(a.glyphToPath(j) === current.glyphToPath(j), `${id} gid ${j}`);
      paths++;
    }
  }
  const original = new hb.Font(new hb.Face(load(source(id))));
  const rows = sample.slice();
  if (id.startsWith("Mono"))
    for (const tag of JSON.parse(fs.readFileSync("config.json")).latinGroups.Iosevka.variants)
      rows.push([
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789===!=<>!===>-><=>",
        tag,
      ]);
  for (const row of rows)
    assert.deepEqual(shape(current, row), shape(original, row), id + row[0] + row[1]);
  console.log(id, rows.length, "OK");
  shapes += rows.length;
  global.gc?.();
}

console.log({ slots, paths, shapes });
