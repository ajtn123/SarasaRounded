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
    let coverage = 0;
    const sample = new Map();
    for (let j = 16; j < 16 + 12 * b.readUInt32BE(12); j += 12) {
      const first = b.readUInt32BE(j),
        last = b.readUInt32BE(j + 4),
        base = b.readUInt32BE(j + 8);
      assert(first <= last && base + last - first < count);
      coverage += last - first + 1;
      for (const c of "0123456789iW中あ한“”") {
        const cp = c.codePointAt(0);
        if (cp >= first && cp <= last)
          sample.set(c, widths.readUInt16BE(4 * Math.min(n - 1, base + cp - first)));
      }
    }
    return { sample, coverage };
  }
  assert.fail("Missing UCS-4 cmap");
}
const rows = [];
const unique = new Set();
for (const style of config.styleOrder) {
  const input = sourcePath(config, "inter", `extras/otf/Inter-${style}.otf`);
  const src = FontIo.readSfntOtf(await fs.readFile(input)).tables;
  const srcNames = names(src.get("name"));
  const required = ["GSUB", "GPOS"].map(t => [t, features(src, t)]);
  for (const region of regions.length ? regions : config.subfamilyOrder) {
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
      const east = region === config.fontSources.shanggu.region ? "shanggu" : "shs";
      assert.equal(
        labels.get(0),
        [config.fontSources.inter.copyright, config.fontSources[east].copyright].join(" "),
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
      const { sample, coverage } = metrics(tables, count);
      const digits = [..."0123456789"].map(c => sample.get(c));
      assert(digits.every(w => w > 0));
      assert.equal(new Set(digits).size === 1, family === "UI", file);
      assert(sample.get("i") < sample.get("W"), file);
      for (const c of "中あ한") assert.equal(sample.get(c), 1000, file);
      for (const c of "“”") assert.equal(sample.get(c) === 1000, family === "Gothic", file);
      rows.push([family, region, style, count, 65535 - count, coverage, variants]);
    }
  }
}
const counts = rows.map(r => r[3]);
console.log(rows.length, "faces", Math.min(...counts), "to", Math.max(...counts), "glyphs");
if (!regions.length)
  await fs.writeFile(
    path.join(root, "../capacity.csv"),
    `family,region,style,glyphs,free,codepoints,cv_ss\n${rows.map(row => row.join(",")).join("\n")}\n`,
  );
