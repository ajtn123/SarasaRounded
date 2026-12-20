// With otfautohint on PATH, run once for each group 0 through 5:
// node --expose-gc --max-old-space-size=8000 tools/otc-six-hint.mjs 0
import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo, Ot } from "ot-builder";

import { classify, hint, prepare, verify } from "./font-hint.mjs";
import { baseline, dir, layout, leaders, parse, tag } from "./otc-six-common.mjs";
import { all, source } from "./otc-stats.mjs";
import { checkSubr } from "./verify-subr.mjs";

process.env.OTC_MONO_DIR = "build/otc-trial/mono";
const load = file => FontIo.readSfntOtf(fs.readFileSync(file));
function classes(font, region) {
  const count = part =>
    load(`build/radius-180/parts/${part}${region}-Regular.otf`).tables.get("maxp").readUInt16BE(4);
  const n = font.tables.get("maxp").readUInt16BE(4);
  const ids = new Uint8Array(n);
  const b = font.tables.get("cmap");
  let found = false;
  for (let i = 0; i < b.readUInt16BE(2); i++) {
    const p = b.readUInt32BE(8 + 8 * i);
    if (b.readUInt16BE(p) !== 12) continue;
    found = true;
    for (let j = 0; j < b.readUInt32BE(p + 12); j++) {
      const r = p + 16 + 12 * j;
      let gid = b.readUInt32BE(r + 8);
      for (let cp = b.readUInt32BE(r); cp <= b.readUInt32BE(r + 4); cp++, gid++) {
        if (ids[gid] !== 5) ids[gid] = classify(cp);
      }
    }
    break;
  }
  assert(found);
  const han = n - count("kanji");
  ids.fill(3, han - count("hangul"), han);
  ids.fill(1, han);
  return ids;
}
// A merged glyph can have multiple source names. Prefer the first member,
// except that tile protection must survive any aliases.
function extract(group, base) {
  const { fonts } = baseline();
  const leader = fonts[leaders[group]];
  fs.writeFileSync(base, FontIo.writeSfntOtf(leader));
  const byProgram = new Map();
  for (const [i, g] of layout.entries()) {
    if (g !== group) continue;
    const font = load(source(all[i]));
    const ids = classes(font, all[i].replace(/^(Mono|Gothic|UI)/, ""));
    const programs = parse(font.tables.get(tag)).strings.items;
    assert.equal(programs.length, ids.length);
    for (const [k, p] of programs.entries()) {
      const key = p.toString("base64");
      if (!byProgram.has(key) || ids[k] === 5) byProgram.set(key, ids[k]);
    }
  }
  return parse(leader.tables.get(tag)).strings.items.map(p => {
    const fd = byProgram.get(p.toString("base64"));
    assert.notEqual(fd, undefined);
    return fd;
  });
}
const group = Number(process.argv[2]);
assert(leaders[group] !== undefined);
const root = `${dir}/C${group}`;
fs.mkdirSync(root, { recursive: true });
const opts = { variant: "C", family: group < 2 ? "Gothic" : "Mono", weight: "Regular" };
for (const k of ["base", "grouped", "raw", "out"]) opts[k] = `${root}/${k}.otf`;
opts.exclude = `${root}/skip.txt`;
opts.report = `${root}/report.json`;
const canonical = `${root}/canonical.otf`;
// Invalidate the completion marker before touching a previous trial.
fs.writeFileSync(`${root}/verified.json`, "null");
if (!process.argv.includes("--reuse-raw")) {
  const fdByGid = extract(group, opts.base);
  global.gc?.();
  await prepare({ ...opts, fdByGid });
  global.gc?.();
  hint(opts);
}
await verify(opts);
global.gc?.();
function normalize() {
  const sfnt = load(opts.out);
  const table = FontIo.writeFont(FontIo.readFont(sfnt, Ot.ListGlyphStoreFactory), {
    glyphStore: { statOs2XAvgCharWidth: false },
  }).tables.get(tag);
  parse(table);
  const target = load(opts.out);
  target.tables.set(tag, table);
  fs.writeFileSync(canonical, FontIo.writeSfntOtf(target));
}
normalize();
global.gc?.();
await checkSubr(opts.out, canonical);
fs.writeFileSync(
  `${root}/verified.json`,
  JSON.stringify([opts.base, canonical].map(f => fs.statSync(f).size)),
);
