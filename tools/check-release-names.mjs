import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { langIDMap } from "../make/pass1/metadata.mjs";

import { releasePlan, stem } from "./release-plan.mjs";

const config = JSON.parse(fs.readFileSync("config.json"));
const { inter, shs, shanggu, iosevka } = config.fontSources;

/** Check Windows Unicode records in the compressed OTF without decoding glyphs. */
function check(file, family, region) {
  const table = FontIo.readSfntOtf(fs.readFileSync(file)).tables.get("name");
  const strings = table.readUInt16BE(4);
  const names = new Map();
  for (let i = 0; i < table.readUInt16BE(2); i++) {
    const pos = 6 + 12 * i;
    if (table.readUInt16BE(pos) !== 3) continue;
    const lang = table.readUInt16BE(pos + 4);
    const id = table.readUInt16BE(pos + 6);
    if (id !== 16 && id !== 0) continue;
    const start = strings + table.readUInt16BE(pos + 10);
    const end = start + table.readUInt16BE(pos + 8);
    names.set(
      `${lang}/${id}`,
      Buffer.from(table.subarray(start, end)).swap16().toString("utf16le"),
    );
  }
  for (const [locale, value] of Object.entries(family.naming)) {
    assert.equal(names.get(`${langIDMap[locale]}/16`), `${value} ${region}`, file);
  }
  const east = region === shanggu.region ? shanggu : shs;
  const parts = family.isMono ? [iosevka, east] : [inter, iosevka, east];
  assert.equal(names.get("1033/0"), parts.map(p => p.copyright).join(" "), file);
}

const all = process.argv.includes("--all");
const variantIndex = process.argv.indexOf("--variant");
const variant = variantIndex === -1 ? "A" : process.argv[variantIndex + 1];
assert(["A", "C"].includes(variant), "Expected A or C variant");
const root = variant === "A" ? "OTF-A" : "OTF";
if (all) {
  for (const job of releasePlan(config).filter(j => j.variant === variant)) {
    assert(fs.statSync(`out/${job.file}`).size > 0, job.file);
  }
}
let count = 0;
for (const family of config.familyOrder)
  for (const region of config.subfamilyOrder)
    for (const style of config.styleOrder) {
      const file = `out/${root}/${stem(family, region, style)}.otf`;
      if (!all && !fs.existsSync(file)) continue;
      check(file, config.families[family], region);
      count++;
    }
assert.equal(count, all ? 180 : 2);
console.log("Verified localized names and copyright in OTFs", count);
