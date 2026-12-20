import assert from "node:assert/strict";
import fs from "node:fs/promises";

import { FontIo } from "ot-builder";
import verda from "verda";

import { readFont, writeFont } from "./make/helpers/font-io.mjs";
import { radii } from "./make/latin/round.mjs";
import { ensureFile, matches, sourcePath } from "./make/sources.mjs";
import { registerSubsets } from "./make/subsets.mjs";
import { releasePlan, stem, upright } from "./tools/release-plan.mjs";

export const build = verda.create();
const { file, phony } = build.ruleTypes;
const { fu, de } = build.rules;
build.setJournal("build/.verda-build-journal");
build.setSelfTracking();

const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const members = new Map();
const modes = [
  ["otf", "release"],
  ["otf-a", "unhinted"],
  ["otf-c", "release"],
  ["otf-both", "both"],
  ["otf-fast", "fast"],
];
async function outlineScripts(t) {
  const files = await build.predefinedFuncs.FileList({ under: "make", pattern: "**/*.mjs" })(t);
  return files.filter(f => !/(hint-profiles|subroutinize|fast-subr)\.mjs$/.test(f)).map(fu);
}
const sources = new Map();
function sourceGoal(key, name) {
  const target = sourcePath(config, key, name);
  if (!sources.has(target)) {
    sources.set(
      target,
      file(target, async t => {
        await t.need(fu("config.json"), fu("make/sources.mjs"));
        await ensureFile(config, key, name);
      }),
    );
  }
  return sources.get(target);
}

// All regions and weights share one Super OTC. Parse it once per build.
let collection;
function readCollection(file) {
  collection ??= fs.readFile(file).then(data => FontIo.readSfntTtc(data));
  return collection;
}

/** Register shared upright East Asian subsets and both slopes of each family. */
function registerWeight(region, weight) {
  const rounding = config.rounding.weights[weight];
  const { shs, shanggu: cl } = config.fontSources;
  const shanggu = region === cl.region;
  const suffix = (shanggu ? cl : shs).styleMap[weight] ?? weight;
  const family = shanggu ? cl.family : shs.region[region];
  const psName = `${family}-${suffix}`;
  const source = shanggu
    ? sourceGoal("shanggu", `${family}/${psName}.otf`)
    : sourceGoal("shs", shs.collection);
  const face = file(
    `build/${shanggu ? "shanggu" : "shs"}/${region}-${weight}.otf`,
    async (context, out) => {
      const [input] = await context.need(source, fu("config.json"), de(out.dir));
      const buf = shanggu ? await fs.readFile(input.full) : null;
      const faces = shanggu ? [FontIo.readSfntOtf(buf)] : await readCollection(input.full);
      const selected = faces.filter(f => matches(f, psName));
      assert.equal(selected.length, 1, psName);
      assert(selected[0].tables.has("CFF "));
      await fs.writeFile(out.full, shanggu ? buf : FontIo.writeSfntOtf(selected[0]));
    },
  );

  const east = registerSubsets(build, face, region, weight, rounding);

  const italic = config.styleOrder.find(s => config.styles[s].uprightStyleMap === weight);
  const styles = {};
  for (const family of config.familyOrder) {
    const upright = registerStyle(family, region, weight, east);
    styles[family] = {
      ...upright,
      italic: registerStyle(family, region, italic, east, upright.punct),
    };
  }
  return { face, psName, styles };
}

