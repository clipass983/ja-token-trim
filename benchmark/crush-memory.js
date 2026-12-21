"use strict";
const { spawnSync } = require("node:child_process");
const os = require("node:os");
const { crush, retrieve } = require("ja-token-trim/crush");

function input(kind, units) {
  if (kind === "log") return "INFO request ok\n".repeat(units / 16);
  if (kind === "files") {
    return Array.from({length: units / 32}, (_, i) =>
      "src/modules/" + String(i).padStart(16, "0") + ".js\n").join("");
  }
  const rows = Array.from({length: Math.floor((units - 1) / 32)}, (_, i) =>
    JSON.stringify({id:i, ok:true}).padEnd(31));
  return ("[" + rows.join(",") + "]").padEnd(units);
}

const [, , kind, size] = process.argv;
if (kind) {
  const units = Number(size) * 524288;
  const text = input(kind, units);
  if (text.length !== units) throw new Error("Unexpected input size");
  const result = crush(text);
  const exact = retrieve(result.id) === text;
  process.stdout.write([process.resourceUsage().maxRSS, result.kind, exact].join(" ") + " ");
  if (!exact || result.kind !== kind) process.exitCode = 1;
} else {
  console.log(process.version, os.type(), os.release(), os.arch());
  console.log("peakKiB detected exact kind MiB lines status");
  for (const name of ["log", "files", "json"]) {
    for (const mib of [1, 4]) {
      const lines = name === "json" ? 1 : mib * 524288 / (name === "log" ? 16 : 32);
      const child = spawnSync(process.execPath,
        ["--max-old-space-size=256", __filename, name, String(mib)], {stdio:"inherit"});
      if (child.error) throw child.error;
      console.log(name, mib, lines, child.status ?? child.signal);
      if (child.status !== 0) {
        process.exitCode = 1;
      }
    }
  }
}
