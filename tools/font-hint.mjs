import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { FontIo, Ot } from "ot-builder";

import { readFont } from "../make/helpers/font-io.mjs";
import { profiles as getProfiles } from "../make/hint-profiles.mjs";

const load = file => FontIo.readSfntOtf(fs.readFileSync(file));
const order = f => f.glyphs.decideOrder();
const count = file => load(file).tables.get("maxp").readUInt16BE(4);
const cffTag = "CFF ";
function writeCff(base, file, table) {
  const sfnt = load(base);
  sfnt.tables.set(cffTag, table);
  fs.writeFileSync(file, FontIo.writeSfntOtf(sfnt));
}

export function classify(cp) {
  if ((cp >= 0x2500 && cp <= 0x259f) || (cp >= 0xe0b0 && cp <= 0xe0d7)) return 5;
  if (
    (cp >= 0xff61 && cp <= 0xff9f) ||
    /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(String.fromCodePoint(cp))
  )
    return 2;
  if (cp < 128 || /[\p{L}\p{M}\p{Nd}]/u.test(String.fromCodePoint(cp))) return 0;
  return 4;
}
export async function prepare({
  base,
  family,
  weight,
  kanji,
  hangul,
  pass1,
  exclude,
  grouped,
  fdByGid,
}) {
  const f = await readFont(base);
  const profiles = getProfiles(f, family, weight);
  const cff = f.cff;
  assert.equal(cff.fdArray.length, 1);
  cff.fdArray = profiles.map(
    ([label, blueValues, stemSnapH, stemSnapV, stdHW = stemSnapH[0], stdVW = stemSnapV[0]], i) => {
      const fd = new Ot.Cff.FontDict();
      fd.cidFontName = `${cff.postScriptFontName}-${label}`;
      fd.privateDict = Object.assign(new Ot.Cff.PrivateDict(), {
        defaultWidthX: 1000,
        blueValues,
        stemSnapH,
        stemSnapV,
        stdHW: stdHW ?? 0,
        stdVW: stdVW ?? 0,
        languageGroup: i > 0 && i < 5 ? 1 : 0,
      });
      return fd;
    },
  );
  const groups = new Map();
  for (const [cp, g] of f.cmap.unicode.entries())
    if (groups.get(g) !== 5) groups.set(g, classify(cp));
  const skip = [],
    sizes = profiles.map(() => 0),
    glyphs = order(f);
  const hanStart = fdByGid ? 0 : glyphs.length - count(kanji);
  const hangulStart = fdByGid ? 0 : hanStart - count(hangul);
  if (fdByGid) assert.equal(fdByGid.length, glyphs.length);
  else assert(hangulStart > 0 && hanStart > hangulStart);
  if (pass1) assert.equal(hangulStart, count(pass1));
  for (const [i, g] of glyphs.entries()) {
    const fd = fdByGid
      ? fdByGid[i]
      : i >= hanStart
        ? 1
        : i >= hangulStart
          ? 3
          : (groups.get(g) ?? 0);
    cff.fdSelect.set(g, fd);
    sizes[fd]++;
    if (fd === 5) skip.push(i);
  }
  console.log(family, sizes);
  fs.writeFileSync(exclude, skip.join(","));
  writeCff(
    base,
    grouped,
    FontIo.writeFont(f, { glyphStore: { statOs2XAvgCharWidth: false } }).tables.get(cffTag),
  );
}
export function hint({ variant, exclude, grouped, base, raw }) {
  assert(["B", "C"].includes(variant));
  const args = ["--decimal", "--no-flex", "--no-zones-stems", "-p", process.env.HINT_JOBS ?? "8"];
  if (variant === "C" && fs.statSync(exclude).size) args.push("--exclude-glyphs-file", exclude);
  args.push(variant === "C" ? grouped : base, "-o", raw);
  const result = spawnSync("otfautohint", args, { stdio: "inherit" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0);
}
export function sameShape(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i],
      right = b[i];
    if (left.length !== right.length) return false;
    for (let j = 0; j < left.length; j++) {
      const p = left[j],
        q = right[j];
      if (p.kind !== q.kind || p.x !== q.x || p.y !== q.y) return false;
    }
  }
  return true;
}

export async function verify({ base, raw, exclude, out, variant, family, report }) {
  assert(["B", "C"].includes(variant));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const reference = await readFont(base);
  const old = order(reference);
  let f = await readFont(raw);
  let glyphs = order(f);
  assert.equal(glyphs.length, old.length);
  const disabled = new Set(
    variant === "C" ? fs.readFileSync(exclude, "utf8").split(",").filter(Boolean).map(Number) : [],
  );
  const rejected = [];
  for (const [i, g] of glyphs.entries()) {
    const original = old.at(i);
    assert.equal(original.horizontal.end, g.horizontal.end);
    if (!sameShape(original.geometry?.contours ?? [], g.geometry?.contours ?? [])) {
      rejected.push(i);
      g.geometry = original.geometry;
      g.hints = null;
    }
  }
  console.log("Changed outlines requiring fallback", rejected.length, rejected.slice(0, 5));
  const table = rejected.length
    ? FontIo.writeFont(f, { glyphStore: { statOs2XAvgCharWidth: false } }).tables.get(cffTag)
    : load(raw).tables.get(cffTag);
  glyphs = null;
  f = null;
  global.gc?.();
  writeCff(base, out, table);
  const result = await readFont(out);
  assert.equal(result.cff.fdArray.length, variant === "C" ? 6 : 1);
  const verified = order(result);
  assert.equal(verified.length, old.length);
  let hinted = 0,
    outlines = 0;
  for (const [i, g] of verified.entries()) {
    const original = old.at(i);
    assert.equal(g.horizontal.end, original.horizontal.end);
    assert(
      sameShape(original.geometry?.contours ?? [], g.geometry?.contours ?? []),
      `Outline mismatch at ${i}`,
    );
    if (g.geometry?.contours?.length) outlines++;
    if (g.hints?.hStems.length || g.hints?.vStems.length) {
      assert(!disabled.has(i), `Hint on protected glyph ${i}`);
      hinted++;
    }
  }
  const tables = load(out).tables;
  for (const [tag, b] of load(base).tables)
    if (tag !== cffTag && tag !== "head") assert(b.equals(tables.get(tag)), tag);
  assert(hinted > 0);
  const summary = {
    family,
    variant,
    count: verified.length,
    outlined: outlines,
    hinted,
    skipped: disabled.size,
    bytes: fs.statSync(out).size,
    rejected,
  };
  if (report) fs.writeFileSync(report, JSON.stringify(summary));
  console.log(family, variant, summary.count, outlines, hinted, summary.bytes);
}
