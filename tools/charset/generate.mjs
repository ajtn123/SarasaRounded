import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { FontIo } from "ot-builder";

const input = process.argv[2] ?? "build/variants/OTF";
const output = process.argv[3] ?? "build/charset";
const config = JSON.parse(await fs.readFile("config.json", "utf8"));
await fs.mkdir(path.join(output, "faces"), { recursive: true });

// Read the complete UCS-4 map, including aliases, and both kinds of
// variation sequence. No ranges are inferred from Unicode block names.
function coverage(buf, count) {
  const subtables = new Map();
  for (let i = 4; i < 4 + 8 * buf.readUInt16BE(2); i += 8) {
    const offset = buf.readUInt32BE(i + 4);
    subtables.set(buf.readUInt16BE(offset), buf.subarray(offset));
  }
  const map = new Map(),
    seq = [];
  const full = subtables.get(12);
  assert(full, "Expected a format 12 cmap");
  for (let i = 16; i < 16 + 12 * full.readUInt32BE(12); i += 12) {
    const start = full.readUInt32BE(i),
      end = full.readUInt32BE(i + 4),
      gid = full.readUInt32BE(i + 8);
    assert(start <= end && end <= 0x10ffff && gid + end - start < count);
    for (let cp = start; cp <= end; cp++) if (gid + cp - start) map.set(cp, gid + cp - start);
  }
  const uvs = subtables.get(14);
  if (uvs)
    for (let i = 10; i < 10 + 11 * uvs.readUInt32BE(6); i += 11) {
      const vs = uvs.readUIntBE(i, 3),
        defaults = uvs.readUInt32BE(i + 3),
        others = uvs.readUInt32BE(i + 7);
      if (defaults)
        for (let j = defaults + 4; j < defaults + 4 + 4 * uvs.readUInt32BE(defaults); j += 4) {
          const start = uvs.readUIntBE(j, 3);
          for (let cp = start; cp <= start + uvs[j + 3]; cp++) {
            if (map.has(cp)) seq.push([cp, map.get(cp), vs]);
          }
        }
      if (others)
        for (let j = others + 4; j < others + 4 + 5 * uvs.readUInt32BE(others); j += 5) {
          const gid = uvs.readUInt16BE(j + 3);
          assert(gid < count);
          if (gid) seq.push([uvs.readUIntBE(j, 3), gid, vs]);
        }
    }
  return [...map, ...seq];
}

// Use a separate private-use address for each glyph in the preview only.
// This avoids fallback, shaping, normalization and invisible control codes.
function preview(sfnt, count) {
  const cmap = Buffer.alloc(40);
  cmap.writeUInt16BE(1, 2);
  cmap.writeUInt16BE(3, 4);
  cmap.writeUInt16BE(10, 6);
  cmap.writeUInt32BE(12, 8);
  cmap.writeUInt16BE(12, 12);
  cmap.writeUInt32BE(28, 16);
  cmap.writeUInt32BE(1, 24);
  cmap.writeUInt32BE(0xf0000, 28);
  cmap.writeUInt32BE(0xf0000 + count - 2, 32);
  cmap.writeUInt32BE(1, 36);
  sfnt.tables.set("cmap", cmap);
  for (const tag of ["GSUB", "GPOS", "GDEF", "VORG", "vhea", "vmtx"]) sfnt.tables.delete(tag);
  return FontIo.writeSfntOtf(sfnt);
}

const list = [];
for (const region of config.subfamilyOrder) {
  for (const style of config.styleOrder) {
    const id = `${region}-${style}`;
    const file = path.join(input, `SarasaRoundedMono${id}.otf`);
    const sfnt = FontIo.readSfntOtf(await fs.readFile(file));
    const count = sfnt.tables.get("maxp").readUInt16BE(4);
    const rows = coverage(sfnt.tables.get("cmap"), count);
    const data = gzipSync(preview(sfnt, count), { level: 1 }).toString("base64");
    const face = {
      id,
      region,
      weight: config.styles[style].uprightStyleMap ?? style,
      italic: !!config.styles[style].uprightStyleMap,
      count,
    };
    const codes = rows.filter(r => r.length === 2).length;
    const unencoded = count - 1 - new Set(rows.map(r => r[1])).size;
    list.push({ ...face, codes, unencoded, variants: rows.length - codes });
    await fs.writeFile(
      path.join(output, "faces", `${id}.js`),
      `showFace(${JSON.stringify(id)},${JSON.stringify(rows)},"${data}");\n`,
    );
    console.log(id, codes, rows.length - codes, unencoded, count);
  }
}
await fs.writeFile(path.join(output, "faces.js"), `const faces=${JSON.stringify(list)};\n`);
await Promise.all(
  ["index.html", "style.css", "browse.mjs"].map(name =>
    fs.copyFile(path.join("tools/charset", name), path.join(output, name.replace(".mjs", ".js"))),
  ),
);
