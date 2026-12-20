import fs from "node:fs/promises";

import { radii } from "./round.mjs";

export async function compare(paths) {
  const fonts = await Promise.all(paths.map(p => fs.readFile(p, "base64")));
  const styles = fonts
    .map(
      (data, i) =>
        `@font-face{font-family:proof${i};src:url(data:font/otf;base64,${data}) format("opentype")}`,
    )
    .join("\n");
  const rows = [0, ...radii]
    .map(
      (r, i) =>
        `<section><strong>${r ? `R${r}` : "原版"}</strong><pre style="font-family:proof${i},monospace"></pre></section>`,
    )
    .join("\n");
  await fs.writeFile(
    "build/latin-rounded/compare.html",
    `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Iosevka Regular · 西文圆角对比</title>
<style>
${styles}
body{margin:auto;max-width:1280px;padding:2vw;font:16px system-ui;color:#192c3e;background:#fafaf7}
header{position:sticky;top:0;background:inherit;padding:12px 0}
textarea{width:100%;box-sizing:border-box;padding:10px;font:16px monospace;margin:8px 0}
label{display:inline-flex;gap:8px;align-items:center;margin-right:20px}
section{border-top:1px solid #9aafbb70;display:grid;grid-template-columns:64px 1fr;align-items:center}
pre{white-space:pre-wrap;overflow-wrap:anywhere;min-width:0;font-size:var(--size,32px);line-height:1.45;margin:14px 0}
strong{color:#10958a}body.dark{background:#142232;color:#ecf3ff}body.dark strong{color:#76dac8}
</style>
<header><b>Iosevka Regular · 西文圆角对比</b>
<textarea rows="3" aria-label="试排文字">HAMBURGER  agft  0O1Il  []{}  @#$%
const ok = (x) =&gt; x != 0 &amp;&amp; x &lt;= 42;
a === b -&gt; c &lt;=&gt; d  // é Å ñ</textarea>
<label>字号<input id="size" type="range" min="10" max="100" value="32"><output>32 px</output></label>
<label><input type="checkbox" id="liga" checked>编程连字</label>
<label><input type="checkbox" id="dark">深色</label></header>
${rows}
<script>
const find=s=>document.querySelector(s);
function update(){
  const size=find('#size').value+'px';
  document.body.style.setProperty('--size',size);
  find('output').value=size;
  document.body.classList.toggle('dark',find('#dark').checked);
  for(const pre of document.querySelectorAll('pre')){
    pre.textContent=find('textarea').value;
    pre.style.fontFeatureSettings=find('#liga').checked?'normal':'"calt" 0, "liga" 0';
  }
}
document.addEventListener('input',update);
update();
</script></html>`,
  );
}
