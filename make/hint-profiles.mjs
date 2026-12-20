import assert from "node:assert/strict";
import fs from "node:fs";

export const { hint } = JSON.parse(
  fs.readFileSync(new URL("../config.json", import.meta.url), "utf8"),
);

/** The CFF FDSelect indices must match the order returned by profiles(). */
export const groups = Object.freeze({ latin: 0, han: 1, kana: 2, hangul: 3, symbols: 4, tiles: 5 });

/** Require ordered pairs of alignment zones, expressed in 1000 UPM units. */
function zones(values, label) {
  assert(
    Array.isArray(values) && values.length > 0 && values.length <= 14 && values.length % 2 === 0,
    label,
  );
  assert(
    values.every((v, i) => Number.isInteger(v) && (!i || v >= values[i - 1])),
    label,
  );
  return values;
}

/** Supply the first stem width by default, unless a measured standard is given. */
function profile(label, values, { stemSnapH, stemSnapV, stdHW, stdVW }) {
  for (const [stems, standard] of [
    [stemSnapH, stdHW],
    [stemSnapV, stdVW],
  ]) {
    assert(Array.isArray(stems) && stems.length > 0 && stems.length <= 12, label);
    assert(
      stems.every((v, i) => Number.isInteger(v) && v > 0 && (!i || v > stems[i - 1])),
      label,
    );
    assert(stems.includes(standard ?? stems[0]), label);
  }
  const row = [label, zones(values, label), stemSnapH, stemSnapV];
  if (stdHW !== undefined || stdVW !== undefined)
    row.push(stdHW ?? stemSnapH[0], stdVW ?? stemSnapV[0]);
  return row;
}

/**
 * Resolve six CFF hint profiles for one face. Italics share their upright
 * measurements. Mono uses the rounded Iosevka H/x/O/o and the proportional
 * faces use Inter at 1000 UPM. East Asian references are SHS SC 田, あ, 한
 * and ，, with Medium mapped to SemiBold. Tiles stay unhinted for joins.
 * @param {{head:{unitsPerEm:number}}} font
 * @param {"Mono"|"Gothic"|"Ui"} family
 * @param {string} weight Upright weight key from config.hint.weights
 * @returns {Array} Rows of label, BlueValues, StemSnapH/V and optional StdHW/VW
 */
export function profiles(font, family, weight) {
  assert.equal(font.head.unitsPerEm, 1000);
  assert(["Mono", "Gothic", "Ui"].includes(family), family);
  assert(Object.hasOwn(hint.weights, weight), weight);
  const m = hint.weights[weight];
  const latin = family === "Mono" ? m.mono : m.inter;
  const { mono, eastAsian, symbols } = hint.zones;
  return [
    profile("Latin", family === "Mono" ? mono : latin.zones, {
      stemSnapH: [latin.stdHW],
      stemSnapV: [latin.stdVW],
    }),
    profile("Han", eastAsian, m.han),
    profile("Kana", eastAsian, m.kana),
    profile("Hangul", eastAsian, m.hangul),
    profile("Symbols", symbols, m.symbols),
    ["Tiles", [], [], []],
  ];
}
