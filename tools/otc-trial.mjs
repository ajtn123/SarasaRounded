// Run with node --expose-gc --max-old-space-size=12000 tools/otc-trial.mjs
// followed by one line at a time, using existing upright Regular inputs.
// Use current fast Mono OTFs in build/mono (or set OTC_MONO_DIR). The Inter
// faces use the existing build/radius-180/OTF snapshot. Refresh scan and
// all affected groups after changing the source fonts.
//   scan
//   stats
//   SC GothicSC UISC
//   China2 GothicSC UISC GothicTC UITC GothicHC UIHC
//   JKCL2 GothicJ UIJ GothicK UIK GothicCL UICL
//   MonoJK2 MonoJ MonoK
//   MonoTCHC MonoTC MonoHC
//   pack                    (builds the optimized collection)
//   subr SC
// Optional hinted sample using the two independent SC hint outputs:
//   C-SC C-GothicSC C-UISC
//   subr C-SC
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";

import { FontIo, Ot } from "ot-builder";

import { sameShape } from "./font-hint.mjs";
import { fingerprint } from "./otc-collapse.mjs";
import { extendPairs, Runs } from "./otc-order.mjs";
import { all, dir, load, scan, source, statsReport } from "./otc-stats.mjs";
import { checkSubr } from "./verify-subr.mjs";

const [label, ...ids] = process.argv.slice(2);
const samples = [...all, "C-GothicSC", "C-UISC"];
assert(label && /^[A-Za-z0-9-]+$/.test(label));
if (label === "subr") assert(ids.length === 1 && /^[A-Za-z0-9-]+$/.test(ids[0]));
else assert(ids.every(id => samples.includes(id)) && new Set(ids).size === ids.length);
fs.mkdirSync(dir, { recursive: true });
if (label === "scan") await scan(ids.length ? ids : all);
else if (label === "stats") statsReport();
else if (label === "pack") pack();
else if (label === "subr") await compress(ids[0]);
else await combine();

async function compress(group) {
  const base = `${dir}/${group}`;
  const faces = FontIo.readSfntTtc(fs.readFileSync(`${base}.otc`));
  const original = faces[0].tables.get("CFF ");
  for (const f of faces) assert(original.equals(f.tables.get("CFF ")));
  const input = `${base}.otf`;
  const output = `${base}-subr.otf`;
  fs.writeFileSync(input, FontIo.writeSfntOtf(faces[0]));
  execFileSync(
    process.execPath,
    ["--max-old-space-size=11264", "make/pass2/subroutinize.mjs", input, output],
    { stdio: "inherit" },
  );
  await checkSubr(input, output);
  const cff = FontIo.readSfntOtf(fs.readFileSync(output)).tables.get("CFF ");
  for (const face of faces) face.tables.set("CFF ", cff);
  fs.writeFileSync(`${base}-subr.otc`, FontIo.writeSfntTtc(faces));
}

// Compare the same 18 unsubroutinized faces, first with table sharing alone,
// then with a common glyph order within each compatible group.
function pack() {
  const read = id => FontIo.readSfntOtf(fs.readFileSync(source(id)));
  const bytes = ids => ids.reduce((sum, id) => sum + fs.statSync(source(id)).size, 0);
  const rows = [];
  function measure(name, ids, data) {
    const original = bytes(ids);
    const roundtrip = FontIo.readSfntTtc(data);
    assert.equal(roundtrip.length, ids.length);

    for (const [i, face] of roundtrip.entries()) {
      const tag = face.tables.get("name");
      const originalName = read(ids[i]).tables.get("name");
      assert(tag.equals(originalName), ids[i]);
    }
    rows.push([
      name,
      ids.length,
      original,
      data.length,
      original - data.length,
      ((1 - data.length / original) * 100).toFixed(2),
    ]);
    return roundtrip;
  }
  measure("direct", all, FontIo.writeSfntTtc(all.map(read)));
  const faces = new Map();
  for (const group of ["China2", "JKCL2", "MonoJK2", "MonoTCHC"]) {
    const members = JSON.parse(fs.readFileSync(`${dir}/${group}.json`, "utf8"));
    const fonts = measure(group, members, fs.readFileSync(`${dir}/${group}.otc`));
    for (const [i, id] of members.entries()) {
      assert(!faces.has(id));
      faces.set(id, fonts[i]);
    }
  }
  assert.deepEqual(
    all.filter(id => !faces.has(id)),
    ["MonoSC", "MonoCL"],
  );
  for (const id of all) if (!faces.has(id)) faces.set(id, read(id));
  const result = FontIo.writeSfntTtc(all.map(id => faces.get(id)));
  const decoded = measure("shared", all, result);
  for (const [i, id] of all.entries())
    for (const [tag, b] of faces.get(id).tables)
      if (tag !== "head") assert(b.equals(decoded[i].tables.get(tag)), tag);
  fs.writeFileSync(`${dir}/SarasaRounded-Regular-optimized.otc`, result);
  fs.writeFileSync(
    `${dir}/sizes-optimized.csv`,
    ["group,faces,original,otc,saved,saved_pct", ...rows.map(row => row.join(","))].join("\n"),
  );
  console.table(rows);
}

