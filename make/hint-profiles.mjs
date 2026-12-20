import assert from "node:assert/strict";

// Upright measurements also apply to the corresponding italic. Iosevka widths
// come from the rounded H, zones from H/x/O/o. Inter uses its CFF private DICT
// scaled from 2048 to 1000 units. East Asian stem values use the Source Han
// Sans SC private DICTs for 田, あ, 한 and ， as shared regional references.
// SemiBold uses Medium for the East Asian sources, as in config.json.
const metrics = {
  ExtraLight: {
    mono: [37, 40],
    inter: [[-9, 0, 546, 555, 728, 737], 41, 45],
    han: [[29], [29]],
    kana: [[30], [30]],
    hangul: [[30], [33]],
    symbols: [[14, 30], [30, 41], 30, 30],
  },
  Light: {
    mono: [56, 61],
    inter: [[-10, 0, 546, 556, 728, 738], 60, 68],
    han: [
      [41, 68],
      [39, 65],
    ],
    kana: [[48], [48]],
    hangul: [[45], [47]],
    symbols: [[14, 40], [16, 42], 40, 42],
  },
  Regular: {
    mono: [70, 78],
    inter: [[-12, 0, 546, 558, 728, 739], 78, 90],
    han: [
      [58, 65, 84],
      [63, 73, 89],
    ],
    kana: [[72], [74]],
    hangul: [[39, 50, 65], [49, 60, 75], 65, 75],
    symbols: [[32, 40, 66], [32, 43, 69], 66, 69],
  },
  SemiBold: {
    mono: [88, 100],
    inter: [[-12, 0, 546, 558, 728, 741], 107, 129],
    han: [[46, 72, 98], [53, 79, 105], 72, 79],
    kana: [[53, 64, 90], [53, 95], 90, 95],
    hangul: [
      [75, 83, 101],
      [95, 106, 121],
    ],
    symbols: [[33, 48, 75], [33, 47, 76], 75, 76],
  },
  Bold: {
    mono: [96, 111],
    inter: [[-12, 0, 546, 558, 728, 741], 122, 148],
    han: [[69, 95, 121], [78, 104, 130], 95, 104],
    kana: [[62, 94, 119], [62, 102, 125], 119, 125],
    hangul: [[96, 107, 122], [99, 125, 151], 96, 125],
    symbols: [[37, 91, 117], [37, 91, 117], 91, 91],
  },
};

// Each row is [label, BlueValues, StemSnapH, StemSnapV, StdHW?, StdVW?].
// The first stem in each list is the default unless explicitly overridden.
export function profiles(font, family, weight) {
  assert.equal(font.head.unitsPerEm, 1000);
  assert(["Mono", "Gothic", "Ui"].includes(family), family);
  assert(Object.hasOwn(metrics, weight), weight);
  const m = metrics[weight];
  const [zones, h, v] = family === "Mono" ? [[-8, 0, 520, 528, 735, 743], ...m.mono] : m.inter;
  const inactive = [-250, -250, 1100, 1100];
  return [
    ["Latin", zones, [h], [v]],
    ["Han", inactive, ...m.han],
    ["Kana", inactive, ...m.kana],
    ["Hangul", inactive, ...m.hangul],
    ["Symbols", [-1100, -1100, 1900, 1900], ...m.symbols],
    ["Tiles", [], [], []],
  ];
}