function registerLatin(weight) {
  const rounding = config.rounding.weights[upright(config, weight)];
  const latinSource = sourceGoal("iosevka", `Iosevka-${weight}.ttf`);
  const latin = file(`build/latin-Iosevka/Iosevka-${weight}.otf`, async (t, out) => {
    const [input] = await t.need(
      latinSource,
      de(out.dir),
      fu("make/latin/build.mjs"),
      fu("config.json"),
      fu("make/latin/variants.mjs"),
      fu("make/helpers/feature-params.mjs"),
      fu("make/helpers/font-io.mjs"),
      fu("make/helpers/drop.mjs"),
    );
    await build.actions.node("make/latin/build.mjs", { main: input.full, o: out.full });
  });
  const choices =
    weight === "Regular" ? [...new Set([...radii, rounding.Iosevka])] : [rounding.Iosevka];
  const latinProofs = choices.map(radius =>
    file(
      `build/latin-rounded/${weight === "Regular" ? `R${radius}` : weight}.otf`,
      async (t, out) => {
        const [input] = await t.need(
          latin,
          de(out.dir),
          fu("config.json"),
          fu("make/latin/round.mjs"),
          fu("make/rounding/settings.mjs"),
          fu("make/glyph-overrides.mjs"),
          fu("make/rounding/crossings.mjs"),
          fu("make/rounding/resolve-crossings.mjs"),
          fu("make/rounding/round-contour.mjs"),
          fu("make/rounding/contours.mjs"),
          fu("make/rounding/geometry.mjs"),
        );
        await build.actions.node("make/latin/round.mjs", { main: input.full, o: out.full, radius });
      },
    ),
  );
  const western = latinProofs[choices.indexOf(rounding.Iosevka)];

  return { western, latinSource, latin, latinProofs };
}

function registerInter(style) {
  const source = sourceGoal("inter", `extras/otf/Inter-${style}.otf`);
  const radius = config.rounding.weights[upright(config, style)].Inter;
  const radii =
    style === "Regular" ? [...new Set([...config.rounding.proofRadii.Inter, radius])] : [radius];
  const proofs = radii.map(r =>
    file(`build/inter/latin/${r === radius ? style : `R-${r}`}.otf`, async (t, out) => {
      const [input] = await t.need(
        source,
        de(out.dir),
        fu("config.json"),
        ...(await outlineScripts(t)),
      );
      await build.actions.node("make/latin/round.mjs", {
        inter: true,
        main: input.full,
        o: out.full,
        radius: r,
      });
    }),
  );
  return { western: proofs[radii.indexOf(radius)], proofs };
}

