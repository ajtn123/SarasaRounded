import assert from "node:assert/strict";
import fs from "node:fs";

import { Ot, Sigma } from "ot-builder";

import { flatCloneGlyph } from "../helpers/geometry.mjs";
import { isEnclosedAlphanumerics, isIdeograph, isKorean } from "../helpers/unicode-kind.mjs";

// Remember Inter's forms before regional punctuation replaces their cmap entries.
export function interAlternates(font, as, ws) {
  const forms = new Map();
  for (const [cp, g] of font.cmap.unicode.entries()) {
    if (as.cmap.unicode.get(cp)) forms.set(cp, g);
    if (isEnclosedAlphanumerics(cp) && ws.cmap.unicode.get(cp)) {
      forms.set(cp, g);
      font.cmap.unicode.delete(cp);
    }
  }
  return forms;
}

export function addInterAlternates(font, forms) {
  const tag = JSON.parse(fs.readFileSync(new URL("../../config.json", import.meta.url))).latinGroups
    .Inter.regionalAlternates;
  assert(/^ss(0[1-9]|1[0-9]|20)$/.test(tag), "Invalid Inter stylistic set");
  assert(
    !font.gsub.features.some(f => f.tag === tag),
    `Inter now has ${tag}. Review the regional override tag.`,
  );
  const lookup = new Ot.Gsub.Single();
  const split = [];
  const protectedBases = new Set();
  for (const [cp, g] of font.cmap.unicode.entries()) if (!forms.has(cp)) protectedBases.add(g);
  for (const [cp, alt] of forms) {
    let base = font.cmap.unicode.get(cp);
    assert(base && base !== alt, cp.toString(16));
    // Several regional codepoints share one outline, but Inter distinguishes them.
    if (
      protectedBases.has(base) ||
      (lookup.mapping.has(base) && lookup.mapping.get(base) !== alt)
    ) {
      const copy = flatCloneGlyph(base);
      copy.name = `regional${cp.toString(16)}`;
      for (const l of font.gsub.lookups) {
        if (l instanceof Ot.Gsub.Single && l.mapping.has(base))
          l.mapping.set(copy, l.mapping.get(base));
        if (l instanceof Ot.Gsub.Chaining)
          for (const rule of l.rules)
            for (const set of rule.match) if (set.has(base)) set.add(copy);
      }
      const cls = font.gdef?.glyphClassDef?.get(base);
      if (cls) font.gdef.glyphClassDef.set(copy, cls);
      split.push(copy);
      font.cmap.unicode.set(cp, copy);
      base = copy;
    }
    lookup.mapping.set(base, alt);
  }
  font.glyphs = Ot.ListGlyphStoreFactory.createStoreFromList([
    ...font.glyphs.decideOrder(),
    ...split,
  ]);
  const uiNameID = Math.max(255, ...font.name.records.map(r => r.nameID)) + 1;
  font.name.records.push({
    platformID: 3,
    encodingID: 1,
    languageID: 1033,
    nameID: uiNameID,
    value: "Inter punctuation and enclosed characters",
  });
  const params = Sigma.DependentPair.create(Ot.GsubGpos.FeatureParams.TID_StylisticSet, {
    uiNameID,
  });
  const feature = { tag, params, lookups: [lookup] };
  // Substitute before calt and the original Inter stylistic sets.
  font.gsub.lookups.unshift(lookup);
  font.gsub.features.push(feature);
  for (const script of font.gsub.scripts.values()) {
    for (const lang of [script.defaultLanguage, ...script.languages.values()])
      if (lang) lang.features.push(feature);
  }
}

// Bring in only encoded outlines. Importing the entire GSUB would change Inter's shaping.
export function fillMissing(font, donor) {
  assert.equal(font.head.unitsPerEm, donor.head.unitsPerEm);
  const additions = new Set();
  for (const [cp, g] of donor.cmap.unicode.entries()) {
    if (font.cmap.unicode.get(cp) || isIdeograph(cp) || isKorean(cp)) continue;
    additions.add(g);
    font.cmap.unicode.set(cp, g);
  }
  let id = 0;
  for (const g of additions) {
    g.name = `io${id++}`;
    const cls = donor.gdef?.glyphClassDef?.get(g);
    if (cls) font.gdef?.glyphClassDef?.set(g, cls);
  }
  font.glyphs = Ot.ListGlyphStoreFactory.createStoreFromList([
    ...font.glyphs.decideOrder(),
    ...additions,
  ]);
  return additions.size;
}
