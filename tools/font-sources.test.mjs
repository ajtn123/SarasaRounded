import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { compareTags, replacePins, selectArchive } from "./font-sources.mjs";

test("avoid downgrades and compare numeric release components", () => {
  assert(compareTags("v4.10", "v4.9") > 0);
  assert(compareTags("2.004R", "2.005R") < 0);
  assert.equal(compareTags("1.028", "v1.028.0"), 0);
  assert.throws(() => compareTags("v5.1-beta", "v4.1"));
});

test("match versioned, fixed-name and renumbered Super OTC archives", () => {
  const { fontSources } = JSON.parse(readFileSync("config.json", "utf8"));
  for (const pin of Object.values(fontSources)) {
    const name = new URL(pin.url).pathname
      .split("/")
      .at(-1)
      .replace(/^\d+_/, "99_")
      .replace(`-${pin.tag.replace(/^v/, "")}.zip`, "-100.0.zip");
    const asset = {
      name,
      browser_download_url: `https://github.com/${pin.repo}/releases/download/v100.0/${name}`,
    };
    const release = { tag_name: "v100.0", assets: [asset] };
    assert.equal(selectArchive(pin, release), asset);
    assert.throws(() => selectArchive(pin, { ...release, assets: [asset, asset] }));
    assert.throws(() => selectArchive(pin, { ...release, assets: [] }));
  }
});

test("update only fontSources with compact JSON, escaped braces and CRLF", () => {
  const prefix = '{"a":{"fontSources":{}},"fontSources":';
  const suffix = ',"styles":[1,2]}\r\n';
  const source = prefix + JSON.stringify({ a: '\\"}' }) + suffix;
  const pins = { a: { tag: "v1.2" } };
  const next = replacePins(source, pins);
  assert(next.startsWith(prefix) && next.endsWith(suffix));
  assert.deepEqual(JSON.parse(next).fontSources, pins);
  assert(!next.replaceAll("\r\n", "").includes("\n"));
});
