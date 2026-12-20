import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { download, fetchSource, replaceFile } from "../make/sources.mjs";

/**
 * @typedef {{repo:string, tag:string, url:string, collection?:string, archiveSha256?:string, sha256: Record<string,string>}} SourcePin
 * @typedef {{name:string, browser_download_url:string, size:number, digest?:string|null}} ReleaseAsset
 * @typedef {{tag_name:string, draft:boolean, prerelease:boolean, assets:ReleaseAsset[]}} Release
 */

/** Compare supported numeric release tags without treating 4.10 as 4.1. */
export function compareTags(a, b) {
  const parts = tag => {
    assert(/^v?\d+(?:\.\d+)+R?$/.test(tag), `Invalid release tag ${tag}`);
    return tag.replace(/^v|R$/g, "").split(".").map(Number);
  };
  const left = parts(a),
    right = parts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/**
 * Match exactly one archive. Adobe periodically renumbers its Super OTC.
 * @param {SourcePin} pin
 * @param {Release} release
 * @returns {ReleaseAsset}
 */
export function selectArchive(pin, release) {
  const version = tag => tag.replace(/^v/, "");
  const expected = new URL(pin.url).pathname
    .split("/")
    .at(-1)
    .replace(`-${version(pin.tag)}.zip`, `-${version(release.tag_name)}.zip`);
  const matches = release.assets.filter(a =>
    pin.collection ? a.name.replace(/^\d+_/, "") === `${pin.collection}.zip` : a.name === expected,
  );
  assert.equal(matches.length, 1, `Expected one archive for ${pin.repo} ${release.tag_name}`);
  const [asset] = matches;
  const prefix = `https://github.com/${pin.repo}/releases/download/${release.tag_name}/`;
  assert.equal(asset.browser_download_url, prefix + asset.name);
  return asset;
}

/**
 * Keep all unrelated settings and original line endings when updating pins.
 * Locate the top-level property with JSON string tokens, ignoring braces inside strings.
 * @param {string} raw
 * @param {Record<string,SourcePin>} pins
 */
export function replacePins(raw, pins) {
  const newline = raw.includes("\r\n") ? "\r\n" : "\n";
  let depth = 0,
    start = -1,
    property = false;
  for (const { 0: token, index } of raw.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    if (token === "{") {
      if (depth === 1 && property) start = index;
      depth++;
    } else if (token === "}") {
      depth--;
      if (depth === 1 && start >= 0) {
        const body = JSON.stringify(pins, null, 2).replaceAll("\n", `${newline}  `);
        const next = raw.slice(0, start) + body + raw.slice(index + 1);
        assert.deepEqual(JSON.parse(next), { ...JSON.parse(raw), fontSources: pins });
        return next;
      }
    } else if (depth === 1) property = token === '"fontSources"';
  }
  throw new Error("Missing fontSources object");
}

/** Verify the selected release and its extracted fonts before replacing the pin. */
async function upgrade(config, key, release) {
  const pin = config.fontSources[key];
  const tag = release.tag_name;
  if (pin.archiveSha256) {
    const asset = selectArchive(pin, release);
    pin.url = asset.browser_download_url;
    if (key === "inter" && asset.digest == null) {
      // Older Inter releases predate GitHub's asset digests.
      const data = await download(pin.url);
      assert.equal(data.length, asset.size);
      pin.archiveSha256 = createHash("sha256").update(data).digest("hex");
      await replaceFile(`source/inter/${tag}/${asset.name}`, data);
      console.log("Inter archive SHA-256 calculated locally", pin.archiveSha256);
    } else {
      assert(/^sha256:[a-f0-9]{64}$/.test(asset.digest), `Missing SHA-256 for ${pin.url}`);
      pin.archiveSha256 = asset.digest.slice(7);
    }
  } else {
    assert(pin.url.includes(`/${pin.tag}/`), `Missing release tag in ${pin.url}`);
    pin.url = pin.url.replace(`/${pin.tag}/`, `/${tag}/`);
  }
  pin.tag = tag;
  await fetchSource(config, key, true);
}

/**
 * Fetch pinned sources, report newer stable tags or upgrade selected pins.
 * A failed verification leaves config.json and existing pinned versions intact.
 * @param {"fetch"|"check"|"update"} mode
 * @param {string[]} args Optional fontSources keys, all by default.
 */
async function main(mode, ...args) {
  assert(["fetch", "check", "update"].includes(mode), "Expected fetch, check or update");
  const raw = await fs.readFile("config.json", "utf8");
  const config = JSON.parse(raw);
  const pins = config.fontSources;
  const sources = Object.keys(pins).filter(key => pins[key]?.repo);
  const keys = args.length ? [...new Set(args)] : sources;
  for (const key of keys) assert(sources.includes(key), `Unknown source ${key}`);
  let changed = false;
  for (const key of keys) {
    if (mode === "fetch") {
      await fetchSource(config, key);
      continue;
    }
    const pin = pins[key];
    const release = JSON.parse(
      await download(`https://api.github.com/repos/${pin.repo}/releases/latest`),
    );
    assert(!release.draft && !release.prerelease, `Invalid release for ${key}`);
    const tag = release.tag_name;
    const diff = compareTags(tag, pin.tag);
    if (diff <= 0) {
      console.log(key, pin.tag, diff ? "newer than latest release" : "up to date");
      continue;
    }
    console.log(key, pin.tag, "->", tag);
    if (mode === "check") continue;
    await upgrade(config, key, release);
    changed = true;
  }
  if (changed) {
    const next = replacePins(raw, pins);
    assert.equal(
      await fs.readFile("config.json", "utf8"),
      raw,
      "config.json changed during update",
    );
    await replaceFile("config.json", next);
    console.log("Updated config.json");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(...process.argv.slice(2));