async function combine() {
  assert(ids.length > 1);

  const union = new Map();
  const runs = new Runs();
  const groups = new Map();
  const faces = [];
  let first;
  for (const id of ids) {
    const font = await load(id);
    first ??= font;
    const glyphs = font.glyphs.decideOrder();
    const list = fingerprint(font);
    runs.add(font, list);
    const dicts = f => f.cff.fdArray.map(fd => fd.privateDict);
    assert.deepEqual(dicts(first), dicts(font));
    assert.equal(glyphs.length, list.length);
    for (const [i, key] of list.entries()) {
      if (!union.has(key)) {
        union.set(key, glyphs.at(i));
        groups.set(key, font.cff.fdSelect.get(glyphs.at(i)));
      }
    }
    console.log(id, union.size);
    assert(union.size <= 65535);
  }
  const common = runs.arrange(union.keys());
  assert.equal(common.length, union.size);
  const gid = new Map(common.map((key, i) => [key, i]));
  function check(font, sfnt, order) {
    const other = FontIo.readFont(sfnt, Ot.ListGlyphStoreFactory);
    const actual = other.glyphs.decideOrder();
    assert.equal(actual.length, order.length);
    for (const [i, g] of order.entries()) {
      const h = actual.at(i);
      assert.equal(g.horizontal.end, h.horizontal.end);
      assert.equal(font.cff.fdSelect.get(g), other.cff.fdSelect.get(h));
      assert.deepEqual(g.hints, h.hints, `hints ${i}`);
      assert(sameShape(g.geometry?.contours ?? [], h.geometry?.contours ?? []), `outline ${i}`);
    }
    const map = new Map(order.map((g, i) => [g, actual.at(i)]));
    assert.equal(font.cmap.unicode.size, other.cmap.unicode.size);
    for (const [cp, g] of font.cmap.unicode.entries())
      assert.equal(map.get(g), other.cmap.unicode.get(cp), `U+${cp}`);
    for (const [cp, vs, g] of font.cmap.vs.entries())
      assert.equal(map.get(g), other.cmap.vs.get(cp, vs), `vs ${cp} ${vs}`);
    for (const tag of ["gsub", "gpos"])
      assert.deepEqual(
        font[tag].features.map(f => f.tag),
        other[tag].features.map(f => f.tag),
      );
  }
  for (const id of ids) {
    const font = first ?? (await load(id));
    first = null;
    const old = font.glyphs.decideOrder();
    const list = fingerprint(font);
    assert.equal(list[0], common[0]);
    const order = common.map(k => union.get(k));
    const used = new Set(list);
    extendPairs(
      font,
      common.filter(key => !used.has(key)).map(key => union.get(key)),
    );
    for (const [i, key] of list.entries()) order[gid.get(key)] = old.at(i);
    font.glyphs = Ot.ListGlyphStoreFactory.createStoreFromList(order);
    font.cff.topDict.cidCount = order.length;
    font.cff.fdSelect = new Map(order.map((g, i) => [g, groups.get(common[i])]));
    font.cff.cid = new Ot.Cff.CID();
    const sfnt = FontIo.writeFont(font, { glyphStore: { statOs2XAvgCharWidth: false } });
    if (faces.length) sfnt.tables.set("CFF ", faces[0].tables.get("CFF "));
    check(font, sfnt, order);
    faces.push(sfnt);
    console.log("verified", id, order.length);
    global.gc?.();
  }
  const data = FontIo.writeSfntTtc(faces);
  const decoded = FontIo.readSfntTtc(data);
  assert.equal(decoded.length, ids.length);
  for (const [i, face] of faces.entries())
    for (const [tag, b] of face.tables)
      if (tag !== "head") assert(b.equals(decoded[i].tables.get(tag)), tag);
  fs.writeFileSync(`${dir}/${label}.otc`, data);
  fs.writeFileSync(`${dir}/${label}.json`, JSON.stringify(ids));
  console.log(label, data.length);
}
