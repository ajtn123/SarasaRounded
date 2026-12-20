import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { Ot } from "ot-builder";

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

// For static Mono CFF only. Distinct layout roles must survive outline deduplication.
export function collapse(font) {
  assert(!font.math && !font.base && !font.fvar && font.cff.fdArray.length === 1);
  const glyphs = [...font.glyphs.decideOrder()];
  const keys = fingerprint(font);
  const sig = new Map(
    glyphs.map((g, i) => [
      g,
      keys[i].replace(/\/\d+$/, "") + JSON.stringify([g.horizontal, g.vertical]),
    ]),
  );
  const classes = [],
    sets = [],
    maps = [],
    ligatures = [];
  const { gdef } = font;
  for (const map of [gdef.glyphClassDef, gdef.markAttachClassDef, gdef.attachList, gdef.ligCarets])
    if (map) classes.push(map);
  sets.push(...(gdef.markGlyphSets ?? []));
  for (const l of font.gpos.lookups) {
    assert(
      l instanceof Ot.Gpos.Single ||
        l instanceof Ot.Gpos.MarkToBase ||
        l instanceof Ot.Gpos.MarkToMark,
    );
    if (l.ignoreGlyphs) sets.push(l.ignoreGlyphs);
    for (const map of [l.marks, l.bases, l.baseMarks, l.adjustments]) if (map) classes.push(map);
  }
  for (const l of font.gsub.lookups) {
    if (l.ignoreGlyphs) sets.push(l.ignoreGlyphs);
    if (l instanceof Ot.Gsub.Ligature) ligatures.push(...l.mapping);
    else if (l instanceof Ot.Gsub.Chaining || l instanceof Ot.Gsub.ReverseSub) {
      for (const rule of l.rules) {
        sets.push(...rule.match);
        if (rule.replacement) maps.push(rule.replacement);
      }
    } else {
      assert(
        l instanceof Ot.Gsub.Single ||
          l instanceof Ot.Gsub.Multiple ||
          l instanceof Ot.Gsub.Alternate,
      );
      maps.push(l.mapping);
    }
  }
  const protect = new Set([glyphs[0], ...ligatures.flatMap(rule => rule.from)]);
  let n = 0;
  for (const g of protect) sig.set(g, `${sig.get(g)}!${n++}`);
  for (const map of classes) {
    n++;
    for (const [g, v] of map) sig.set(g, `${sig.get(g)} ${n}:${JSON.stringify(v)}`);
  }
  for (const set of sets) {
    n++;
    for (const g of set) sig.set(g, `${sig.get(g)} ${n}`);
  }
  // Split until every equivalent input has equivalent outputs in every lookup.
  let previous = 0;
  const ids = new Map();
  while (true) {
    const groups = new Map();
    for (const [g, k] of sig) {
      if (!groups.has(k)) groups.set(k, groups.size);
      ids.set(g, groups.get(k));
      sig.set(g, String(groups.get(k)));
    }
    if (groups.size === previous) break;
    previous = groups.size;
    for (const [i, map] of maps.entries())
      for (const [g, out] of map)
        sig.set(
          g,
          `${sig.get(g)} ${i}:${(Array.isArray(out) ? out : [out]).map(h => ids.get(h)).join(",")}`,
        );
  }
  const retained = [];
  for (const [g, i] of ids) retained[i] ??= g;
  const canonical = g => retained[ids.get(g)];
  for (const map of classes) for (const g of map.keys()) if (g !== canonical(g)) map.delete(g);
  for (const set of sets) for (const g of set) if (g !== canonical(g)) set.delete(g);
  for (const map of maps)
    for (const [g, out] of map) {
      if (g !== canonical(g)) map.delete(g);
      else map.set(g, Array.isArray(out) ? out.map(canonical) : canonical(out));
    }
  for (const rule of ligatures) rule.to = canonical(rule.to);
  for (const [cp, g] of [...font.cmap.unicode.entries()]) font.cmap.unicode.set(cp, canonical(g));
  for (const [cp, vs, g] of [...font.cmap.vs.entries()]) font.cmap.vs.set(cp, vs, canonical(g));
  font.glyphs = Ot.ListGlyphStoreFactory.createStoreFromList(retained);
  font.cff.fdSelect = new Map(retained.map(g => [g, 0]));
  font.cff.cid = new Ot.Cff.CID();
  font.cff.topDict.cidCount = retained.length;
  return glyphs.length - retained.length;
}
