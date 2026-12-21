import assert from "node:assert/strict";
import fs from "node:fs";

/** Resolve the upright weight supplying CJK outlines and optical settings. */
export function upright(config, style) {
  return config.styles[style].uprightStyleMap ?? style;
}

/** Return the stable file stem shared by the two hint variants. */
export function stem(family, region, style) {
  return `SarasaRounded${family === "Ui" ? "UI" : family}${region}-${style}`;
}

/**
 * Enumerate release artifacts in deterministic face order. A collection
 * always contains a single hint variant to avoid duplicate PostScript names.
 * @param {object} config Project configuration.
 * @returns {Array<{variant:string,format:string,file:string,members:string[]}>}
 */
export function releasePlan(config) {
  const { familyOrder, subfamilyOrder, styleOrder, release } = config;
  const { eastAsianSlantDegrees, verticalOriginEm } = config.buildOptions;
  assert(
    Number.isFinite(eastAsianSlantDegrees) && Math.abs(eastAsianSlantDegrees) < 90,
    "Invalid East Asian slant",
  );
  assert(
    Number.isFinite(verticalOriginEm) && verticalOriginEm >= 0 && verticalOriginEm <= 1,
    "Invalid vertical origin",
  );
  const unique = a => Array.isArray(a) && a.length > 0 && new Set(a).size === a.length;
  for (const list of [familyOrder, subfamilyOrder, styleOrder, release.variants, release.formats])
    assert(unique(list), "Expected a nonempty list without duplicates");
  assert(release.variants.every(v => ["A", "C"].includes(v)));
  assert(release.formats.every(v => ["otf", "style", "family", "all"].includes(v)));
  assert(
    Number.isInteger(release.poolLimit) && release.poolLimit >= 1240 && release.poolLimit <= 33899,
  );
  for (const key of [
    "workers",
    "memorySlots",
    "reserveMiB",
    "nativeMiB",
    "hintJobMiB",
    "parallelHeapMiB",
    "workerHeapMiB",
  ])
    assert(Number.isSafeInteger(release[key]) && release[key] > 0, `Invalid release.${key}`);
  assert(release.workers <= 8 && release.memorySlots <= 4, "Unsupported release concurrency");
  for (const family of familyOrder)
    assert(
      config.families[family]?.latinGroup === (family === "Mono" ? "Iosevka" : "Inter"),
      family,
    );
  for (const style of styleOrder) {
    const weight = upright(config, style);
    assert(
      styleOrder.includes(weight) && config.rounding.weights[weight] && config.hint.weights[weight],
      style,
    );
  }
  const faces = familyOrder.flatMap(f =>
    subfamilyOrder.flatMap(r =>
      styleOrder.map(s => ({ group: stem(f, r, "").slice(0, -1), style: s, id: stem(f, r, s) })),
    ),
  );
  assert(unique(faces.map(f => f.id)));
  const plan = [];
  for (const variant of release.variants) {
    const root = variant === "A" ? "OTC-A" : "OTC";
    function add(format, file, rows) {
      if (release.formats.includes(format))
        plan.push({ variant, format, file, members: rows.map(x => x.id) });
    }
    for (const f of faces) add("otf", `${root.replace("OTC", "OTF")}/${f.id}.otf`, [f]);
    for (const s of styleOrder)
      add(
        "style",
        `${root}/style/SarasaRounded-${s}.otc`,
        faces.filter(f => f.style === s),
      );
    for (const g of new Set(faces.map(f => f.group)))
      add(
        "family",
        `${root}/family/${g}.otc`,
        faces.filter(f => f.group === g),
      );
    add("all", `${root}/SarasaRounded.otc`, faces);
  }
  assert(unique(plan.map(x => x.file)));
  return plan;
}
if (import.meta.main) {
  const plan = releasePlan(JSON.parse(fs.readFileSync("config.json")));
  for (const key of new Set(plan.map(x => `${x.variant}/${x.format}`))) {
    const jobs = plan.filter(x => `${x.variant}/${x.format}` === key);
    console.log(key, jobs.length, "files ×", jobs[0].members.length, "faces");
  }
  console.log("Total", plan.length);
}
