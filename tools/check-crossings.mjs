import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { Ot } from "ot-builder";

import { readFont } from "../make/helpers/font-io.mjs";
import { cubicContour } from "../make/latin/build.mjs";
import { crossings } from "../make/rounding/crossings.mjs";
import { sourcePath } from "../make/sources.mjs";

const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const args = process.argv.slice(2);
const region = config.subfamilyOrder.includes(args[0]) ? args.shift() : "SC";
const prefix = region === "SC" ? "" : `${region}-`;
const [output = "out/OTF", report = `build/${prefix}cross-report`, ...styles] = args;
await fs.mkdir(report, { recursive: true });
const contoursOf = g => g?.geometry?.contours ?? [];
const byName = f => new Map([...f.glyphs.decideOrder()].map(g => [g.name, g]));
const selfCount = c => c.reduce((sum, p) => sum + crossings([p], 64), 0);

async function audit(style) {
  const weight = config.styles[style].uprightStyleMap ?? style;
  const final = await readFont(path.join(output, `SarasaRoundedMono${region}-${style}.otf`));
  const glyphs = final.glyphs.decideOrder();
  const codes = new Map();
  for (const [cp, g] of final.cmap.unicode.entries()) {
    if (!codes.has(g)) codes.set(g, []);
    codes.get(g).push(cp);
  }
  const rows = [];
  for (const [i, g] of glyphs.entries()) {
    const c = contoursOf(g);
    if (!crossings(c, 16)) continue;
    const n = crossings(c, 64);
    if (n) rows.push({ i, cp: codes.get(g) ?? [], n, self: selfCount(c) });
  }
  // Pass 2 appends Hangul, then Han. Check this order before resolving unencoded glyphs.
  const pass = await readFont(`build/mono/${prefix}${style}-pass1.otf`).catch(err => {
    if (region !== "SC" || style !== "Regular" || err.code !== "ENOENT") throw err;
    return readFont("build/mono/pass1.otf");
  });
  const first = pass.glyphs.decideOrder();
  const [hang, han, other, latin] = await Promise.all([
    readFont(`build/hangul/${region}-${weight}.otf`),
    readFont(`build/kanji/${region}-${weight}.otf`),
    readFont(`build/non-kanji/${region}-${weight}.otf`).then(byName),
    readFont(sourcePath(config, "iosevka", `Iosevka-${style}.ttf`)).then(byName),
  ]);
  const h = hang.glyphs.decideOrder(),
    k = han.glyphs.decideOrder();
  assert.equal(glyphs.length, first.length + h.length + k.length);
  for (const [font, offset, order] of [
    [hang, first.length, h],
    [han, first.length + h.length, k],
  ]) {
    for (const [cp, g] of font.cmap.unicode.entries())
      assert.equal(glyphs.at(offset + order.reverse(g)), final.cmap.unicode.get(cp));
  }
  for (const r of rows) {
    const j = r.i - first.length;
    let c;
    if (j >= 0) {
      r.group = j < h.length ? "Hangul" : "Han";
      c = contoursOf(j < h.length ? h.at(j) : k.at(j - h.length));
    } else {
      const name = first.at(r.i).name;
      const src = latin.get(name);
      if (src) {
        r.group = "Latin";
        c = Ot.GeometryUtil.apply(Ot.GeometryUtil.Flattener, src.geometry).map(cubicContour);
      } else {
        r.group = "Symbols";
        assert(other.has(name), `Missing source for ${style} ${name}`);
        c = contoursOf(other.get(name));
      }
    }
    r.srcN = crossings(c, 64);
    r.srcSelf = selfCount(c);
  }
  const added = rows.filter(r => !r.srcN);
  const increased = rows.filter(r => r.srcN && r.n > r.srcN);
  await fs.writeFile(
    path.join(report, `${style}.json`),
    JSON.stringify({ region, style, count: glyphs.length, bad: rows }),
  );
  console.log(
    style,
    glyphs.length,
    rows.length,
    added.length,
    increased.length,
    added.slice(0, 12).map(g => [g.i, String.fromCodePoint(...g.cp)]),
  );
  return added.length + increased.length;
}
const summarizeOnly = styles.length === 1 && styles[0] === "--summarize";
for (const style of summarizeOnly ? [] : styles.length ? styles : config.styleOrder) {
  if (await audit(style)) process.exitCode = 1;
}

// Report every hit, including glyphs whose source already had intersections.
if (summarizeOnly || !styles.length) {
  const all = await Promise.all(
    config.styleOrder.map(async style =>
      JSON.parse(await fs.readFile(path.join(report, `${style}.json`), "utf8")),
    ),
  );
  if (all.some(({ bad }) => bad.some(r => r.n > r.srcN))) process.exitCode = 1;
  const details = [
    "字体,字形编号,字符,Unicode,来源,总交点数,同轮廓自交点数,不同轮廓交点数,原字形总交点数,原字形同轮廓自交点数,新增交点字形",
  ];
  const summary = [
    "字体,扫描字形,检出交点字形,自交字形,源字形无交点但成品有交点,源字形已有交点且数量增加",
  ];
  for (const { style, count, bad } of all) {
    summary.push(
      [
        style,
        count,
        bad.length,
        bad.filter(r => r.self).length,
        bad.filter(r => !r.srcN).length,
        bad.filter(r => r.srcN && r.n > r.srcN).length,
      ].join(","),
    );
    for (const r of bad) {
      const chars = r.cp
        .map(cp => String.fromCodePoint(cp))
        .join(" ")
        .replaceAll('"', '""');
      const codes = r.cp.map(cp => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`).join(" ");
      details.push(
        [
          style,
          r.i,
          `"${chars}"`,
          codes,
          r.group,
          r.n,
          r.self,
          r.n - r.self,
          r.srcN,
          r.srcSelf,
          r.srcN ? 0 : 1,
        ].join(","),
      );
    }
  }
  for (const [name, lines] of [
    ["details", details],
    ["summary", summary],
  ]) {
    await fs.writeFile(path.join(report, `${name}.csv`), `\ufeff${lines.join("\r\n")}\r\n`);
  }
}
