import assert from "node:assert/strict";
import fs from "node:fs/promises";

import { classifyFeet } from "../make/rounding/feet.mjs";

const dir = process.argv[2] ?? "build/long-feet/checked";
const cfg = JSON.parse(await fs.readFile("config.json", "utf8"));
const weights = cfg.styleOrder.filter(w => cfg.rounding.weights[w]);
const categories = [
  "左单脚",
  "右单脚",
  "同底双脚",
  "分底双脚",
  "斜边或曲线",
  "开口结构",
  "未匹配框底",
  "突出超过100",
  "保留成对主体竖画",
];
const reasons = ["竖画偏短", "底横偏窄", "两脚宽差", "脚宽越界", "两脚高差", "斜边或曲线", "其他"];
const fresh = () => ({
  checked: 0,
  source: 0,
  removed: 0,
  present: 0,
  glyphs: 0,
  main: 0,
  groups: 0,
  feet: 0,
  diff: 0,
  counts: categories.map(() => 0),
  byReason: reasons.map(() => 0),
});
const summary = new Map();
const totals = f => {
  if (!summary.has(f)) summary.set(f, fresh());
  return summary.get(f);
};
const perType = categories.map(() => ({ glyphs: 0, feet: 0, chars: new Set() }));
const chars = new Set();
const instances = new Set();
const details = [
  "区域,字重,汉字子集GID,字符,所有码位,分类,脚数,同底双脚首个未满足条件,坐标与突出量(x y depth),斜体对应脚数",
];
const delta = ["区域,字重,汉字子集GID,字符,x,y,正体,斜体"];
const round = n => Math.round(n * 10) / 10;
function reason([a, b], stem) {
  if (a.angled || b.angled) return 5;
  if ([a, b].some(f => f.w < (35 * stem) / 82 || f.w > (115 * stem) / 82)) return 3;
  if (Math.abs(a.w - b.w) > 24) return 2;
  if (a.span < Math.max(a.w, b.w)) return 1;
  if (Math.abs(a.depth - b.depth) > 35) return 4;
  if ([a, b].some(f => f.rise < 2 * f.w)) return 0;
  return 6;
}
for (const region of cfg.subfamilyOrder)
  for (const weight of weights) {
    const key = `${region}-${weight}`;
    const { rows, count } = JSON.parse(await fs.readFile(`${dir}/${key}.json`, "utf8"));
    const buckets = [totals("合计"), totals(region), totals(weight), totals(key)];
    const add = (k, n) => {
      for (const bucket of buckets) bucket[k] += n;
    };
    add("checked", count);
    for (const { gid, cp, feet } of rows) {
      const u = cp.find(u => u >= 0x4e00 && u <= 0x9fff) ?? cp[0];
      const ch = u ? String.fromCodePoint(u) : "";
      for (const f of feet)
        if (f.upright !== f.italic) {
          add("diff", 1);
          delta.push([region, weight, gid, ch, f.x, f.y, +f.upright, +f.italic].join(","));
        }
      const kept = feet.filter(f => f.upright);
      add("source", feet.length);
      add("present", kept.length);
      add("removed", feet.length - kept.length);
      if (!kept.length) continue;
      add("glyphs", 1);
      const seen = new Set();
      for (const [kind, list] of classifyFeet(kept, true)) {
        const t = list.some(f => f.spine) ? 8 : kind;
        if (!seen.has(t)) perType[t].glyphs++;
        seen.add(t);
        if (ch) perType[t].chars.add(ch);
        perType[t].feet += list.length;
        for (const b of buckets) b.counts[t]++;
        if (t < 5) {
          if (ch) chars.add(ch);
          else instances.add(key + gid);
          add("groups", 1);
          add("feet", list.length);
        }
        const cause = t === 2 ? reason(list, cfg.rounding.weights[weight].stem) : null;
        if (cause !== null) for (const b of buckets) b.byReason[cause]++;
        details.push(
          [
            region,
            weight,
            gid,
            ch,
            cp.map(v => `U+${v.toString(16).toUpperCase()}`).join(" "),
            categories[t],
            list.length,
            reasons[cause] ?? "",
            list.map(f => [round(f.x), round(f.y), round(f.depth)].join(" ")).join(" / "),
            list.filter(f => f.italic).length,
          ].join(","),
        );
      }
      if ([...seen].some(t => t < 5)) add("main", 1);
    }
  }
const table = [
  "范围,扫描字形,源轮廓候选脚,已消失,仍突出,有突出字形,闭框候选字形,闭框候选组,闭框候选脚,正斜体差异脚," +
    categories.map(c => `${c}组`).join(",") +
    "," +
    reasons.map(s => `同底双脚-${s}`).join(","),
];
for (const [id, b] of summary) {
  const { counts, byReason, ...stats } = b;
  assert.equal(b.source, b.present + b.removed);
  assert.equal(
    b.groups,
    counts.slice(0, 5).reduce((a, b) => a + b, 0),
  );
  assert.equal(
    counts[2],
    byReason.reduce((a, b) => a + b, 0),
  );
  table.push([id, ...Object.values(stats), ...counts, ...byReason].join(","));
}
const breakdown = ["分类,结构组数,脚数,字形实例数(跨类可重复),代表字符去重"];
for (const [i, t] of perType.entries())
  breakdown.push(
    [categories[i], totals("合计").counts[i], t.feet, t.glyphs, t.chars.size].join(","),
  );
for (const [name, lines] of Object.entries({ summary: table, types: breakdown, details, delta }))
  await fs.writeFile(`${dir}/${name}.csv`, `\ufeff${lines.join("\r\n")}\r\n`);
console.log("encoded reps", chars.size, "unencoded instances", instances.size);
console.log(breakdown.join("\n"));
console.log(
  table.filter(s => !s.split(",")[0].includes("-") || s.startsWith("SC-Regular")).join("\n"),
);
