import { CliProc, Ot } from "ot-builder";

import { dropGlyphNames } from "../helpers/drop.mjs";
import { saveFeatureParams } from "../helpers/feature-params.mjs";
import { simplifySingleSub } from "../helpers/feature-simplify.mjs";
import { readFont, writeFont } from "../helpers/font-io.mjs";
import { eastAsianSlantDegrees, italize } from "../helpers/geometry.mjs";

import { compactCoordinates } from "./compact.mjs";

/** Append Hangul then Han. The hint classifier relies on this exact order. */
export default (async function makeFont(argv) {
  const main = await readFont(argv.main);
  const restoreParams = saveFeatureParams(main);
  const kanji = await readFont(argv.kanji);
  const hangul = await readFont(argv.hangul);

  addTrivialGdef(kanji);
  addTrivialGdef(hangul);

  if (argv.italize) {
    italize(kanji, eastAsianSlantDegrees);
    italize(hangul, eastAsianSlantDegrees);
  }

  CliProc.mergeFonts(main, hangul, Ot.ListGlyphStoreFactory);
  CliProc.mergeFonts(main, kanji, Ot.ListGlyphStoreFactory);

  shareFeatures(main.gsub);
  shareFeatures(main.gpos);
  CliProc.consolidateFont(main);

  restoreParams();
  const count = main.glyphs.decideOrder().length;
  if (count > 65535) throw new Error(`${argv.o} exceeds 65535 glyphs (${count}).`);
  dropGlyphNames(main);
  simplifySingleSub(main.gsub, "vert");
  simplifySingleSub(main.gsub, "vrt2");

  prepareCidFont(main);
  compactCoordinates(main);

  await writeFont(argv.o, main);
});

function addTrivialGdef(font) {
  if (!font.gdef) {
    font.gdef = new Ot.Gdef.Table();
  }
  if (!font.gdef.glyphClassDef?.size) {
    font.gdef.glyphClassDef = new Map();
    for (const g of font.glyphs.decideOrder()) {
      font.gdef.glyphClassDef.set(g, Ot.Gdef.GlyphClass.Base);
    }
  }
}

function shareFeatures(table) {
  if (!table?.scripts) return;
  const langDflt = table.scripts.get("DFLT").defaultLanguage;

  for (const [scriptTag, script] of table.scripts) {
    if (script.defaultLanguage && isFarEastScript(scriptTag)) {
      script.defaultLanguage.features = [...script.defaultLanguage.features, ...langDflt.features];
    }

    for (const [langTag, lang] of script.languages) {
      if (isFarEastScript(scriptTag) || isFarEastLanguage(langTag)) {
        lang.features = [...lang.features, ...langDflt.features];
      }
    }
  }
}

function isFarEastScript(tag) {
  return tag === "hani" || tag === "kana" || tag === "bopo" || tag === "hang";
}
function isFarEastLanguage(tag) {
  tag = tag.trim();
  return tag === "JAN" || tag === "KOR" || tag === "ZHS" || tag === "ZHT" || tag === "ZHH";
}

// Rebuild the CID namespace after merging three independent glyph orders.
function prepareCidFont(font) {
  const cff = new Ot.Cff.Table(1);
  const name = id => font.name.records.find(r => r.nameID === id && r.languageID === 1033).value;
  cff.postScriptFontName = name(6);
  cff.topDict.familyName = name(1);
  cff.topDict.fullName = name(4);
  cff.topDict.isFixedPitch = Boolean(font.post.isFixedPitch);
  cff.topDict.italicAngle = font.post.italicAngle;
  cff.topDict.cidCount = font.glyphs.decideOrder().length;
  cff.cid = new Ot.Cff.CID();
  const fd = new Ot.Cff.FontDict();
  fd.cidFontName = cff.postScriptFontName;
  fd.privateDict = new Ot.Cff.PrivateDict();
  fd.privateDict.defaultWidthX = 1000;
  cff.fdArray = [fd];
  cff.fdSelect = new Map();
  for (const glyph of font.glyphs.decideOrder()) cff.fdSelect.set(glyph, 0);
  font.cff = cff;
}
