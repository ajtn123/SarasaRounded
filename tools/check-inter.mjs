import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { FontIo } from "ot-builder";

import { sourcePath } from "../make/sources.mjs";

const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const [root = "build/inter/OTF", ...regions] = process.argv.slice(2);
const families = ["Gothic", "UI"];

// Read just the feature list, not the outlines of all 120 faces.
function features(tables, tag) {
  const b = tables.get(tag);
  const base = b.readUInt16BE(6);
  const tags = new Map();
  for (let i = 0; i < b.readUInt16BE(base); i++) {
    const p = base + 2 + 6 * i;
    const name = b.toString("ascii", p, p + 4);
    const offset = base + b.readUInt16BE(p + 4);
    if (!b.readUInt16BE(offset + 2)) continue;
    const params = b.readUInt16BE(offset);
    tags.set(name, params && /^(cv|ss)\d\d$/.test(name) ? b.readUInt16BE(offset + params + 2) : 0);
  }
  return tags;
}
function names(b) {
  const result = new Map();
  for (let p = 6; p < 6 + 12 * b.readUInt16BE(2); p += 12) {
    if (b.readUInt16BE(p) !== 3 || b.readUInt16BE(p + 4) !== 1033) continue;
    const start = b.readUInt16BE(4) + b.readUInt16BE(p + 10);
    result.set(
      b.readUInt16BE(p + 6),
      Buffer.from(b.subarray(start, start + b.readUInt16BE(p + 8)))
        .swap16()
        .toString("utf16le"),
    );
  }
  return result;
}
function metrics(tables, count) {
  const cmap = tables.get("cmap"),
    n = tables.get("hhea").readUInt16BE(34),
    widths = tables.get("hmtx");
  for (let p = 4; p < 4 + 8 * cmap.readUInt16BE(2); p += 8) {
    const b = cmap.subarray(cmap.readUInt32BE(p + 4));
    if (b.readUInt16BE(0) !== 12) continue;
    const codes = new Set();
    const sample = new Map();
    for (let j = 16; j < 16 + 12 * b.readUInt32BE(12); j += 12) {
      const first = b.readUInt32BE(j),
        last = b.readUInt32BE(j + 4),
        base = b.readUInt32BE(j + 8);
      assert(first <= last && base + last - first < count);
      for (let cp = first; cp <= last; cp++) if (base + cp - first) codes.add(cp);
      for (const c of "0123456789iW中あ한“”") {
        const cp = c.codePointAt(0);
        if (cp >= first && cp <= last)
          sample.set(c, widths.readUInt16BE(4 * Math.min(n - 1, base + cp - first)));
      }
    }
    return { sample, codes };
  }
  assert.fail("Missing UCS-4 cmap");
}
const rows = [];
const unique = new Set();
for (const style of config.styleOrder) {
  const input = sourcePath(config, "inter", `extras/otf/Inter-${style}.otf`);
  const src = FontIo.readSfntOtf(await fs.readFile(input)).tables;
  const srcNames = names(src.get("name"));
  const donor = FontIo.readSfntOtf(
    await fs.readFile(sourcePath(config, "iosevka", `Iosevka-${style}.ttf`)),
  ).tables;
  const interCodes = metrics(src, src.get("maxp").readUInt16BE(4)).codes;
  const donorCodes = metrics(donor, donor.get("maxp").readUInt16BE(4)).codes;
  const pua = [...interCodes].filter(c => c >= 0xe000 && c <= 0xf8ff);
  const required = ["GSUB", "GPOS"].map(t => [t, features(src, t)]);
  for (const region of regions.length ? regions : config.subfamilyOrder) {
    const east = region === config.fontSources.shanggu.region ? "shanggu" : "shs";
    const weight = config.styles[style].uprightStyleMap ?? style;
    const cjk = FontIo.readSfntOtf(
      await fs.readFile(`build/${east}/${region}-${weight}.otf`),
    ).tables;
    const expected = metrics(cjk, cjk.get("maxp").readUInt16BE(4)).codes;
    for (const cp of interCodes) expected.add(cp);
    const before = expected.size;
    for (const cp of donorCodes) expected.add(cp);
    for (const family of families) {
      const file = `SarasaRounded${family}${region}-${style}.otf`;
      const data = await fs.readFile(path.join(root, file));
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum = (sum + data.readUInt32BE(i)) >>> 0;
      assert.equal(sum, 0xb1b0afba, file);
      const { tables } = FontIo.readSfntOtf(data);
      const labels = names(tables.get("name"));
      const count = tables.get("maxp").readUInt16BE(4);
      assert(tables.has("CFF ") && count > 0, file);
      assert.equal(tables.get("post").readUInt32BE(12), 0, file);
      assert.equal(tables.get("head").readUInt16BE(18), 1000, file);
      assert.equal(labels.get(16), `Sarasa Rounded ${family} ${region}`, file);
      assert.equal(labels.get(17), config.styles[style].name, file);
      assert(!unique.has(labels.get(6)), file);
      unique.add(labels.get(6));
      assert.equal(
        labels.get(0),
        [
          config.fontSources.inter.copyright,
          config.fontSources.iosevka.copyright,
          config.fontSources[east].copyright,
        ].join(" "),
        file,
      );
      let variants = 0;
      for (const [table, tags] of required) {
        const actual = features(tables, table);
        for (const [tag, id] of tags) {
          assert(actual.has(tag), `${file} ${tag}`);
          if (!id) continue;
          assert(labels.get(actual.get(tag)), `${file} ${tag}`);
          assert.equal(labels.get(actual.get(tag)), srcNames.get(id), tag);
          variants++;
        }
      }
      const { sample, codes } = metrics(tables, count);
      assert.equal(codes.size, expected.size, file);
      for (const cp of expected) assert(codes.has(cp), `${file} missing U+${cp.toString(16)}`);
      assert(
        labels.get(features(tables, "GSUB").get(config.latinGroups.Inter.regionalAlternates)),
        file,
      );
      const digits = [..."0123456789"].map(c => sample.get(c));
      assert(digits.every(w => w > 0));
      assert.equal(new Set(digits).size === 1, family === "UI", file);
      assert(sample.get("i") < sample.get("W"), file);
      for (const c of "中あ한") assert.equal(sample.get(c), 1000, file);
      for (const c of "“”") assert.equal(sample.get(c) === 1000, family === "Gothic", file);
      rows.push([
        family,
        region,
        style,
        count,
        65535 - count,
        codes.size,
        variants + 1,
        pua.length,
        codes.size - before,
      ]);
    }
  }
}
const counts = rows.map(r => r[3]);
console.log(rows.length, "faces", Math.min(...counts), "to", Math.max(...counts), "glyphs");
if (!regions.length)
  await fs.writeFile(
    path.join(root, "../capacity.csv"),
    `family,region,style,glyphs,free,codepoints,cv_ss,inter_pua,iosevka_added\n${rows.map(row => row.join(",")).join("\n")}\n`,
  );
