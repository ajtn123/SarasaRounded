import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { langIDMap, setFontMetadata } from "../make/pass1/metadata.mjs";

const config = JSON.parse(fs.readFileSync("config.json"));

// OS/2 bits 17–21 represent CP932, CP936, CP949, CP950 and CP1361.
const cjkPages = 0x3e0000;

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
        setFontMetadata(font, config.codePages, {
          naming,
          style,
          region,
          copyright: "test",
          version: "Version 1",
        });
        const records = id => font.name.records.filter(r => r.nameID === id);
        for (const id of [1, 2, 3, 4, 16, 17])
          assert.equal(records(id).length, Object.keys(naming).length);
        for (const locale of Object.keys(naming)) {
          const lang = langIDMap[locale];
          assert.equal(
            records(16).find(r => r.languageID === lang)?.value,
            `${naming[locale]} ${region}`,
          );
        }
        assert.deepEqual(
          records(6).map(r => r.value),
          [`${naming.en_US} ${region} ${style}`.replaceAll(" ", "-")],
        );
        assert.equal(font.os2.ulCodePageRange1 >>> 0, cjkPages | 3);
        assert.equal(font.os2.ulCodePageRange2 >>> 0, 0x80000004);
      }
});

test("each family supplies its own locales and must define a PostScript identity", () => {
  const font = {
    os2: { usWeightClass: 400 },
    head: {},
    name: { records: [] },
    gsub: { features: [] },
  };
  const names = {
    region: "SC",
    style: "Regular",
    version: "Version 1",
    copyright: config.fontSources.inter.copyright,
  };
  assert(names.copyright.endsWith("."));
  const apply = naming => setFontMetadata(font, [], { ...names, naming });
  apply({ ja_JP: "Test JP", en_US: "Test" });
  assert.deepEqual(
    font.name.records.filter(r => r.nameID === 16).map(r => r.languageID),
    [1041, 1033],
  );
  assert.throws(() => apply({ ja_JP: "Test JP" }), /en_US/);
  assert.throws(() => apply({ en_US: "Test", unknown: "Test" }), /unknown/);
});
