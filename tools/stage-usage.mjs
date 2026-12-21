import fs from "node:fs";

/** Write through the stage's own stderr even when the event loop is busy. */
function record(event) {
  fs.writeSync(
    2,
    `${JSON.stringify({
      event,
      time: new Date(),
      pid: process.pid,
      node: process.version,
      availableMiB: Math.floor(process.availableMemory() / 2 ** 20),
      peakRssKiB: process.resourceUsage().maxRSS,
    })}\n`,
  );
}
record("start");
process.once("exit", () => record("exit"));
