// node --max-old-space-size=12000 tools/otc-pools.mjs A|C|all
import assert from "node:assert/strict";
import fs from "node:fs";

import { FontIo } from "ot-builder";

import { assemble, localCollection, register, save } from "./collection/pools.mjs";
import { dir, layout, leaders, parse, tag } from "./otc-six-common.mjs";

const mode = import.meta.main ? process.argv[2] : "library";
assert(["A", "C", "all", "library"].includes(mode));
const all = mode === "all";
if (mode === "A" || mode === "C") {
  const fonts = FontIo.readSfntTtc(fs.readFileSync(`${dir}/${mode}-base.otc`));
  const groups = leaders.map(i => parse(fonts[i].tables.get(tag)));
  const entries = new Map();
  for (const g of groups) register(entries, g);
  const slices = assemble(groups, entries, true);
  assert(slices);
  save(
    `${mode}-triple`,
    fonts,
    layout.map(i => slices[i]),
    true,
    `${dir}/${mode}-triple.otc`,
  );
}

if (all) {
  const folder = "build/radius-180/OTF";
  const files = fs
    .readdirSync(folder)
    .filter(x => x.endsWith(".otf"))
    .sort()
    .map(x => `${folder}/${x}`);
  assert.equal(files.length, 180);
  const style = f => f.split("-").at(-1).slice(0, -4);
  const styles = [...new Set(files.map(style))];
  assert.equal(styles.length, 10);
  const size = localCollection("A-180-pools", files, true, `${dir}/A-180-pools.otc`);
  global.gc?.();
  let split = 0;
  for (const s of styles) {
    const members = files.filter(f => style(f) === s);
    assert.equal(members.length, 18);
    split += localCollection(s, members, false);
    global.gc?.();
  }
  console.log({ size, split, saved: split - size });
}
