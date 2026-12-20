import fs from "node:fs";

import { CliProc, Ot } from "ot-builder";

import { saveFeatureParams } from "../helpers/feature-params.mjs";

const config = JSON.parse(fs.readFileSync(new URL("../../config.json", import.meta.url)));
const variants = new Set(config.latinGroups.Iosevka.variants);

// VRLG and the other language-specific ligature switches are independent of shape variants.
export const isVariant = tag => /^(cv[0-9]{2}|ss[0-9]{2}|V[ADLSX][A-Z]{2})$/.test(tag);
const keep = ({ tag }) => !isVariant(tag) || variants.has(tag);

export function prepareLatinSource(font) {
  const restoreParams = saveFeatureParams(font);
  const { gsub } = font;
  gsub.features = gsub.features.filter(keep);
  for (const script of gsub.scripts.values()) {
    for (const lang of [script.defaultLanguage, ...script.languages.values()]) {
      if (lang) lang.features = lang.features.filter(keep);
    }
  }
  CliProc.gcFont(font, Ot.ListGlyphStoreFactory);
  // CFF does not need standalone glyph slots for TrueType components.
  const flat = new Map();
  for (const g of font.glyphs.decideOrder()) {
    if (g.geometry && !g.geometry.contours) {
      flat.set(
        g,
        new Ot.Glyph.ContourSet(Ot.GeometryUtil.apply(Ot.GeometryUtil.Flattener, g.geometry)),
      );
    }
  }
  for (const [g, geometry] of flat) g.geometry = geometry;
  CliProc.gcFont(font, Ot.ListGlyphStoreFactory);
  restoreParams();
}
