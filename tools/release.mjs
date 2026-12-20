import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const digest = data => createHash("sha256").update(data).digest("hex");
const hashFile = file => digest(fs.readFileSync(file));
const matches = (file, hash) => fs.existsSync(file) && hashFile(file) === hash;

// Retain only the latest successful build per font and stage. Interrupted
// writes or modified cache files are misses, never valid release candidates.
export function cached(file, inputs, produce) {
  const key = digest(JSON.stringify(inputs));
  const stamp = `${file}.json`;
  if (fs.existsSync(stamp)) {
    let saved;
    try {
      saved = JSON.parse(fs.readFileSync(stamp, "utf8"));
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
    }
    if (saved?.key === key && matches(file, saved.hash)) {
      console.log("[cache hit]", file);
      return saved.hash;
    }
  }
  console.log("[build]", file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const dir = fs.mkdtempSync(path.join(path.dirname(file), ".work-"));
  try {
    const temp = path.join(dir, path.basename(file));
    produce(temp, dir);
    const hash = hashFile(temp);
    fs.writeFileSync(`${temp}.json`, JSON.stringify({ key, hash }));
    fs.renameSync(temp, file);
    fs.renameSync(`${temp}.json`, stamp);
    return hash;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const scripts = process.platform === "win32" ? "Scripts" : "bin";
const python = process.platform === "win32" ? "python.exe" : "python";
let hintTool;
function afdko() {
  if (hintTool) return hintTool;
  const bin = path.resolve(process.env.AFDKO_BIN ?? path.join("build/hint/py", scripts));
  const local = fs.existsSync(path.join(bin, python));
  const env = { ...process.env };
  if (local) env.PATH = bin + path.delimiter + process.env.PATH;
  const versions = execFileSync(
    local ? path.join(bin, python) : python,
    ["-c", "from importlib.metadata import version; print(version('afdko'), version('fonttools'))"],
    { encoding: "utf8", env },
  ).trim();
  hintTool = { versions, env };
  return hintTool;
}

function worker(action, params, env = process.env) {
  execFileSync(
    process.execPath,
    [
      "--expose-gc",
      "--max-old-space-size=8192",
      "tools/release-worker.mjs",
      action,
      JSON.stringify(params),
    ],
    { stdio: "inherit", env },
  );
}

export function publish({ input, family, weight, variant, kanji, hangul }) {
  const name = path.basename(input);
  const root = "build/release";
  const common = [
    "pnpm-lock.yaml",
    "make/helpers/font-io.mjs",
    "tools/release-worker.mjs",
    "tools/release.mjs",
  ].map(hashFile);
  let hash = hashFile(input);
  if (variant === "C") {
    const { versions, env } = afdko();
    const hinted = path.join(root, "hint", name);
    hash = cached(
      hinted,
      [
        ...common,
        hash,
        family,
        weight,
        versions,
        hashFile(kanji),
        hashFile(hangul),
        hashFile("make/hint-profiles.mjs"),
        hashFile("tools/font-hint.mjs"),
      ],
      (out, dir) => {
        worker("hint", { base: input, family, weight, variant, kanji, hangul, out, dir }, env);
      },
    );
    input = hinted;
  }
  const script = "make/pass2/subroutinize.mjs";
  const compressed = path.join(root, variant, name);
  const outputHash = cached(
    compressed,
    [...common, hash, hashFile(script), hashFile("tools/verify-subr.mjs")],
    target => {
      execFileSync(process.execPath, ["--max-old-space-size=12288", script, input, target], {
        stdio: "inherit",
      });
      worker("verify", { input, target });
    },
  );
  const out = path.join(variant === "C" ? "out/OTF" : "out/OTF-A", name);
  if (!matches(out, outputHash)) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const temp = `${out}.${process.pid}.tmp`;
    fs.copyFileSync(compressed, temp);
    fs.renameSync(temp, out);
    console.log("[publish]", out);
  }
}
