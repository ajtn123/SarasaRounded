import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const config = JSON.parse(fs.readFileSync("config.json", "utf8"));
const heap = `--max-old-space-size=${process.env.FONT_QUEUE ? config.release.parallelHeapMiB : config.release.workerHeapMiB}`;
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

/** Keep a separate log for each attempt, including fatal exits without JS stacks. */
function stage(action, file, args, env = process.env) {
  const dir = "build/release/logs";
  fs.mkdirSync(dir, { recursive: true });
  const log = path.join(
    dir,
    [path.basename(file), action, Date.now(), process.pid, "log"].join("."),
  );
  const fd = fs.openSync(log, "wx");
  console.log("[stage]", log);
  try {
    const result = spawnSync(process.execPath, ["--import", "./tools/stage-usage.mjs", ...args], {
      env,
      windowsHide: true,
      stdio: ["ignore", fd, fd],
    });
    const { pid, status, signal } = result;
    fs.writeSync(
      fd,
      `${JSON.stringify({ time: new Date(), pid, status, signal, error: result.error?.message })}\n`,
    );
    if (result.error) throw result.error;
    if (status !== 0) throw new Error([action, "failed", signal ?? status, log].join(" "));
  } finally {
    fs.closeSync(fd);
  }
}

function worker(action, params, env = process.env) {
  stage(
    action,
    params.base ?? params.input,
    ["--expose-gc", heap, "tools/release-worker.mjs", action, JSON.stringify(params)],
    env,
  );
}

/**
 * Return the canonical input for style/all and, when requested, a verified OTF for family/standalone.
 * @param {{input:string, family:string, weight:string, variant:"A"|"C", kanji:string, hangul:string, standalone?:boolean, compress?:boolean, benchmark?:boolean}} options
 * @returns {{pooled:string,otf?:string}}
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
        const params = {
          base: input,
          family,
          weight,
          variant,
          kanji,
          hangul,
          out,
          grouped: path.join(dir, "grouped.otf"),
          exclude: path.join(dir, "exclude.txt"),
          raw: path.join(dir, "raw.otf"),
        };
        worker("prepare", params);
        worker("hint", params, env);
        worker("check-hint", params);
      },
    );
    input = hinted;
  }
  const script = "make/pass2/fast-subr.mjs";
  // The fast encoder requires fixed-width offsets. Compare its final result
  // directly to the original hinted face as an independent end-to-end check.
  const source = variant === "C" ? canonical(input, root) : input;
  if (!compress) return { pooled: source };
  const limit = config.release.poolLimit;
  const compressed = path.join(root, variant, name);
  const outputHash = cached(
    compressed,
    [
      ...common,
      hash,
      source === input ? hash : hashFile(source),
      limit,
      hashFile(script),
      hashFile("tools/verify-subr.mjs"),
    ],
    target => {
      stage("compress", source, [heap, script, source, target, String(limit)]);
      worker("verify", { input, target });
    },
  );
  const out = path.join(variant === "C" ? "out/OTF" : "out/OTF-A", name);
  if (standalone && !benchmark) install(compressed, out, outputHash);
  return { pooled: source, otf: compressed };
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
      stage("collection", job.file, ["--expose-gc", heap, "tools/collection-worker.mjs", manifest]);
    },
  );
  install(file, path.join("out", job.file), hash);
}
