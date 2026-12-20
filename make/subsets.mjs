import assert from "node:assert/strict";
import fs from "node:fs/promises";

import { FontIo } from "ot-builder";

import { readFont } from "./helpers/font-io.mjs";
import { isIdeograph, isKorean } from "./helpers/unicode-kind.mjs";

/**
 * Register the three disjoint East Asian subsets for one upright face.
 * @param {import("./rounding/settings.mjs").WeightRounding} rounding
 */
export function registerSubsets(build, source, region, weight, rounding) {
  const { file, phony } = build.ruleTypes;
  const { de, fu } = build.rules;
  const common = ["font-io", "unicode-kind", "drop"];

  function subset(name, ...helpers) {
    const recipe = `make/${name}/build.mjs`;
    return file(`build/${name}/${region}-${weight}.otf`, async (t, out) => {
      const [input] = await t.need(
        source,
        de(out.dir),
        fu(recipe),
        fu("make/glyph-overrides.mjs"),
        fu("make/subsets.mjs"),
        ...[...common, ...helpers].map(h => fu(`make/helpers/${h}.mjs`)),
      );
      await build.actions.node(recipe, { main: input.full, o: out.full });
    });
  }

  const parts = [
    subset("kanji", "sort-glyphs"),
    subset("hangul", "alias-feature", "geometry"),
    subset("non-kanji", "alias-feature"),
  ];
  function roundedSubset(part, source) {
    return file(`build/${part}-rounded/${region}-${weight}.otf`, async (t, out) => {
      const [input] = await t.need(
        source,
        de(out.dir),
        fu("config.json"),
        fu("make/subsets.mjs"),
        fu("make/helpers/font-io.mjs"),
        fu("make/glyph-overrides.mjs"),
        ...[
          "build",
          "settings",
          "feet",
          "round-contour",
          "separate-dots",
          "select",
          "geometry",
          "contours",
          "crossings",
          "resolve-crossings",
        ].map(name => fu(`make/rounding/${name}.mjs`)),
      );
      await build.actions.node("make/rounding/build.mjs", {
        part,
        weight,
        rounding,
        main: input.full,
        o: out.full,
      });
    });
  }
  const names = ["kanji", "hangul", "non-kanji"];
  const rounded = names.map((name, i) => roundedSubset(name, parts[i]));
  const targets = { kanji: rounded[0], hangul: rounded[1], nonKanji: rounded[2] };
  if (region !== "SC" || weight !== "Regular") return targets;
  phony("round", async t => {
    await t.need(...rounded);
  });
  phony("check-round", async t => {
    const { checkRounded } = await import("./rounding/check.mjs");
    for (const [i, name] of names.entries()) {
      const [input, output] = await t.need(parts[i], rounded[i]);
      await checkRounded(input.full, output.full, name);
    }
  });
  phony("check-contours", async t => {
    const [kanji] = await t.need(parts[0]);
    const { checkContours } = await import("./rounding/check.mjs");
    await checkContours(kanji.full);
  });
  phony("subset", async t => {
    await t.need(...parts);
  });
  phony("check-subsets", async t => {
    const [input, ...outputs] = await t.need(source, ...parts);
    const original = await readFont(input.full);
    const remaining = new Map(original.cmap.unicode.entries());
    for (const [index, output] of outputs.entries()) {
      const sfnt = FontIo.readSfntOtf(await fs.readFile(output.full));
      assert(sfnt.tables.has("CFF ") && !sfnt.tables.has("glyf"), output.full);
      const font = await readFont(output.full);
      const em = original.head.unitsPerEm;
      assert.equal(font.head.unitsPerEm, em);
      assert(font.cmap.unicode.size > 0);
      for (const [cp, glyph] of font.cmap.unicode.entries()) {
        const label = `${output.full} U+${cp.toString(16)}`;
        assert.equal(index, isIdeograph(cp) ? 0 : isKorean(cp) ? 1 : 2, label);
        assert(remaining.has(cp), label);
        const width = remaining.get(cp).horizontal.end;
        const expected = index === 1 && width > 0 ? Math.ceil(width / em) * em : width;
        assert.equal(glyph.horizontal.end, expected, label);
        remaining.delete(cp);
      }
      console.log(
        output.full,
        font.cmap.unicode.size,
        "codepoints,",
        font.glyphs.decideOrder().length,
        "glyphs",
      );
    }
    assert.equal(remaining.size, 0, "Missing Unicode mappings");
  });
  return targets;
}
