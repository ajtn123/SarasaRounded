const $ = id => document.getElementById(id);
const tabs = [...$("tabs").querySelectorAll("button")];
const format = n => n.toLocaleString("en-US");
const unicode = cp => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
const code = row => (row[0] === null ? "" : [row[0], ...row.slice(2)].map(unicode).join(" "));
const textOf = row => (row[0] === null ? "" : String.fromCodePoint(row[0], ...row.slice(2)));
const address = row => String.fromCodePoint(0xeffff + row[1]);
const measure = document.createElement("canvas").getContext("2d");
function drawSample(element, row) {
  element.textContent = row ? address(row) : "";
  element.style.transform = "";
  if (!row) return;
  // Zero-advance marks are drawn over the previous cell in running text.
  // Centre their ink when showing them alone, without changing the font.
  measure.font = `1000px ${activeFont.family}`;
  const m = measure.measureText(element.textContent);
  if (m.width === 0) {
    const offset = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2000;
    element.style.transform = `translateX(${offset}em)`;
  }
}
const pageSize = 120;
let view = "codes",
  current,
  activeFont,
  selected,
  results = [],
  page = 0,
  index = 0,
  rowsByView,
  byGid;
const blocks = [
  [0x20, 0x7e, "基本拉丁字母与符号"],
  [0x80, 0x24f, "拉丁扩展"],
  [0x370, 0x3ff, "希腊字母"],
  [0x400, 0x52f, "西里尔字母"],
  [0x2000, 0x206f, "常用标点"],
  [0x20d0, 0x20ff, "符号用组合标记"],
  [0x2100, 0x214f, "字母式符号"],
  [0x2190, 0x21ff, "箭头"],
  [0x2200, 0x22ff, "数学运算符"],
  [0x2500, 0x259f, "制表与方块"],
  [0x25a0, 0x27bf, "几何与其他符号"],
  [0x2e80, 0x2fdf, "部首"],
  [0x3000, 0x303f, "中日韩标点"],
  [0x3040, 0x30ff, "平假名与片假名"],
  [0x3100, 0x312f, "注音符号"],
  [0x3130, 0x318f, "兼容谚文"],
  [0x3400, 0x4dbf, "汉字扩展 A"],
  [0x4e00, 0x9fff, "中日韩统一汉字"],
  [0xac00, 0xd7a3, "谚文音节"],
  [0xe000, 0xf8ff, "私用区"],
  [0xf900, 0xfaff, "兼容汉字"],
  [0xfb00, 0xfb06, "拉丁连字"],
  [0xff00, 0xffef, "全角与半角"],
  [0x20000, 0x2a6df, "汉字扩展 B"],
  [0x2a700, 0x2ee5f, "汉字扩展 C–F、I"],
  [0x2f800, 0x2fa1f, "兼容汉字补充"],
  [0x30000, 0x323af, "汉字扩展 G、H"],
];
function block(cp) {
  if (cp === null) return "无独立码位";
  return blocks.find(([a, b]) => a <= cp && cp <= b)?.[2] ?? "其他字符";
}
function choose(i) {
  selected = results[i];
  index = i;
  $("grid").querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
  $("grid").children[i - page * pageSize]?.setAttribute("aria-pressed", "true");
  drawSample($("large"), selected);
  $("position").textContent = selected ? `${format(i + 1)} / ${format(results.length)}` : "";
  $("gid").textContent = selected ? `GID ${selected[1]}` : "—";
  $("code").textContent = selected ? code(selected) || "未编码" : "—";
  $("group").textContent = selected ? block(selected[0]) : "—";
  $("copy").disabled = !selected || selected[0] === null;
  $("copyId").disabled = !selected;
  $("copyId").textContent = selected?.[0] === null ? "复制 GID" : "复制码位";
  $("notice").textContent = "";
}
function render(i = 0) {
  i = Math.min(Math.max(0, i), Math.max(0, results.length - 1));
  page = Math.floor(i / pageSize);
  const pages = Math.max(1, Math.ceil(results.length / pageSize));
  $("page").value = page + 1;
  $("pages").textContent = pages;
  $("page").max = pages;
  $("page").disabled = !results.length;
  $("prev").disabled = page === 0;
  $("next").disabled = $("more").disabled = page + 1 >= pages;
  $("count").textContent = `${format(results.length)} 项`;
  $("empty").hidden = results.length > 0;
  $("empty").textContent = "没有匹配的字形。请检查输入或更换区域。";
  const cells = document.createDocumentFragment();
  for (const [offset, row] of results.slice(page * pageSize, (page + 1) * pageSize).entries()) {
    const btn = document.createElement("button");
    btn.className = "cell";
    const title = code(row);
    btn.title = [title, `GID ${row[1]}`].filter(Boolean).join(" · ");
    btn.setAttribute("aria-label", btn.title);
    const sample = document.createElement("span");
    sample.className = "sample";
    drawSample(sample, row);
    const label = document.createElement("small");
    label.textContent = view === "glyphs" || !title ? `GID ${row[1]}` : title;
    btn.append(sample, label);
    btn.onclick = () => choose(page * pageSize + offset);
    cells.append(btn);
  }
  $("grid").replaceChildren(cells);
  choose(i);
}
function search(keep) {
  if (!rowsByView) return;
  const q = $("query").value;
  const gid = /^gid\s*(\d+)$/i.exec(q);
  const sequence = /^u\+([0-9a-f]{1,6})\s+u\+([0-9a-f]{1,6})$/i.exec(q);
  const pair = sequence
    ? sequence.slice(1).map(s => Number.parseInt(s, 16))
    : Array.from(q, c => c.codePointAt(0));
  const exact =
    pair.length === 2 &&
    (sequence ||
      (pair[1] >= 0xfe00 && pair[1] <= 0xfe0f) ||
      (pair[1] >= 0xe0100 && pair[1] <= 0xe01ef));
  const range = /^u\+([0-9a-f]{1,6})(?:\s*[-–]\s*(?:u\+)?([0-9a-f]{1,6}))?$/i.exec(q);
  const chars = new Set(pair);
  const filter = $("block").value;
  for (const btn of tabs) btn.setAttribute("aria-pressed", btn.dataset.view === view);
  $("block").disabled = !!q || view === "unencoded";
  if (gid) results = byGid[+gid[1]] ? [byGid[+gid[1]]] : [];
  else {
    const pool =
      q && view === "codes" ? [...rowsByView.codes, ...rowsByView.variants] : rowsByView[view];
    results = pool.filter(row => {
      if (exact) return row[0] === pair[0] && row[2] === pair[1];
      if (range)
        return (
          row[0] !== null &&
          row[0] >= Number.parseInt(range[1], 16) &&
          row[0] <= Number.parseInt(range[2] ?? range[1], 16)
        );
      if (q) return chars.has(row[0]) || chars.has(row[2]);
      return !filter || view === "unencoded" || block(row[0]) === filter;
    });
  }
  const match =
    keep && selected
      ? results.findIndex(row =>
          view === "glyphs" || view === "unencoded"
            ? row[1] === selected[1]
            : textOf(row) === textOf(selected),
        )
      : 0;
  render(
    !keep || selected || q || filter || view !== "codes"
      ? Math.max(0, match)
      : Math.max(
          0,
          results.findIndex(r => r[0] === 65),
        ),
  );
}
function setup(rows, face) {
  byGid = Array(face.count);
  const codes = [],
    variants = [],
    unencoded = [];
  for (const row of rows) {
    byGid[row[1]] ??= row;
    (row.length === 2 ? codes : variants).push(row);
  }
  for (let i = 1; i < face.count; i++) {
    if (byGid[i]) continue;
    byGid[i] = [null, i];
    unencoded.push(byGid[i]);
  }
  variants.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  rowsByView = { codes, variants, unencoded, glyphs: byGid.slice(1) };
  for (const btn of tabs)
    btn.querySelector("span").textContent = format(rowsByView[btn.dataset.view].length);
  rebuildBlocks();
  search(true);
}
function rebuildBlocks() {
  const old = $("block").value;
  const counts = new Map();
  for (const [cp] of rowsByView[view]) {
    const name = block(cp);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  $("block").replaceChildren(new Option("全部范围", ""));
  for (const [name, n] of counts) $("block").add(new Option(`${name} · ${format(n)}`, name));
  if (counts.has(old)) $("block").value = old;
}
function failed() {
  $("count").textContent = "载入失败";
  $("empty").hidden = false;
  $("empty").textContent = "无法载入字体。请使用新版浏览器，并保留网页旁的 faces 目录。";
}
globalThis.showFace = async (id, rows, payload) => {
  if (current.id !== id) return;
  try {
    const data = Uint8Array.from(atob(payload), c => c.charCodeAt(0));
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
    const bytes = await new Response(stream).arrayBuffer();
    const font = await new FontFace(`Proof${id}`, bytes).load();
    if (current.id !== id) return;
    document.fonts.add(font);
    document.documentElement.style.setProperty("--font", font.family);
    if (activeFont) document.fonts.delete(activeFont);
    activeFont = font;
    setup(rows, current);
  } catch (e) {
    console.error(e);
    if (current.id === id) failed();
  }
};
function load() {
  current = faces.find(
    f =>
      f.region === $("region").value &&
      f.weight === $("weight").value &&
      f.italic === Boolean(+$("slant").value),
  );
  $("face").textContent = current.id;
  $("grid").replaceChildren();
  $("large").textContent = "";
  $("count").textContent = "正在读取字体…";
  $("empty").hidden = true;
  rowsByView = null;
  results = [];
  for (const id of ["copy", "copyId", "next", "prev", "more", "page", "block"])
    $(id).disabled = true;
  const script = document.createElement("script");
  const id = current.id;
  script.src = `faces/${id}.js`;
  script.onload = () => script.remove();
  script.onerror = () => {
    script.remove();
    if (current.id === id) failed();
  };
  document.head.append(script);
}
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    $("notice").textContent = "已复制";
  } catch {
    window.prompt("复制以下内容", value);
  }
}
for (const id of ["region", "weight", "slant"]) $(id).onchange = load;
for (const btn of tabs)
  btn.onclick = () => {
    if (!rowsByView) return;
    view = btn.dataset.view;
    $("query").value = "";
    $("block").value = "";
    rebuildBlocks();
    search(false);
  };
