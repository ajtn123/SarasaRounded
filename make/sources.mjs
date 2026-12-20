import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { FontIo } from "ot-builder";

const sha256 = data => createHash("sha256").update(data).digest("hex");

export function sourcePath(config, key, file) {
  const pin = config.fontSources[key];
  assert(Object.hasOwn(pin.sha256, file), `Missing source pin for ${file}`);
  assert(/^v?\d+(?:\.\d+)+R?$/.test(pin.tag), "Invalid release tag");
  assert(
    file.split("/").every(part => /^[a-zA-Z0-9][\w.-]*$/.test(part)),
    "Invalid source filename",
  );
  return ["source", key, pin.tag, file].join("/");
}

export async function replaceFile(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, data, { flag: "wx" });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

export async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(180000) });
  assert(res.ok, `HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function cached(file, expected) {
  try {
    return sha256(await fs.readFile(file)) === expected;
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return false;
  }
}

async function archive(pin, dir) {
  const file = path.join(dir, path.basename(new URL(pin.url).pathname));
  if (!(await cached(file, pin.archiveSha256))) {
    const data = await download(pin.url);
    assert.equal(sha256(data), pin.archiveSha256, "Invalid archive checksum");
    await replaceFile(file, data);
  }
  return file;
}

// Select the Windows Unicode PostScript name without decoding every outline.
export function matches(face, psName, normalize = s => s) {
  const buf = face.tables.get("name");
  const offset = buf.readUInt16BE(4);
  for (let i = 0; i < buf.readUInt16BE(2); i++) {
    const p = 6 + i * 12;
    if (buf.readUInt16BE(p) !== 3 || buf.readUInt16BE(p + 6) !== 6) continue;
    const start = offset + buf.readUInt16BE(p + 10);
    const bytes = buf.subarray(start, start + buf.readUInt16BE(p + 8));
    if (normalize(Buffer.from(bytes).swap16().toString("utf16le")) === normalize(psName))
      return true;
  }
  return false;
}

function validate(file, data, config) {
  if (file === "LICENSE.txt") return assert(data.length > 0);
  const ttc = file.endsWith(".ttc");
  const fonts = ttc ? FontIo.readSfntTtc(data) : [FontIo.readSfntOtf(data)];
  if (ttc) {
    const { shs, shanggu } = config.fontSources;
    assert.equal(file, shs.collection);
    for (const region of config.subfamilyOrder) {
      if (region === shanggu.region) continue;
      for (const style of config.styleOrder) {
        if (!config.rounding.weights[style]) continue;
        const suffix = shs.styleMap[style] ?? style;
        const name = `${shs.region[region]}-${suffix}`;
        assert.equal(
          fonts.filter(f => matches(f, name)).length,
          1,
          `Expected one face for ${name}`,
        );
      }
    }
  } else if (file.endsWith(".otf")) {
    assert(matches(fonts[0], path.basename(file, ".otf")), `Wrong face for ${file}`);
  } else {
    assert.equal(
      fonts[0].tables.get("head").readUInt16BE(18),
      1000,
      `Expected 1000 UPM in ${file}`,
    );
    // PostScript names may omit Regular or separate weight and slope with a hyphen.
    const normalize = s =>
      s
        .replace(/-Regular$/, "")
        .replaceAll("-", "")
        .toLowerCase();
    assert(matches(fonts[0], path.basename(file, ".ttf"), normalize), `Wrong face for ${file}`);
  }
  for (const font of fonts) {
    for (const tag of ["name", "head", "cmap", file.endsWith(".ttf") ? "glyf" : "CFF "])
      assert(font.tables.has(tag), `${file} missing ${tag}`);
  }
}

// Use one archive per release even when Verda requests several weights at once.
const archives = new Map();
export async function ensureFile(config, key, file, upgrade = false) {
  const pin = config.fontSources[key];
  const target = sourcePath(config, key, file);
  if (!upgrade && (await cached(target, pin.sha256[file]))) return;
  let data;
  if (pin.archiveSha256) {
    const dir = ["source", key, pin.tag].join("/");
    const id = pin.url + pin.archiveSha256;
    if (!archives.has(id)) archives.set(id, archive(pin, dir));
    const bundle = await archives.get(id);
    data = execFileSync(process.platform === "win32" ? "tar" : "bsdtar", ["-xOf", bundle, file], {
      windowsHide: true,
      maxBuffer: (file.endsWith(".ttc") ? 256 : 64) * 1024 * 1024,
    });
  } else {
    data = await download(pin.url.replace("{file}", file));
  }
  const hash = sha256(data);
  if (!upgrade) assert.equal(hash, pin.sha256[file], `Checksum mismatch for ${file}`);
  validate(file, data, config);
  await replaceFile(target, data);
  if (upgrade) pin.sha256[file] = hash;
  console.log("Verified", target);
}

export async function fetchSource(config, key, upgrade = false) {
  const files = Object.keys(config.fontSources[key].sha256);
  for (const file of files) await ensureFile(config, key, file, upgrade);
  console.log(key, config.fontSources[key].tag, files.length, "files verified");
}
