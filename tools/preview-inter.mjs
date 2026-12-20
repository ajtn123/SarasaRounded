import fs from "node:fs/promises";
import path from "node:path";

import { sourcePath } from "../make/sources.mjs";

const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const spec = config.latinGroups.Inter;
const root = "build/inter";
const faces = [
  ["Gothic", "OTF/SarasaRoundedGothicSC-Regular.otf"],
  ["UI", "OTF/SarasaRoundedUISC-Regular.otf"],
  ...spec.radii.map(r => [
    `R${r}`,
    `latin/${r === spec.radius.Regular ? "Regular" : `R-${r}`}.otf`,
  ]),
];
const files = faces.map(([label, file]) => [label, path.join(root, file)]);
files.push(["Original", sourcePath(config, "inter", "extras/otf/Inter-Regular.otf")]);
// Embed the fonts so the proof can open from disk without a server or local installation.
const css = await Promise.all(
  files.map(async ([name, file]) => {
    const data = await fs.readFile(file, "base64");
    return `@font-face{font-family:"Proof${name}";src:url(data:font/otf;base64,${data}) format("opentype");font-display:block}`;
  }),
);
const html = await fs.readFile(new URL("./inter-proof.html", import.meta.url), "utf8");
const result = html
  .replace("/* fonts */", () => css.join("\n"))
  .replace("<!-- radii -->", () =>
    ["Original", ...spec.radii.map(r => `R${r}`)]
      .map(
        label =>
          `<div class="radius"><b>${label === "Original" ? "原版" : label}</b><div class="latin" style="font-family:Proof${label},ProofGothic"></div></div>`,
      )
      .join("\n"),
  )
  .replaceAll("{{radius}}", String(spec.radius.Regular))
  .replaceAll("{{version}}", config.fontSources.inter.tag);
await fs.writeFile(path.join(root, "compare.html"), result);
