import assert from "node:assert/strict";

import { Ot } from "ot-builder";

const { CodePageRange1: cp } = Ot.Os2;
const pageBits = { jis: cp.CP932, gbk: cp.CP936, big5: cp.CP950, korean: cp.CP949 | cp.CP1361 };

/** Add the shared Windows code pages without changing Unicode coverage or inherited flags. */
export function setFontMetadata(font, codePages, names) {
  nameFont(font, names);

  // Set fsSelection
  font.os2.fsSelection |= Ot.Os2.FsSelection.USE_TYPO_METRICS;
  font.os2.fsSelection &= ~Ot.Os2.FsSelection.WWS;

  // clear achVendID
  font.os2.achVendID = "????";

  // Fix Inter's usWeightClass
  font.os2.usWeightClass = 100 * Math.round(font.os2.usWeightClass / 100);

  for (const page of codePages) {
    assert(Object.hasOwn(pageBits, page), `Unknown code page ${page}`);
    font.os2.ulCodePageRange1 |= pageBits[page];
  }
  font.os2.ulCodePageRange1 |= cp.CP1252;
  // Bit 31 of the first word means Symbol. CP437 belongs in the second.
  font.os2.ulCodePageRange2 |= Ot.Os2.CodePageRange2.CP437;

  // Set Panose bits
  font.os2.panose = {
    bFamilyType: 2,
    bSerifStyle: 0,
    bWeight: (1 + font.os2.usWeightClass / 100) | 0,
    // GDI forces CFF glyphs to the Latin cell width with PANOSE Monospaced (9).
    // Keep post.isFixedPitch for DirectWrite and let GDI read each advance.
    bProportion: 0,
    bContrast: 0,
    bStrokeVariation: 0,
    bArmStyle: 0,
    bLetterform: 0,
    bMidline: 0,
    bXHeight: 0,
  };

  // Set head bits
  font.head.flags |=
    Ot.Head.Flags.BaseLineYAt0 |
    Ot.Head.Flags.LeftSidebearingAtX0 |
    Ot.Head.Flags.ForcePpemToBeInteger |
    Ot.Head.Flags.InstructionsMayDependOnPointSize;
}

/** Emit localized family names while keeping one English PostScript identity. */
function nameFont(font, { languages, naming, region, style, copyright, version }) {
  assert(
    languages.includes("en_US") && new Set(languages).size === languages.length,
    "Expected unique name languages including en_US",
  );
  const recs = [];
  for (const locale of languages) {
    assert(Object.hasOwn(langIDMap, locale) && naming[locale], `Missing family name for ${locale}`);
    createNameTuple(recs, langIDMap[locale], `${naming[locale]} ${region}`, style);
  }
  recs.push(nameEntry(WIN, UNICODE, langIDMap.en_US, COPYRIGHT, copyright));
  recs.push(nameEntry(WIN, UNICODE, langIDMap.en_US, VERSION, version));
  const ids = new Set(
    font.gsub.features.flatMap(f => {
      const p = f.params?.value;
      return p
        ? [p.uiNameID, p.featUiLabelNameId, p.featUiTooltipTextNameId, p.sampleTextNameId].filter(
            id => id >= 256,
          )
        : [];
    }),
  );
  font.name.records = recs.concat(font.name.records.filter(r => ids.has(r.nameID)));
}

const WIN = 3;
const UNICODE = 1;

const COPYRIGHT = 0;
const FAMILY = 1;
const STYLE = 2;
const UNIQUE_NAME = 3;
const FULL_NAME = 4;
const VERSION = 5;
const POSTSCRIPT = 6;
const PREFERRED_FAMILY = 16;
const PREFERRED_STYLE = 17;
export const langIDMap = {
  en_US: 1033,
  zh_CN: 2052,
  zh_TW: 1028,
  zh_HK: 3076,
  ja_JP: 1041,
  ko_KR: 1042,
};

function nameEntry(p, e, l, n, str) {
  return { platformID: p, encodingID: e, languageID: l, nameID: n, value: str };
}
function toPostscriptName(name) {
  return name.replace(/ /g, "-");
}

function compatibilityName(family, style) {
  if (style === "Regular" || style === "Bold" || style === "Italic" || style === "Bold Italic") {
    return { family, style };
  } else {
    if (/^Extra/.test(style)) {
      // Prevent name overflow
      style = style.replace(/^Extra/, "X");
    }
    if (/Italic/.test(style)) {
      return {
        family: `${family} ${style.replace(/Italic/, "").trim()}`,
        style: "Italic",
      };
    } else {
      return { family: `${family} ${style}`, style: "Regular" };
    }
  }
}

function createNameTuple(sink, langID, family, style) {
  const compat = compatibilityName(family, style);
  sink.push(nameEntry(WIN, UNICODE, langID, PREFERRED_FAMILY, family));
  sink.push(nameEntry(WIN, UNICODE, langID, PREFERRED_STYLE, style));
  sink.push(nameEntry(WIN, UNICODE, langID, FAMILY, compat.family));
  const compatStyle = compat.style;
  sink.push(nameEntry(WIN, UNICODE, langID, STYLE, compatStyle));
  if (compatStyle === "Regular") {
    sink.push(nameEntry(WIN, UNICODE, langID, FULL_NAME, `${compat.family}`));
  } else {
    sink.push(nameEntry(WIN, UNICODE, langID, FULL_NAME, `${compat.family} ${compatStyle}`));
  }
  sink.push(nameEntry(WIN, UNICODE, langID, UNIQUE_NAME, `${family} ${style}`));
  if (langID === langIDMap.en_US) {
    sink.push(nameEntry(WIN, UNICODE, langID, POSTSCRIPT, toPostscriptName(`${family} ${style}`)));
  }
}
