import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { FontIo, Ot } from "ot-builder";

import { readFont } from "../make/helpers/font-io.mjs";
import { profiles as getProfiles, groups, hint as settings } from "../make/hint-profiles.mjs";

const load = file => FontIo.readSfntOtf(fs.readFileSync(file));
const order = f => f.glyphs.decideOrder();
const count = file => load(file).tables.get("maxp").readUInt16BE(4);
const cffTag = "CFF ";
/** Install only the generated CFF table over the original layout and metrics. */
function writeCff(base, file, table) {
  const sfnt = load(base);
  sfnt.tables.set(cffTag, table);
  fs.writeFileSync(file, FontIo.writeSfntOtf(sfnt));
}

/** Return an FD index for the pass-one glyphs outside the appended Han and Hangul blocks. */
export function classify(cp) {
  if (settings.protectedRanges.some(([first, last]) => cp >= first && cp <= last))
    return groups.tiles;
  if (
    (cp >= 0xff61 && cp <= 0xff9f) ||
    /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(String.fromCodePoint(cp))
  )
    return groups.kana;
  if (cp < 128 || /[\p{L}\p{M}\p{Nd}]/u.test(String.fromCodePoint(cp))) return groups.latin;
  return groups.symbols;
}

/**
 * Recover the script partition of an unmerged OTF by its append order.
 * A protected tile keeps its classification even when it has cmap aliases.
 */
function standaloneGroups(font, glyphs, kanji, hangul, pass1) {
  const hanStart = glyphs.length - count(kanji);
  const hangulStart = hanStart - count(hangul);
  assert(hangulStart > 0 && hanStart > hangulStart);
  if (pass1) assert.equal(hangulStart, count(pass1));
  const aliases = new Map();
  for (const [cp, g] of font.cmap.unicode.entries())
    if (aliases.get(g) !== groups.tiles) aliases.set(g, classify(cp));
  const ids = new Uint8Array(glyphs.length);
  for (let i = 0; i < hangulStart; i++) ids[i] = aliases.get(glyphs.at(i)) ?? groups.latin;
  ids.fill(groups.hangul, hangulStart, hanStart);
  ids.fill(groups.han, hanStart);
  return ids;
}

/**
 * Prepare the C variant and its list of glyph IDs to exclude from hinting.
 * Collections that reorder glyphs provide fdByGid in their final order.
 * @param {object} options Stage paths, family and upright weight
 * @param {ArrayLike<number>} [options.fdByGid] Explicit FD index per merged glyph
 */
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
      // Internal FD names only need to distinguish groups within this face.
      // Long names can hit ot-builder 1.8.1's CFF INDEX offset overflow at 255 bytes.
      fd.cidFontName = label;
      fd.privateDict = Object.assign(new Ot.Cff.PrivateDict(), {
        defaultWidthX: 1000,
        blueValues,
        stemSnapH,
        stemSnapV,
        stdHW: stdHW ?? 0,
        stdVW: stdVW ?? 0,
        languageGroup: i >= groups.han && i <= groups.symbols ? 1 : 0,
      });
      return fd;
    },
  );
  const skip = [],
    sizes = profiles.map(() => 0),
    glyphs = order(f);
  const ids = fdByGid ?? standaloneGroups(f, glyphs, kanji, hangul, pass1);
  assert.equal(ids.length, glyphs.length);
  for (const [i, g] of glyphs.entries()) {
    const fd = ids[i];
    assert(Number.isInteger(fd) && fd >= 0 && fd < profiles.length, `Invalid FD at glyph ${i}`);
    cff.fdSelect.set(g, fd);
    sizes[fd]++;
    if (fd === groups.tiles) skip.push(i);
  }
  console.log(family, sizes);
  fs.writeFileSync(exclude, skip.join(","));
  writeCff(
    base,
    grouped,
    FontIo.writeFont(f, { glyphStore: { statOs2XAvgCharWidth: false } }).tables.get(cffTag),
  );
}
/** Run AFDKO. The experimental B variant uses the original single FD. */
export function hint({ variant, exclude, grouped, base, raw }) {
  assert(["B", "C"].includes(variant));
  const jobs = Number(process.env.HINT_JOBS ?? settings.jobs);
  assert(
    Number.isSafeInteger(jobs) && jobs > 0,
    "HINT_JOBS or hint.jobs must be a positive integer",
  );
  const args = ["--traceback", "--decimal", "--no-flex", "--no-zones-stems", "-p", String(jobs)];
  if (variant === "C" && fs.statSync(exclude).size) args.push("--exclude-glyphs-file", exclude);
  args.push(variant === "C" ? grouped : base, "-o", raw);
  const result = spawnSync("otfautohint", args, { stdio: "inherit" });
  console.error(
    JSON.stringify({
      tool: "otfautohint",
      jobs,
      pid: result.pid,
      status: result.status,
      signal: result.signal,
    }),
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0);
}
/** Compare contour order, point type and coordinates exactly, including off-curve controls. */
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

/**
 * Restore changed outlines from the unhinted face and discard their hints.
 * Reopen the serialized result to check geometry, advances and protected tiles.
 * @param {object} options Input paths, output and optional JSON report path
 */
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
