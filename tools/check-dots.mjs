import fs from "node:fs/promises";

import { readFont } from "../make/helpers/font-io.mjs";
import { roundContour } from "../make/rounding/round-contour.mjs";
import { roundSeparatedDots } from "../make/rounding/separate-dots.mjs";
import { settings, stemScale } from "../make/rounding/settings.mjs";

const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const rows = ["来源,区域,样式,字形编号,Unicode,字符,处理结果"];
const summary = ["来源,区域,样式,扫描字形,可拆分字形,保留原处理"];
const weights = config.styleOrder.filter(s => settings.weights[s]);

async function scan(part, region, style) {
  const weight = config.styles[style].uprightStyleMap ?? style;
  const { outer, inner, stem } = settings.weights[weight];
  const font = await readFont(`build/${part}/${region}-${style}.otf`);
  const order = font.glyphs.decideOrder();
  const codes = new Map();
  for (const [cp, g] of font.cmap.unicode.entries()) {
    if (!codes.has(g)) codes.set(g, []);
    codes.get(g).push(cp);
  }
  let accepted = 0,
    retained = 0;
  for (const [id, g] of order.entries()) {
    const contours = g.geometry?.contours;
    if (!contours) continue;
    let matched = false;
    const result = roundSeparatedDots(contours, stem, c => {
      matched = true;
      return roundContour(
        c,
        outer,
        inner,
        settings.roundSlantedCaps,
        settings.removeFeet,
        undefined,
        stemScale(stem),
      );
    });
    if (!matched) continue;
    if (result) accepted++;
    else retained++;
    const cp = codes.get(g) ?? [];
    const unicode = cp.map(u => `U+${u.toString(16).toUpperCase()}`).join(" ");
    const chars = cp
      .map(u => String.fromCodePoint(u))
      .join(" ")
      .replaceAll('"', '""');
    rows.push(
      [part, region, style, id, unicode, `"${chars}"`, result ? "可拆分" : "保留"].join(","),
    );
  }
  const line = [part, region, style, order.length, accepted, retained].join(",");
  summary.push(line);
  console.log(line);
}

for (const part of ["kanji", "hangul", "non-kanji"])
  for (const region of config.subfamilyOrder)
    for (const weight of weights) await scan(part, region, weight);
for (const style of config.styleOrder) await scan("latin-Iosevka", "Iosevka", style);
for (const [name, lines] of [
  ["summary", summary],
  ["details", rows],
])
  await fs.writeFile(`build/dots-${name}.csv`, `\ufeff${lines.join("\r\n")}\r\n`);
