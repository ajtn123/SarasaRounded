import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { setFontMetadata } from "../make/pass1/metadata.mjs";

const config = JSON.parse(fs.readFileSync("config.json"));
const languages = { en_US: 1033, zh_CN: 2052, zh_TW: 1028, zh_HK: 3076, ja_JP: 1041, ko_KR: 1042 };
const regional = { SC: 0x40000, TC: 0x100000, HC: 0x100000, CL: 0x100000, J: 0x20000, K: 0x280000 };

test("all release faces localize their names and keep CP437 out of the Symbol bit", () => {
  for (const family of config.familyOrder)
    for (const region of config.subfamilyOrder)
      for (const key of config.styleOrder) {
        const font = {
          os2: { usWeightClass: 400, ulCodePageRange1: 2, ulCodePageRange2: 4 },
          head: {},
          name: { records: [] },
          gsub: { features: [] },
        };
        const naming = config.families[family].naming;
        const style = config.styles[key].name;
        setFontMetadata(font, config.codePages[region], {
          languages: config.nameLanguages,
          naming,
          style,
          region,
          copyright: "test",
          version: "Version 1",
        });
        const records = id => font.name.records.filter(r => r.nameID === id);
        for (const id of [1, 2, 3, 4, 16, 17]) assert.equal(records(id).length, 6);
        for (const [locale, lang] of Object.entries(languages)) {
          assert.equal(
            records(16).find(r => r.languageID === lang)?.value,
            `${naming[locale]} ${region}`,
          );
        }
        assert.deepEqual(
          records(6).map(r => r.value),
          [`${naming.en_US} ${region} ${style}`.replaceAll(" ", "-")],
        );
        assert.equal(font.os2.ulCodePageRange1 >>> 0, regional[region] | 3);
        assert.equal(font.os2.ulCodePageRange2 >>> 0, 0x80000004);
      }
});