/** Assemble layouts before adding large Han and Hangul subsets. */
function registerStyle(family, region, weight, east, sharedPunct) {
  const spec = config.families[family];
  const flags = {
    family,
    subfamily: region,
    region,
    style: weight,
    mono: !!spec.isMono,
    goth: !!spec.isGothic,
    pwid: !!spec.isPWID,
    tnum: !!spec.isTNUM,
  };
  const italize = Boolean(config.styles[weight].uprightStyleMap);
  const { western } = (flags.mono ? latinTargets : interTargets).get(weight);
  const label = family === "Ui" ? "UI" : family;
  const prefix = flags.mono ? (region === "SC" ? "" : `${region}-`) : `${label}-${region}-`;
  const dir = flags.mono ? "build/mono" : "build/inter/parts";
  const output = flags.mono ? dir : "build/inter/OTF";
  // Build punctuation from upright sources once. Pass 1 applies the slant exactly once.
  const punct =
    sharedPunct ??
    ["as", "ws", "fe-misc"].map(block =>
      file(`${dir}/${prefix}${weight}-${block}.otf`, async (t, out) => {
        const [lgc, main] = await t.need(
          western,
          east.nonKanji,
          de(out.dir),
          ...(await outlineScripts(t)),
        );
        await build.actions.node(`make/punct/${block}.mjs`, {
          ...flags,
          main: main.full,
          lgc: lgc.full,
          o: out.full,
        });
      }),
    );
  const fast = file(`${output}/${stem(family, region, weight)}.otf`, async (t, out) => {
    const [lgc, as, ws, feMisc, kanji, hangul, fallback] = await t.need(
      western,
      ...punct,
      east.kanji,
      east.hangul,
      ...(flags.mono ? [] : [latinTargets.get(weight).western]),
      de(out.dir),

      fu("config.json"),
      fu("package.json"),
      ...(await outlineScripts(t)),
    );
    const style = { ...flags, italize };
    const pass1 = `${dir}/${prefix}${weight}-pass1.otf`;
    const { version } = JSON.parse(await fs.readFile("package.json", "utf8"));
    await build.actions.node("make/pass1/index.mjs", {
      ...style,
      version,
      main: lgc.full,
      fallback: flags.mono ? undefined : fallback.full,
      as: as.full,
      ws: ws.full,
      feMisc: feMisc.full,
      o: pass1,
    });
    await build.actions.node("make/pass2/index.mjs", {
      main: pass1,
      italize,
      kanji: kanji.full,
      hangul: hangul.full,
      o: out.full,
    });
  });
  const suffix = `${prefix}${weight}`;
  async function inputs(t) {
    const [input, kanji, hangul] = await t.need(fast, east.kanji, east.hangul);
    return {
      input: input.full,
      kanji: kanji.full,
      hangul: hangul.full,
      family,
      weight: upright(config, weight),
    };
  }
  async function prepare(t, variant, options = {}) {
    const { publish } = await import("./tools/release.mjs");
    return publish({ ...(await inputs(t)), variant, ...options });
  }
  const targets = { fast, punct, prepare, inputs };
  for (const [key, variant] of [
    ["release", "C"],
    ["unhinted", "A"],
  ]) {
    targets[key] = phony(`otf-${variant.toLowerCase()}-${suffix}`, async t => {
      await prepare(t, variant);
    });
  }
  targets.both = phony(`otf-both-${suffix}`, async t => {
    await t.need(targets.release);
    await t.need(targets.unhinted);
  });
  for (const [mode, key] of modes) {
    if (mode === "otf" || mode === "otf-fast")
      phony(`${mode}-${suffix}`, async t => {
        await t.need(targets[key]);
      });
  }
  members.set(stem(family, region, weight), targets);
  return targets;
}
const weights = config.styleOrder.filter(w => config.rounding.weights[w]);
const latinTargets = new Map(config.styleOrder.map(style => [style, registerLatin(style)]));
const interTargets = new Map(config.styleOrder.map(style => [style, registerInter(style)]));
phony("round-inter", async t => {
  await t.need(...interTargets.get("Regular").proofs);
});
const regions = new Map(
  config.subfamilyOrder.map(region => [
    region,
    weights.map(weight => registerWeight(region, weight)),
  ]),
);
const { face: sc, psName } = regions.get("SC")[weights.indexOf("Regular")];
phony("preview-inter", async t => {
  const { Gothic, Ui } = regions.get("SC")[weights.indexOf("Regular")].styles;
  await t.need(...interTargets.get("Regular").proofs);
  await t.need(Gothic.fast);
  await t.need(Ui.fast);
  await build.actions.run(process.execPath, "tools/preview-inter.mjs");
});
const { latinSource, latin, latinProofs } = latinTargets.get("Regular");
phony("extract", async context => {
  await context.need(sc);
});
phony("extract-regions", async context => {
  for (const targets of regions.values()) {
    await context.need(...targets.map(target => target.face));
  }
});
phony("check", async context => {
  const [input] = await context.need(sc, fu("make/helpers/font-io.mjs"));
  const original = await readFont(input.full);
  const dest = "build/shs/SC-roundtrip.otf";
  await writeFont(dest, original);
  const data = await fs.readFile(dest);
  const { tables } = FontIo.readSfntOtf(data);
  assert.equal(data.toString("ascii", 0, 4), "OTTO");
  assert(tables.has("CFF ") && !tables.has("glyf"));
  const result = await readFont(dest);
  assert(result.name.records.some(r => r.nameID === 6 && r.value === psName));
  assert.equal(result.glyphs.decideOrder().length, original.glyphs.decideOrder().length);
  assert.equal(result.cmap.unicode.size, original.cmap.unicode.size);
  for (const [cp, glyph] of original.cmap.unicode.entries()) {
    const other = result.cmap.unicode.get(cp);
    assert(other && other.horizontal.end === glyph.horizontal.end);
  }
  console.log(psName, result.glyphs.decideOrder().length, result.cmap.unicode.size, "CFF OK");
});

phony("latin", async t => {
  await t.need(latin);
});
phony("check-latin", async t => {
  const [input, output] = await t.need(latinSource, latin);
  const { checkLatin } = await import("./make/latin/check.mjs");
  await checkLatin(input.full, output.full);
});

