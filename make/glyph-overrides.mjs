import assert from "node:assert/strict";

import { Ot } from "ot-builder";

import { buildContinuousEmDash } from "./punct/build-continuous-em-dash.mjs";

// Source Han Sans Regular, 1000 UPM. Match the actual edge, not a glyph or point index.
const fixes = [
  // Remove the short reverse line by ending the preceding cubic at the next corner.
  ["㩷", 305, 336, 311, 338],
  ["腛", 346, -32, 341, -42],
  ["뉹", 444, -20, 458, -15],
];

function correctSourceHan(font) {
  const name = font.name.records.find(r => r.nameID === 6 && typeof r.value === "string")?.value;
  if (!name?.startsWith("SourceHanSans")) return;
  assert.equal(font.head.unitsPerEm, 1000);
  const { Corner, Follow } = Ot.Glyph.PointType;
  // 码: join the short tail of the right curve and level the foot of 石.
  const ma = font.cmap.unicode.get("码".codePointAt(0));
  if (ma) {
    for (const c of ma.geometry.contours) {
      const bend = c.findIndex(p => p.kind === Corner && p.x > 920 && p.y >= 365 && p.y < 375);
      if (
        bend >= 0 &&
        c[bend + 1]?.kind === Ot.Glyph.PointType.Lead &&
        c[bend + 3]?.x > 925 &&
        c[bend + 3]?.y > 380
      )
        c.splice(bend, 3);
      const foot = c.findIndex(p => p.kind === Corner && p.x < 140 && p.y < 0);
      if (
        foot >= 0 &&
        c[foot + 1]?.y === c[foot].y &&
        c[foot + 2]?.x === c[foot + 1].x &&
        c[foot + 2].y > 0
      ) {
        c[foot].y = c[foot + 2].y;
        c.splice(foot + 1, 2);
      }
    }
  }
  if (!name.endsWith("-Regular")) return;
  for (const [ch, x, y, endX, endY] of fixes) {
    const glyph = font.cmap.unicode.get(ch.codePointAt(0));
    if (!glyph) continue;
    let matches = 0;
    for (const c of glyph.geometry.contours) {
      const i = c.findIndex(
        (p, j) =>
          p.kind === Corner &&
          p.x === x &&
          p.y === y &&
          c[j + 1]?.kind === Corner &&
          c[j + 1].x === endX &&
          c[j + 1].y === endY,
      );
      if (i < 0) continue;
      matches++;
      assert.equal(c[i - 1]?.kind, Follow, ch);
      c.splice(i, 1);
    }
    if (matches || name === "SourceHanSansSC-Regular")
      assert.equal(matches, 1, `Review Regular outline correction for ${ch}`);
  }
}

export function prepareEastAsianGlyphs(font, part) {
  if (part === "kanji" || part === "hangul") correctSourceHan(font);
}

export function prepareLatinGlyphs(font) {
  // Absorb short vertical stubs at the ends of the curves of 2 across weights.
  const two = font.cmap.unicode.get("2".codePointAt(0)).geometry;
  two.contours = two.contours.map(c =>
    c.filter((p, i) => {
      if (p.kind) return true;
      const prev = c.at(i - 1),
        next = c[(i + 1) % c.length];
      const neighbor = prev.kind ? next : prev;
      return !(
        prev.kind !== next.kind &&
        !neighbor.kind &&
        p.x === neighbor.x &&
        Math.abs(p.y - neighbor.y) <= 8
      );
    }),
  );
}

// Punctuation substitutions and width overrides.
export const interpunct = 0x00b7;
export const localizePunctuation = cp => cp !== 0x2010;
export function applyDashOverrides(font) {
  const emDash = 0x2014;
  buildContinuousEmDash(font, emDash);
  aliasFeatMap(font, "vert", emDash, 0x2015);
}

function aliasFeatMap(font, tag, uFrom, uTo) {
  if (!font.gsub) return;
  const gFrom = font.cmap.unicode.get(uFrom);
  const gTo = font.cmap.unicode.get(uTo);
  if (!gFrom || !gTo) return;

  const affectedLookups = [];
  for (const feature of font.gsub.features) {
    if (feature.tag === tag) {
      for (const lookup of feature.lookups) affectedLookups.push(lookup);
    }
  }

  for (const lookup of affectedLookups) {
    if (!(lookup instanceof Ot.Gsub.Single)) continue;
    const existing = lookup.mapping.get(gTo);
    if (existing) lookup.mapping.set(gFrom, existing);
  }
}

const sanitizerTypesModular = {
  "\u00b7": "interpunct",
  "“": "quoteLeft",
  "‘": "quoteLeft",
  "’": "quoteRight",
  "”": "quoteRight",
  "\u2010": "stretchHalf",
  "\u2011": "stretchHalf",
  "\u2012": "stretchHalf",
  "\u2013": "stretchHalf",
  "\u2014": "stretchAuto",
  "\u2015": "stretchAuto",
  "\u2025": "ellipsis",
  "\u2026": "ellipsis",
  "\u2e3a": "stretchDual",
  "\u2e3b": "stretchTri",
  "\u31b4": "half",
  "\u31b5": "half",
  "\u31b6": "half",
  "\u31b7": "half",
  "\u31bb": "half",
};

const sanitizerTypesPwid = {
  "\u00b7": "interpunct",
  "“": "ident",
  "‘": "ident",
  "’": "ident",
  "”": "ident",
  "\u2010": "half",
  "\u2025": "ellipsis",
  "\u2026": "ellipsis",
  "\u2e3a": "stretchDual",
  "\u2e3b": "stretchTri",
  "\u31b4": "half",
  "\u31b5": "half",
  "\u31b6": "half",
  "\u31b7": "half",
  "\u31bb": "half",
};

export function symbolOverrides(flags) {
  return flags.pwid ? sanitizerTypesPwid : sanitizerTypesModular;
}
