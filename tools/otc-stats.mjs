// Regular upright experiment only. Run scan before stats or building a group.
import { createHash } from "node:crypto";
import fs from "node:fs";

import { readFont } from "../make/helpers/font-io.mjs";

export const dir = "build/otc-trial";
export const source = id =>
  id === "C-GothicSC"
    ? "build/hint/C/SarasaRoundedGothicSC-Regular.otf"
    : id === "C-UISC"
      ? `${dir}/UiHint/UISC.otf`
      : `build/radius-180/OTF/SarasaRounded${id}-Regular.otf`;
export const keys = id => fs.readFileSync(`${dir}/${id}.txt`, "utf8").split("\n");

// Give repeated outlines within one face distinct slots. They can have
// different shaping behavior even when the drawing and advance match.
export function fingerprint(font) {
  const counts = new Map();
  const rows = [];
  for (const g of font.glyphs.decideOrder()) {
    const h = createHash("sha256");
    for (const c of g.geometry?.contours ?? []) {
      const b = Buffer.allocUnsafe(4 + c.length * 17);
      b.writeUInt32LE(c.length);
      let offset = 4;
      for (const p of c) {
        b[offset++] = p.kind;
        b.writeDoubleLE(p.x, offset);
        b.writeDoubleLE(p.y, offset + 8);
        offset += 16;
      }
      h.update(b);
    }
    if (font.cff.fdArray.length > 1) {
      h.update(
        JSON.stringify([font.cff.fdSelect.get(g), g.hints], (_, v) =>
          v instanceof Set ? [...v] : v,
        ),
      );
    }
    const key = `${h.digest("base64url")}/${g.horizontal.end}`;
    const i = counts.get(key) ?? 0;
    counts.set(key, i + 1);
    rows.push(`${key}/${i}`);
  }

  return rows;
}
export async function scan(ids) {
  fs.mkdirSync(dir, { recursive: true });
  for (const id of ids) {
    const rows = fingerprint(await readFont(source(id)));
    fs.writeFileSync(`${dir}/${id}.txt`, rows.join("\n"));
    console.log(id, rows.length);
  }
}
const regions = ["SC", "TC", "HC", "J", "K", "CL"];
const families = ["Gothic", "UI", "Mono"];

export const all = families.flatMap(f => regions.map(r => f + r));
export function statsReport() {
  // A bit per face identifies the exact set of faces using each slot.
  const slots = new Map();
  const counts = all.map((id, i) => {
    const list = keys(id);
    for (const key of list) slots.set(key, (slots.get(key) ?? 0) | (1 << i));
    return list.length;
  });
  const histogram = new Map();
  for (const bits of slots.values()) histogram.set(bits, (histogram.get(bits) ?? 0) + 1);
  const rows = ["faces,total,slots,saved,duplicate_pct,free"];
  const considered = new Set();
  function add(ids) {
    const mask = ids.reduce((n, id) => n | (1 << all.indexOf(id)), 0);
    if (ids.length < 2 || considered.has(mask)) return;
    considered.add(mask);
    const total = ids.reduce((n, id) => n + counts[all.indexOf(id)], 0);
    let unique = 0;
    for (const [bits, n] of histogram) if (mask & bits) unique += n;
    rows.push(
      [
        ids.join("+"),
        total,
        unique,
        total - unique,
        ((1 - unique / total) * 100).toFixed(2),
        65535 - unique,
      ].join(","),
    );
  }
  function subsets(items) {
    return Array.from({ length: 2 ** items.length - 1 }, (_, i) =>
      items.filter((_, j) => (i + 1) & (1 << j)),
    );
  }
  for (const fam of subsets(families))
    for (const rs of subsets(regions)) {
      add(rs.flatMap(r => fam.map(f => f + r)));
    }
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) add([a, b]);
  fs.writeFileSync(`${dir}/capacity.csv`, rows.join("\n"));
  console.log(considered.size, "groups", histogram.size, "membership patterns");
}