phony("round-latin", async t => {
  const [original, ...outputs] = await t.need(latin, ...latinProofs, fu("make/latin/compare.mjs"));
  const { compare } = await import("./make/latin/compare.mjs");
  await compare([original, ...outputs.slice(0, radii.length)].map(f => f.full));
});

async function buildStyles(t, targets, key, slopes) {
  for (const target of targets) {
    if (slopes !== "italic") await t.need(target[key]);
    if (slopes !== "upright") await t.need(target.italic[key]);
  }
}

for (const [mode, key] of modes) {
  phony(`${mode}-all-regions`, async t => {
    for (const entries of regions.values())
      for (const entry of entries) await buildStyles(t, Object.values(entry.styles), key, "both");
  });
  for (const family of config.familyOrder) {
    const name = family === "Mono" ? mode : `${mode}-${family === "Ui" ? "UI" : family}`;
    const byRegion = new Map();
    for (const [region, entries] of regions) {
      const targets = entries.map(e => e.styles[family]);
      byRegion.set(region, targets);
      phony(`${name}-${region}`, t => buildStyles(t, targets, key, "both"));
      if (region === "SC") {
        phony(name, t => buildStyles(t, targets, key, "upright"));
        phony(`${name}-italic`, t => buildStyles(t, targets, key, "italic"));
        phony(`${name}-all`, t => buildStyles(t, targets, key, "both"));
      }
    }
    phony(`${name}-regions`, async t => {
      for (const targets of byRegion.values()) await buildStyles(t, targets, key, "both");
    });
  }
  phony(`${mode}-inter-regions`, async t => {
    for (const entries of regions.values())
      for (const entry of entries) {
        await buildStyles(t, [entry.styles.Gothic, entry.styles.Ui], key, "both");
      }
  });
}
/** Keep large CFF workers sequential and share prerequisites through Verda. */
const plan = releasePlan(config);
const releaseGoals = new Map();
for (const variant of config.release.variants) {
  releaseGoals.set(
    variant,
    phony(`release-${variant.toLowerCase()}`, async t => {
      const { canonical, publishCollection } = await import("./tools/release.mjs");
      const jobs = plan.filter(j => j.variant === variant);
      const formats = new Set(jobs.map(j => j.format));
      const standalone = formats.has("otf");
      const compress = standalone || formats.has("family");
      const pooled = formats.has("style") || formats.has("all");
      const otfs = new Map(),
        sources = new Map();
      for (const id of new Set(jobs.flatMap(j => j.members))) {
        const targets = members.get(id);
        if (compress || variant === "C")
          otfs.set(id, await targets.prepare(t, variant, { standalone, compress }));
        if (!pooled) continue;
        if (variant === "C") sources.set(id, canonical(`build/release/hint/${id}.otf`));
        else {
          const [input] = await t.need(targets.fast);
          sources.set(id, input.full);
        }
      }
      for (const job of jobs) {
        if (job.format === "otf") continue;
        const inputs = job.format === "family" ? otfs : sources;
        publishCollection(
          job,
          job.members.map(id => inputs.get(id)),
        );
      }
    }),
  );
}
phony("release", async t => {
  for (const v of config.release.variants) await t.need(releaseGoals.get(v));
});
const benchmarks = {
  "bench-mono": [stem("Mono", "SC", "Regular")],
  "bench-pair": ["Mono", "Gothic"].map(f => stem(f, "SC", "Regular")),
  "bench-quad": ["SC", "TC"].flatMap(r => ["Mono", "Gothic"].map(f => stem(f, r, "Regular"))),
  "bench-eight": ["SC", "TC", "HC", "J"].flatMap(r =>
    ["Mono", "Gothic"].map(f => stem(f, r, "Regular")),
  ),
  "bench-regular": config.subfamilyOrder.flatMap(r =>
    config.familyOrder.map(f => stem(f, r, "Regular")),
  ),
};
for (const [target, ids] of Object.entries(benchmarks)) {
  phony(target, async t => {
    const { runBenchmark } = await import("./tools/benchmark.mjs");
    const jobs = [];
    for (const id of ids) jobs.push(await members.get(id).inputs(t));
    await runBenchmark(jobs);
  });
}
export default build;
