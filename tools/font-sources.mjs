import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";

import { download, fetchSource, replaceFile } from "../make/sources.mjs";

const [mode, ...args] = process.argv.slice(2);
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
  const tag = release.tag_name;
  assert(
    !release.draft && !release.prerelease && /^v?\d+(?:\.\d+)+R?$/.test(tag),
    `Invalid release for ${key}`,
  );
  if (tag === pin.tag) {
    console.log(key, tag, "up to date");
    continue;
  }
  console.log(key, pin.tag, "->", tag);
  if (mode === "check") continue;
  assert(pin.url.includes(`/${pin.tag}/`), `Missing release tag in ${pin.url}`);
  pin.url = pin.url.replace(`/${pin.tag}/`, `/${tag}/`);
  if (key === "shs") {
    // Adobe numbers the release assets. Match the Super OTC even if its prefix changes.
    const assets = release.assets.filter(
      a => a.name.replace(/^\d+_/, "") === `${pin.collection}.zip`,
    );
    assert.equal(assets.length, 1, `Expected one Super OTC archive for ${tag}`);
    pin.url = assets[0].browser_download_url;
  } else if (key === "iosevka" || key === "inter") {
    pin.url = pin.url.replace(`-${pin.tag.slice(1)}.zip`, `-${tag.slice(1)}.zip`);
  }
  pin.tag = tag;
  if (pin.archiveSha256) {
    const asset = release.assets.find(a => a.browser_download_url === pin.url);
    assert(asset, `Release missing archive ${pin.url}`);
    if (key === "inter" && asset.digest == null) {
      // Older Inter releases predate GitHub's asset digests. Pin the exact bytes we fetched.
      const data = await download(pin.url);
      assert.equal(data.length, asset.size);
      pin.archiveSha256 = createHash("sha256").update(data).digest("hex");
      await replaceFile(`source/inter/${tag}/Inter-${tag.slice(1)}.zip`, data);
      console.log("Inter archive SHA-256 calculated locally", pin.archiveSha256);
    } else {
      assert(/^sha256:[a-f0-9]{64}$/.test(asset.digest), `Missing SHA-256 for ${pin.url}`);
      pin.archiveSha256 = asset.digest.slice(7);
    }
  }
  await fetchSource(config, key, true);
  changed = true;
}
if (changed) {
  // Keep the previous pins usable until every new file passes validation.
  const format = value => JSON.stringify(value, null, 2).replaceAll("\n", "\n  ");
  const old = format(JSON.parse(raw).fontSources);
  const text = raw.replaceAll("\r\n", "\n");
  assert(text.includes(old), "Unexpected fontSources formatting");
  assert.equal(await fs.readFile("config.json", "utf8"), raw, "config.json changed during update");
  await replaceFile(
    "config.json",
    text.replace(old, () => format(pins)),
  );
  console.log("Updated config.json");
}
