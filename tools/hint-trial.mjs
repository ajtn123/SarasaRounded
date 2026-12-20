// Regular SC experiment. Run with Node from the repository root.
// node tools/hint-trial.mjs prepare|hint|verify Mono|Gothic [B|C]
// node --max-old-space-size=12288 tools/hint-trial.mjs subr|check-subr Mono|Gothic A|C
// The hint stage requires AFDKO 5.0.1 (otfautohint and tx on PATH).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { FontIo, Ot } from "ot-builder";

import { readFont } from "../make/helpers/font-io.mjs";

const [action, family, variant] = process.argv.slice(2);
assert(["Gothic", "Mono"].includes(family));
const root = "build/hint";
const name = `SarasaRounded${family}SC-Regular.otf`;
const base = path.join(root, "A", name);
const grouped = path.join(root, `grouped-${family}.otf`);
const exclude = path.join(root, `skip-${family}.txt`);
const raw = path.join(root, `${variant}-${family}-raw.otf`);
const out = path.join(root, variant ?? "C", name);
const load = file => FontIo.readSfntOtf(fs.readFileSync(file));
const order = f => f.glyphs.decideOrder();
const count = file => load(file).tables.get("maxp").readUInt16BE(4);
const cffTag = "CFF ";
function writeCff(file, table) {
  const sfnt = load(base);
  sfnt.tables.set(cffTag, table);
  fs.writeFileSync(file, FontIo.writeSfntOtf(sfnt));
}

// Regular SC only. Latin zones and widths come from rounded H, x, O, o
// (Iosevka) and the Inter private dictionary scaled from 2048 to 1000.
// The four East Asian profiles use Source Han Sans SC Regular's FD values.
const inactive = [-250, -250, 1100, 1100];
const profiles = [
  family === "Mono"
    ? ["Latin", [-8, 0, 520, 528, 735, 743], [70], [78]]
    : ["Latin", [-12, 0, 546, 558, 728, 739], [78], [90]],
  ["Han", inactive, [58, 65, 84], [63, 73, 89]],
  ["Kana", inactive, [72], [74]],
  ["Hangul", inactive, [39, 50, 65], [49, 60, 75], 65, 75],
  ["Symbols", [-1100, -1100, 1900, 1900], [32, 40, 66], [32, 43, 69], 66, 69],
  ["Tiles", [], [], []],
];
function classify(cp) {
  if ((cp >= 0x2500 && cp <= 0x259f) || (cp >= 0xe0b0 && cp <= 0xe0d7)) return 5;
  if (
    (cp >= 0xff61 && cp <= 0xff9f) ||
    /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(String.fromCodePoint(cp))
  )
    return 2;
  if (cp < 128 || /[\p{L}\p{M}\p{Nd}]/u.test(String.fromCodePoint(cp))) return 0;
  return 4;
}
async function prepare() {
  fs.mkdirSync(path.dirname(base), { recursive: true });
  fs.copyFileSync(`build/radius-180/OTF/${name}`, base);
  const f = await readFont(base);
  assert.equal(f.head.unitsPerEm, 1000);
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
  const hanStart = glyphs.length - count("build/kanji/SC-Regular.otf");
  const hangulStart = hanStart - count("build/hangul/SC-Regular.otf");
  assert.equal(hangulStart, count(`build/radius-180/parts/${family}SC-Regular.otf`));
  for (const [i, g] of glyphs.entries()) {
    const fd = i >= hanStart ? 1 : i >= hangulStart ? 3 : (groups.get(g) ?? 0);
    cff.fdSelect.set(g, fd);
    sizes[fd]++;
    if (fd === 5) skip.push(i);
  }
  console.log(family, sizes);
  fs.writeFileSync(exclude, skip.join(","));
  writeCff(
    grouped,
    FontIo.writeFont(f, { glyphStore: { statOs2XAvgCharWidth: false } }).tables.get(cffTag),
  );
}
function hint() {
  assert(["B", "C"].includes(variant));
  const args = ["--decimal", "--no-flex", "--no-zones-stems", "-p", process.env.HINT_JOBS ?? "8"];
  if (variant === "C") args.push("--exclude-glyphs-file", exclude);
  args.push(variant === "C" ? grouped : base, "-o", raw);
  const result = spawnSync("otfautohint", args, { stdio: "inherit" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0);
}
if (action === "prepare") await prepare();
else if (action === "hint") hint();
else if (action === "verify") await verify();
else if (action === "subr" || action === "check-subr") await checkSubr();
else throw new Error("Unknown action");

async function checkSubr() {
  assert(["A", "C"].includes(variant));
  const target = path.join(root, "subr", variant, name);
  if (action === "subr") {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const result = spawnSync(
      process.execPath,
      [...process.execArgv, "make/pass2/subroutinize.mjs", out, target],
      { stdio: "inherit" },
    );
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
  }
  const before = load(out).tables;
  const after = load(target).tables;
  assert.equal(before.size, after.size);
  for (const [tag, data] of before) {
    if (tag === cffTag) continue;
    const actual = after.get(tag);
    if (tag === "head") data.copy(actual, 8, 8, 12); // checkSumAdjustment
    assert(data.equals(actual), tag);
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
    family,
    variant,
    glyphs: glyphs.length,
    bytes,
    compressed,
    saved: bytes - compressed,
  });
}

function sameShape(a, b) {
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

async function verify() {
  assert(["B", "C"].includes(variant));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const reference = await readFont(base);
  const old = order(reference);
  let f = await readFont(raw);
  let glyphs = order(f);
  assert.equal(glyphs.length, old.length);
  const disabled = new Set(
    variant === "C" ? fs.readFileSync(exclude, "utf8").split(",").map(Number) : [],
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
  writeCff(out, table);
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
  fs.writeFileSync(path.join(root, `${variant}-${family}.json`), JSON.stringify(summary));
  console.log(family, variant, summary.count, outlines, hinted, summary.bytes);
}
