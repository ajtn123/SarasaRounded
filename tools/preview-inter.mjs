import fs from "node:fs/promises";
import path from "node:path";

import { readFont } from "../make/helpers/font-io.mjs";
import { sourcePath } from "../make/sources.mjs";

const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const radii = config.rounding.proofRadii.Inter;
const radius = config.rounding.weights.Regular.Inter;
const root = "build/inter";
async function alternateRows() {
  const font = await readFont(path.join(root, "OTF/SarasaRoundedGothicSC-Regular.otf"));
  const { lookups } = font.gsub.features.find(
    f => f.tag === config.latinGroups.Inter.regionalAlternates,
  );
  return [...font.cmap.unicode.entries()]
    .filter(([, g]) => lookups.some(lookup => lookup.mapping.has(g)))
    .map(([cp]) => {
      const char = String.fromCodePoint(cp);
      const text = `${/\p{M}/u.test(char) ? "A" : ""}&#${cp};`;
      const code = cp.toString(16).toUpperCase().padStart(4, "0");
      return `<div class="alternate"><small>U+${code}</small><span>${text}</span><span>${text}</span></div>`;
    })
    .join("\n");
}
const alternates = await alternateRows();
const faces = [
  ["Gothic", "OTF/SarasaRoundedGothicSC-Regular.otf"],
  ["UI", "OTF/SarasaRoundedUISC-Regular.otf"],
  ...radii.map(r => [`R${r}`, `latin/${r === radius ? "Regular" : `R-${r}`}.otf`]),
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
  .replace("<!-- alternates -->", () => alternates)
  .replace("/* fonts */", () => css.join("\n"))
  .replace("<!-- radii -->", () =>
    ["Original", ...radii.map(r => `R${r}`)]
      .map(
        label =>
          `<div class="radius"><b>${label === "Original" ? "原版" : label}</b><div class="latin" style="font-family:Proof${label},ProofGothic"></div></div>`,
      )
      .join("\n"),
  )
  .replaceAll("{{radius}}", String(radius))
  .replaceAll("{{version}}", config.fontSources.inter.tag);
await fs.writeFile(path.join(root, "compare.html"), result);