$("block").onchange = () => search(false);
$("query").oninput = () => search(false);
$("size").oninput = () => {
  document.documentElement.style.setProperty("--size", `${$("size").value}px`);
  $("px").value = $("size").value;
};
$("prev").onclick = () => render((page - 1) * pageSize);
$("next").onclick = () => render((page + 1) * pageSize);
$("page").onchange = () =>
  render((Math.min(+$("page").max, Math.max(1, Math.trunc(+$("page").value))) - 1) * pageSize);
$("page").onkeydown = e => {
  if (e.key === "Enter") $("page").blur();
};
$("back").onclick = () => window.scrollTo(0, 0);
$("more").onclick = () => {
  $("next").click();
  $("grid").scrollIntoView({ block: "start" });
};
$("copy").onclick = () => copy(textOf(selected));
$("copyId").onclick = () => copy(code(selected) || `GID ${selected[1]}`);
document.addEventListener("keydown", e => {
  if (
    !results.length ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.target.matches("input,select,textarea")
  )
    return;
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  const i = index + (e.key === "ArrowLeft" ? -1 : 1);
  if (i < 0 || i >= results.length) return;
  if (Math.floor(i / pageSize) !== page) render(i);
  else choose(i);
  $("grid").children[i % pageSize].focus();
});
load();
