import fs from "node:fs";
import path from "node:path";
import * as url from "node:url";

import { CliProc, Ot } from "ot-builder";

import { bakeFeature } from "../helpers/bake-feature.mjs";
import { dropCharacters, dropFeature } from "../helpers/drop.mjs";
import { saveFeatureParams } from "../helpers/feature-params.mjs";
import { readFont, writeFont } from "../helpers/font-io.mjs";
import { eastAsianSlantDegrees, italize, verticalOriginEm } from "../helpers/geometry.mjs";
import { isIdeograph, isKorean, isPua } from "../helpers/unicode-kind.mjs";

import { addInterAlternates, fillMissing, interAlternates } from "./inter.mjs";
import { setFontMetadata } from "./metadata.mjs";

const __dirname = url.fileURLToPath(new URL(".", import.meta.url));
const globalConfig = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../config.json")));
const ENCODINGS = globalConfig.os2encodings;
const { iosevka, inter, shs, shanggu } = globalConfig.fontSources;

export default pass;
/** Merge Western and punctuation sources while retaining feature parameters and localized names. */
async function pass(argv) {
  const main = await readFont(argv.main);
  const restoreParams = saveFeatureParams(main);
  const as = await readFont(argv.as);
  const ws = await readFont(argv.ws);
  const feMisc = await readFont(argv.feMisc);

  if (main.head.unitsPerEm !== 1000) CliProc.rebaseFont(main, 1000);

  // Bake tnum for UI
  if (argv.tnum) bakeFeature("tnum", main, c => c !== 0x2d && !isPua(c));

  if (argv.latinCfg?.bakeFeatures) {
    for (const feature of argv.latinCfg.bakeFeatures) {
      const filter = feature.range
        ? c => c >= feature.range[0].codePointAt(0) && c <= feature.range[1].codePointAt(0)
        : _ => true;
      bakeFeature(feature.tag, main, filter);
    }
  }
  if (argv.latinCfg?.dropFeatures) {
    dropFeature(main.gsub, argv.latinCfg.dropFeatures);
    dropFeature(main.gpos, argv.latinCfg.dropFeatures);
  }

  initVhea(main, as);

  const forms = argv.mono ? null : interAlternates(main, as, ws);

  if (argv.italize) {
    italize(as, eastAsianSlantDegrees);
    italize(ws, eastAsianSlantDegrees);
    italize(feMisc, eastAsianSlantDegrees);
  }

  CliProc.mergeFonts(main, ws, Ot.ListGlyphStoreFactory);
  CliProc.mergeFonts(main, as, Ot.ListGlyphStoreFactory, { preferOverride: true });
  CliProc.mergeFonts(main, feMisc, Ot.ListGlyphStoreFactory);

  dropCharacters(main, c => isIdeograph(c) || isKorean(c)); // Further filter out FE glyphs
  restoreParams();
  if (forms) {
    addInterAlternates(main, forms);
    const fallback = await readFont(argv.fallback);
    initVhea(fallback, as);
    fillMissing(main, fallback);
  }
  const restoreMerged = saveFeatureParams(main);
  const eastAsian = argv.subfamily === shanggu.region ? shanggu : shs;
  setFontMetadata(
    main,
    !!argv.mono,
    globalConfig.nameTupleSelector[argv.subfamily],
    ENCODINGS[argv.subfamily],
    {
      en_US: {
        copyright: [!argv.mono && inter.copyright, iosevka.copyright, eastAsian.copyright]
          .filter(Boolean)
          .join(" "),
        version: `Version ${argv.version}`,
        family: `${globalConfig.families[argv.family].naming.en_US} ${argv.subfamily}`,
        style: globalConfig.styles[argv.style].name,
      },
      ...Object.fromEntries(
        globalConfig.nameTupleSelector[argv.subfamily]
          .filter(locale => locale !== "en_US")
          .map(locale => [
            locale,
            {
              family: `${globalConfig.families[argv.family].naming[locale]} ${argv.subfamily}`,
              style: globalConfig.styles[argv.style].name,
            },
          ]),
      ),
    },
  );

  CliProc.gcFont(main, Ot.ListGlyphStoreFactory);

  restoreMerged();
  await writeFont(argv.o, main);
}

function initVhea(main, as) {
  main.vhea = structuredClone(as.vhea);
  for (const g of main.glyphs.decideOrder()) {
    g.vertical = {
      start: main.head.unitsPerEm * verticalOriginEm,
      end: main.head.unitsPerEm * verticalOriginEm - main.head.unitsPerEm,
    };
  }
}
