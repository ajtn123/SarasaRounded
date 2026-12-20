import path from "node:path";

import { hint, prepare, verify } from "./font-hint.mjs";
import { checkSubr } from "./verify-subr.mjs";

const [action, json] = process.argv.slice(2);
const params = JSON.parse(json);
if (action === "hint") {
  const options = {
    ...params,
    grouped: path.join(params.dir, "grouped.otf"),
    exclude: path.join(params.dir, "exclude.txt"),
    raw: path.join(params.dir, "raw.otf"),
  };
  await prepare(options);
  global.gc?.();
  hint(options);
  await verify(options);
} else if (action === "verify") {
  await checkSubr(params.input, params.target);
} else throw new Error("Unknown release action");
