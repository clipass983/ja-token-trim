"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { compress, estimateTokens } = require("../src/compress");
const dir = path.join(__dirname, "realistic");
const corpora = {
  ...require("./japanese.json"),
  realistic: fs.readdirSync(dir).filter(f => f.endsWith(".txt")).sort()
    .map(f => fs.readFileSync(path.join(dir, f), "utf8")),
  short: require("./samples.json").map(row => row.text)
};
const counters = { chars: s => s.length, estimated: estimateTokens };
let installed = false;
try { require.resolve("js-tiktoken"); installed = true; }
catch (err) { if (err.code !== "MODULE_NOT_FOUND") throw err; }
if (installed) {
  for (const name of ["o200k_base", "cl100k_base"]) {
    const enc = require("js-tiktoken").getEncoding(name);
    counters[name] = s => enc.encode(s, [], []).length;
  }
}
function totals(inputs) {
  return Object.values(counters).map(count => inputs.reduce((n, s) => n + count(s), 0));
}
console.log(["corpus", "preset", "level", ...Object.keys(counters)].join("\t"));
for (const [name, inputs] of Object.entries(corpora)) {
  const before = totals(inputs);
  console.log([name, "-", "input", ...before].join("\t"));
  for (const preset of [undefined, "coding", "email", "chat"]) {
    for (const level of ["light", "balanced", "max"]) {
      const outputs = inputs.map(s => {
        const out = compress(s, level, {preset});
        assert.equal(compress(out, level, {preset}), out);
        return out;
      });
      const row = totals(outputs).map((n, i) => n + " (" + (100 * (n / before[i] - 1)).toFixed(1) + "%)");
      console.log([name, preset || "default", level, ...row].join("\t"));
    }
  }
}
