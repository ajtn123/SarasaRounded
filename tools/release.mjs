import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const config = JSON.parse(fs.readFileSync("config.json", "utf8"));
const heap = `--max-old-space-size=${config.release.workerHeapMiB}`;
const digest = data => createHash("sha256").update(data).digest("hex");
const hashFile = file => digest(fs.readFileSync(file));
const matches = (file, hash) => fs.existsSync(file) && hashFile(file) === hash;

// Retain only the latest successful build per font and stage. Interrupted
// writes or modified cache files are misses, never valid release candidates.
/** Produce an artifact in a temporary directory and cache only a successful result.
 * @param {string} file Cache destination.
 * @param {unknown[]} inputs Ordered recipe dependencies.
 * @param {(target:string,dir:string)=>void} produce Synchronous build and verification.
 * @returns {string} SHA-256 of the verified artifact.
 */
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
      env.BENCH_SLOTS ? "--max-old-space-size=5120" : heap,
      "tools/release-worker.mjs",
      action,
      JSON.stringify(params),
    ],
    { stdio: "inherit", env },
  );
}

/**
 * Run the stages required by a release. Pool-only C builds stop after hinting.
 * @param {{input:string, family:string, weight:string, variant:"A"|"C", kanji:string, hangul:string, standalone?:boolean, compress?:boolean, benchmark?:boolean}} options
 * @returns {string} Path to the last verified cache entry.
 */
export function publish({
  input,
  family,
  weight,
  variant,
  kanji,
  hangul,
  standalone = true,
  compress = true,
  benchmark = false,
}) {
  const name = path.basename(input);
  const root = benchmark ? "build/benchmark" : "build/release";
  const common = [
    "pnpm-lock.yaml",
    "make/helpers/font-io.mjs",
    "tools/release-worker.mjs",
    "tools/font-hint.mjs",
    "tools/collection/cff.mjs",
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
        { ...config.hint, jobs: undefined },
        hashFile(kanji),
        hashFile(hangul),
        hashFile("make/hint-profiles.mjs"),
      ],
      (out, dir) => {
        worker("hint", { base: input, family, weight, variant, kanji, hangul, out, dir }, env);
      },
    );
    input = hinted;
  }
  if (!compress) return input;
  const script = benchmark ? "make/pass2/fast-subr.mjs" : "make/pass2/subroutinize.mjs";
  // The fast encoder requires fixed-width offsets. Compare its final result
  // directly to the original hinted face as an independent end-to-end check.
  const source = benchmark && variant === "C" ? canonical(input, root) : input;
  const compressed = path.join(root, variant, name);
  const outputHash = cached(
    compressed,
    [...common, hash, hashFile(source), hashFile(script), hashFile("tools/verify-subr.mjs")],
    target => {
      execFileSync(process.execPath, [heap, script, source, target], {
        stdio: "inherit",
      });
      worker("verify", { input, target });
    },
  );
  const out = path.join(variant === "C" ? "out/OTF" : "out/OTF-A", name);
  if (standalone && !benchmark) install(compressed, out, outputHash);
  return compressed;
}
function install(compressed, out, outputHash) {
  if (!matches(out, outputHash)) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const temp = `${out}.${process.pid}.tmp`;
    fs.copyFileSync(compressed, temp);
    fs.renameSync(temp, out);
    console.log("[publish]", out);
  }
}
/** Canonicalize each hinted face once for all overlapping collections. */
export function canonical(input, root = "build/release") {
  const file = path.join(root, "canonical", path.basename(input));
  cached(
    file,
    [
      hashFile(input),
      ...[
        "pnpm-lock.yaml",
        "tools/release-worker.mjs",
        "tools/verify-subr.mjs",
        "tools/font-hint.mjs",
        "tools/collection/cff.mjs",
        "make/helpers/font-io.mjs",
      ].map(hashFile),
    ],
    target => worker("canonical", { input, target }),
  );
  return file;
}

/** Cache the exact member order as well as input contents and the packing recipe. */
export function publishCollection(job, files) {
  const file = path.join("build/release/collections", job.file);
  const limit = config.release.poolLimit;
  const scripts = [
    "pnpm-lock.yaml",
    "tools/release.mjs",
    "tools/collection-worker.mjs",
    "tools/collection/pools.mjs",
    "tools/collection/verify.mjs",
    "tools/collection/cff.mjs",
  ];
  const hash = cached(
    file,
    [job, limit, ...scripts.map(hashFile), ...files.map(hashFile)],
    (target, dir) => {
      const manifest = path.join(dir, "members.json");
      fs.writeFileSync(manifest, JSON.stringify({ files, format: job.format, target, limit }));
      execFileSync(
        process.execPath,
        ["--expose-gc", heap, "tools/collection-worker.mjs", manifest],
        { stdio: "inherit" },
      );
    },
  );
  install(file, path.join("out", job.file), hash);
}
