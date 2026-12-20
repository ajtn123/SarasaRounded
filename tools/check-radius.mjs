// Usage: node tools/check-radius.mjs [--all | --text 张城A2] [--out build/radius]
// Regular, raw contours only. Inspect before glyph-level crossing retries,
// separated dots, contextual seam protection and final coordinate rounding.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { CliProc } from "ot-builder";

import { prepareEastAsianGlyphs, prepareLatinGlyphs } from "../make/glyph-overrides.mjs";
import { readFont } from "../make/helpers/font-io.mjs";
import { flattenFrameFeet } from "../make/rounding/feet.mjs";
import { roundContour } from "../make/rounding/round-contour.mjs";
import { latinInner, settings, stemScale } from "../make/rounding/settings.mjs";
import { sourcePath } from "../make/sources.mjs";

const {
  values: { all, text, out },
} = parseArgs({
  options: {
    all: { type: "boolean" },
    text: { type: "string" },
    out: { type: "string", default: "build/radius" },
  },
});
assert(!(all && text !== undefined), "Choose --all or --text");
const config = JSON.parse(fs.readFileSync("config.json", "utf8"));
const { outer, inner, stem, Iosevka, Inter } = settings.weights.Regular;
const sources = [
  ["SHS", "build/kanji/SC-Regular.otf"],
  ["Shanggu", "build/kanji/CL-Regular.otf"],
  ["Iosevka", "build/latin-Iosevka/Iosevka-Regular.otf", Iosevka],
  ["Inter", sourcePath(config, "inter", "extras/otf/Inter-Regular.otf"), Inter],
];
const sample =
  "张城張海码碼東十木水大永人中天风家美新国道心的我你这有字体圆角说时和到会对出为要地可开用来我们城市明月光飞雪春花秋实快乐安好爱清江南马汉字结构设计笔画端头转折处曲线ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!?@#$%&";
const selected = new Set(Array.from(text ?? sample, c => c.codePointAt(0)));
const percent = fraction => (fraction * 100).toFixed(2);
const code = cp => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

async function scan([name, file, radius], write) {
  const font = await readFont(file);
  const cjk = !radius;
  if (cjk) prepareEastAsianGlyphs(font, "kanji");
  else if (name === "Inter") CliProc.rebaseFont(font, 1000);
  else prepareLatinGlyphs(font);
  assert.equal(font.head.unitsPerEm, 1000);
  const codes = new Map();
  for (const [cp, glyph] of font.cmap.unicode.entries()) {
    if (!all && !selected.has(cp)) continue;
    if (!codes.has(glyph)) codes.set(glyph, []);
    codes.get(glyph).push(cp);
  }

  const stats = { full: 0, space: 0, geometry: 0 };
  let glyphs = 0,
    corners = 0,
    before = 0,
    after = 0,
    crossed = 0,
    improved = 0,
    reduced = 0,
    oldLow = 0,
    low = 0;
  for (const [id, glyph] of font.glyphs.decideOrder().entries()) {
    if (!glyph.geometry || (!all && !codes.has(glyph))) continue;
    glyphs++;
    const cp = codes.get(glyph) ?? [];
    const contours = glyph.geometry.contours;
    const prepared = cjk && settings.removeFeet ? flattenFrameFeet(contours, stem) : contours;
    for (const [index, contour] of prepared.entries()) {
      roundContour(
        contour,
        radius ?? outer,
        cjk ? inner : latinInner(radius),
        cjk && settings.roundSlantedCaps,
        cjk && settings.removeFeet,
        undefined,
        cjk ? stemScale(stem) : 1,
        hit => {
          const { point, radius: target, previous, actual, reason, segments } = hit;
          assert(Object.hasOwn(stats, reason) && target > 0 && Number.isFinite(previous + actual));
          const old = Math.min(1, previous / target);
          const now = Math.min(1, actual / target);
          corners++;
          stats[reason]++;
          before += old;
          after += now;
          if (segments > 0) crossed++;
          if (now - old > 0.001) improved++;
          if (old - now > 0.001) reduced++;
          if (old < 0.8) oldLow++;
          if (now < 0.8) low++;
          if (now >= 0.8 && old >= 0.8 && !segments) return;
          const ch = cp.length ? String.fromCodePoint(cp[0]) : "";
          write([
            name,
            id,
            /^\p{L}$/u.test(ch) ? ch : "",
            cp.map(code).join(" "),
            index,
            point.x.toFixed(2),
            point.y.toFixed(2),
            target,
            previous.toFixed(2),
            actual.toFixed(2),
            percent(old),
            percent(now),
            reason,
            segments,
          ]);
        },
      );
    }
  }
  if (glyphs && !corners && !text) throw new Error(`No reported corners for ${name}`);
  return [
    name,
    all ? "全部" : "抽样",
    glyphs,
    corners,
    corners ? percent(before / corners) : "",
    corners ? percent(after / corners) : "",
    improved,
    reduced,
    crossed,
    stats.full,
    stats.space,
    stats.geometry,
    oldLow,
    low,
  ];
}

fs.mkdirSync(out, { recursive: true });
const summary = [
  "字体,范围,字形数,候选角,原平均完成率%,现平均完成率%,改善,下降,跨段,达标,空间受限,几何受限,原低于80%,现低于80%",
];
const fd = fs.openSync(path.join(out, "corners.csv"), "w");
let buffer =
  "\ufeff字体,GID,字母或汉字,码位,轮廓序号,X,Y,目标半径,原估计半径,现估计半径,原完成率%,现完成率%,原因,跨过段数\r\n";
function flush() {
  fs.writeSync(fd, buffer);
  buffer = "";
}
try {
  for (const source of sources) {
    const row = await scan(source, fields => {
      buffer += `${fields.join(",")}\r\n`;
      if (buffer.length > 65536) flush();
    });
    console.log(row.join(","));
    summary.push(row.join(","));
  }
  flush();
} finally {
  fs.closeSync(fd);
}
fs.writeFileSync(path.join(out, "summary.csv"), `\ufeff${summary.join("\r\n")}\r\n`);
