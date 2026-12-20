import fs from "node:fs/promises";
import path from "node:path";

const weights = { ExtraLight: 200, Light: 300, Regular: 400, SemiBold: 600, Bold: 700 };
const root = "out/OTF";
const names = Object.keys(weights);
const paired = process.argv.includes("--paired");
const styles = JSON.parse(await fs.readFile("config.json", "utf8")).styles;
const italic = w => Object.keys(styles).find(s => styles[s].uprightStyleMap === w);
const sample = "更纱圆体  代码 2026  Mono  agfy  0O1Il\nconst f = (x) => x != 0 && x <= 42;";
const rows = names
  .map(
    w =>
      `<section><label><input type="checkbox" checked> ${weights[w]} <small>${w}</small></label><pre style="font-family:proof${weights[w]},monospace"></pre>${paired ? `<pre class="italic" style="font-family:proof${weights[w]}i,monospace"></pre>` : ""}</section>`,
  )
  .join("\n");

// Embed the faces so the proof can run offline even when file URLs are isolated.
const out = await fs.open(paired ? "out/MonoSC-styles.html" : "out/MonoSC-weights.html", "w");
try {
  await out.writeFile(`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>等距更纱圆体 SC · 五字重试排</title>
<style>
body{margin:auto;padding:0 3vw 40px;max-width:1420px;font:16px system-ui;color:#162f3b;background:#fafaf7;--accent:#087467;--size:32px}
body.dark{color:#dceafa;background:#142331;--accent:#84e5cf;color-scheme:dark}
header{position:sticky;top:0;padding:16px 0;background:inherit}
h1{margin:0 0 12px;font-size:20px}
textarea{display:block;width:100%;box-sizing:border-box;padding:10px;font:16px monospace;margin-bottom:12px;border:1px solid #8f9c9e80;border-radius:6px}
label,button{cursor:pointer}
header label{display:inline-flex;align-items:center;gap:6px;margin-right:18px}
button{font:inherit;border:1px solid #8f9c9e80;background:transparent;color:inherit;border-radius:5px;padding:3px 9px}
section{border-top:1px solid #8f9c9e60;display:grid;grid-template-columns:110px ${paired ? "1fr 1fr" : "1fr"};gap:16px;align-items:center;padding:16px 0}
${paired ? 'pre::before{display:block;font:12px system-ui;color:var(--accent);content:"正体"}pre.italic::before{content:"斜体"}' : ""}
section label{color:var(--accent);font-weight:600}
small{display:block;font-weight:400;margin-left:24px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;min-width:0;font-size:var(--size);line-height:1.45;font-synthesis:none}
section:has(input:not(:checked)) pre{display:none}
body.plain pre{font-feature-settings:"calt" 0,"liga" 0}
@media(max-width:720px){section{display:block}small{display:inline;margin-left:8px}}
`);
  for (const w of names)
    for (const face of paired ? [w, italic(w)] : [w]) {
      const data = await fs.readFile(path.join(root, `SarasaRoundedMonoSC-${face}.otf`), "base64");
      await out.writeFile(
        `@font-face{font-family:proof${weights[w]}${face === w ? "" : "i"};src:url(data:font/otf;base64,${data}) format("opentype")}\n`,
      );
    }
  await out.writeFile(`</style>
<header><h1>等距更纱圆体 SC · 五字重试排</h1>
<textarea aria-label="输入试排文本" rows="3">${sample}</textarea>
<label>字号<input id="size" type="range" min="10" max="96" value="${paired ? 26 : 32}"><output>32 px</output></label>
<label><input id="liga" type="checkbox" checked>编程连字</label>
<label><input id="dark" type="checkbox">深色</label>
<button type="button">恢复样例</button></header>
${rows}
<script>
const q=s=>document.querySelector(s);
function update(){
  const size=q("#size").value+"px";
  document.body.style.setProperty("--size",size);
  q("output").value=size;
  document.body.classList.toggle("dark",q("#dark").checked);
  document.body.classList.toggle("plain",!q("#liga").checked);
  for(const p of document.querySelectorAll("pre"))p.textContent=q("textarea").value;
}
q("button").onclick=()=>{q("textarea").value=q("textarea").defaultValue;update()};
document.addEventListener("input", update);
update();
</script></html>`);
} finally {
  await out.close();
}
