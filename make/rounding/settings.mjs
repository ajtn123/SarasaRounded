import assert from "node:assert/strict";
import fs from "node:fs";

/**
 * All distances are in the final 1000-unit em. Italics inherit the settings
 * of their upright weight before dilation and contour edits.
 * @typedef {{outer:number, inner:number, stem:number, Iosevka:number, Inter:number}} WeightRounding
 */
const config = JSON.parse(fs.readFileSync(new URL("../../config.json", import.meta.url)));
export const settings = config.rounding;
for (const flag of ["removeFeet", "separateDots", "roundSlantedCaps"])
  assert.equal(typeof settings[flag], "boolean", `rounding.${flag}`);
assert(
  Number.isFinite(settings.latinInnerRatio) &&
    settings.latinInnerRatio >= 0 &&
    settings.latinInnerRatio <= 1,
  "rounding.latinInnerRatio",
);
for (const style of config.styleOrder) {
  const weight = config.styles[style].uprightStyleMap ?? style;
  const spec = settings.weights[weight];
  for (const key of ["outer", "inner", "stem", "Iosevka", "Inter"]) {
    const n = spec?.[key];
    assert(
      Number.isFinite(n) && (key === "inner" ? n >= 0 : n > 0),
      `rounding.weights.${weight}.${key}`,
    );
  }
}
for (const name of ["Iosevka", "Inter"]) {
  const radii = settings.proofRadii[name];
  assert(
    Array.isArray(radii) &&
      radii.every(n => Number.isFinite(n) && n > 0 && n <= 64) &&
      new Set(radii).size === radii.length,
    `rounding.proofRadii.${name}`,
  );
  for (const [weight, spec] of Object.entries(settings.weights))
    assert(spec[name] <= 64, `rounding.weights.${weight}.${name}`);
}

/** Convert a Western outer radius to an integer inner radius. */
export const latinInner = radius => Math.round(radius * settings.latinInnerRatio);

/** Scale cap and foot geometry relative to the reference stroke weight. */
export const stemScale = stem => stem / settings.weights.Regular.stem;
