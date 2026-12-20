import { Ot } from "ot-builder";

const punctuation = new Set([..."·‐‑‒–—―‖‘’‚“”„‥…‧※‼⁇⁈⁉"].map(c => c.codePointAt(0)));

function isEastAsian(cp) {
  return (
    punctuation.has(cp) ||
    (cp >= 0x3000 && cp <= 0x312f) ||
    (cp >= 0x31a0 && cp <= 0x31bf) ||
    (cp >= 0x31f0 && cp <= 0x31ff) ||
    (cp >= 0x1aff0 && cp <= 0x1b16f) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff01 && cp <= 0xff65 && !/[A-Za-z0-9]/.test(String.fromCodePoint(cp - 0xfee0))) ||
    (cp >= 0xff66 && cp <= 0xff9f)
  );
}

// Include unencoded vertical and localized forms, protecting Western cmap entries.
export function eastAsianGlyphs(font) {
  const selected = new Set(),
    protectedGlyphs = new Set();
  for (const [cp, g] of font.cmap.unicode.entries()) {
    // Canonical aliases of CJK punctuation can share the same glyph.
    const normalized = String.fromCodePoint(cp).normalize("NFC");
    const east = isEastAsian(cp) || isEastAsian(normalized.codePointAt(0));
    (east ? selected : protectedGlyphs).add(g);
  }
  for (const g of protectedGlyphs) selected.delete(g);
  const substitutions = font.gsub?.lookups.filter(l => l instanceof Ot.Gsub.Single) ?? [];
  let size;
  do {
    size = selected.size;
    for (const lookup of substitutions)
      for (const [from, to] of lookup.mapping) {
        if (selected.has(from) && !protectedGlyphs.has(to)) selected.add(to);
      }
  } while (size !== selected.size);
  return selected;
}
