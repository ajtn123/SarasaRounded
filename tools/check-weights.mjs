import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { FontIo } from "ot-builder";

import { readFont } from "../make/helpers/font-io.mjs";
import { isVariant } from "../make/latin/variants.mjs";
import { langIDMap } from "../make/pass1/metadata.mjs";

const weights = { ExtraLight: 200, Light: 300, Regular: 400, SemiBold: 600, Bold: 700 };
const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const args = process.argv.slice(2);
const region = config.subfamilyOrder.includes(args[0]) ? args.shift() : "SC";
const [dir = "out/OTF", ...styles] = args;
const names = new Set();
async function inspect(style) {
  const spec = config.styles[style];
  const weight = spec.uprightStyleMap ?? style;
  const italic = Boolean(spec.uprightStyleMap);
  const file = path.join(dir, `SarasaRoundedMono${region}-${style}.otf`);
  const data = await fs.readFile(file);
  let checksum = 0;
  for (let pos = 0; pos < data.length; pos += 4)
    checksum = (checksum + data.readUInt32BE(pos)) >>> 0;
  assert.equal(checksum, 0xb1b0afba);
  const sfnt = FontIo.readSfntOtf(data);
  for (const tag of ["CFF ", "GSUB", "GPOS", "vmtx", "hmtx"]) assert(sfnt.tables.has(tag), tag);
  const font = await readFont(file);
  const name = id => font.name.records.find(r => r.languageID === 1033 && r.nameID === id)?.value;
  assert.equal(name(16), `Sarasa Rounded Mono ${region}`);
  // CL intentionally keeps both code points while displaying one historical form.
  if (region === config.fontSources.shanggu.region) {
    for (const pair of ["青靑", "尚尙", "兑兌", "温溫", "為爲", "真眞"]) {
      const [modern, traditional] = [...pair].map(c => font.cmap.unicode.get(c.codePointAt(0)));
      assert(modern?.geometry && modern === traditional, `${style} CL: ${pair}`);
    }
  }
  for (const locale of Object.keys(config.families.Mono.naming)) {
    assert.equal(
      font.name.records.find(r => r.languageID === langIDMap[locale] && r.nameID === 16)?.value,
      `${config.families.Mono.naming[locale]} ${region}`,
    );
  }
  assert(font.os2.ulCodePageRange2 & 0x80000000, "Missing CP437");
  assert.equal(name(17), spec.name);
  assert.equal(Boolean(font.head.macStyle & 2), italic);
  assert.equal(Boolean(font.os2.fsSelection & 1), italic);
  assert.equal(font.post.italicAngle, italic ? -9 : 0);
  assert.equal(font.cff.topDict.italicAngle, font.post.italicAngle);
  assert.equal(Boolean(font.head.macStyle & 1), weight === "Bold");
  assert.equal(Boolean(font.os2.fsSelection & 32), weight === "Bold");
  assert.equal(name(6), font.cff.postScriptFontName);
  assert(!names.has(name(6)));
  names.add(name(6));
  assert.equal(font.os2.usWeightClass, weights[weight]);
  assert.equal(font.head.unitsPerEm, 1000);
  assert.equal(font.os2.panose.bProportion, 0);
  assert(font.post.isFixedPitch);
  assert(font.gsub.features.some(f => f.tag === "calt"));
  const variants = font.gsub.features.filter(f => isVariant(f.tag));
  assert.deepEqual(new Set(variants.map(f => f.tag)), new Set(config.latinGroups.Iosevka.variants));
  for (const feature of variants) {
    assert(feature.lookups.length, feature.tag);
    if (feature.tag.startsWith("ss")) assert(name(feature.params?.value.uiNameID), feature.tag);
  }
  for (const ch of "更纱圆体代码口日爱鬱。あカㄅ한글！2026!=AglI") {
    const g = font.cmap.unicode.get(ch.codePointAt(0));
    assert(g?.geometry?.contours.length, ch);
    assert.equal(g.horizontal.end, ch.codePointAt(0) < 128 ? 500 : 1000, ch);
  }
  const stem = font.cmap.unicode
    .get(0x4e00)
    .geometry.contours.flat()
    .map(p => p.y);
  const thickness = Math.max(...stem) - Math.min(...stem);
  console.log(
    style,
    weights[weight],
    font.glyphs.decideOrder().length,
    font.cmap.unicode.size,
    thickness,
    data.length,
  );
  return thickness;
}
const stems = new Map();
for (const style of styles.length ? styles : config.styleOrder) {
  const stem = await inspect(style);
  const upright = config.styles[style].uprightStyleMap;
  if (upright && stems.has(upright)) assert.equal(stem, stems.get(upright));
  stems.set(style, stem);
}
let last = 0;
for (const weight of Object.keys(weights)) {
  if (!stems.has(weight)) continue;
  assert(stems.get(weight) > last);
  last = stems.get(weight);
}
