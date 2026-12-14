// Reproducible benchmark over benchmark/samples.json (12 Japanese prompts).
// Reports character reduction and heuristic token estimate. For exact
// tokenizer counts, pipe the outputs through your model's tokenizer.
"use strict";
const { compress, estimateTokens } = require("../src/compress.js");
const samples = require("./samples.json");

console.log(`# ja-token-trim benchmark (${samples.length} samples)\n`);
console.log("| level | chars | char reduction | est. tokens | token reduction |");
console.log("|---|---|---|---|---|");
for (const level of ["light", "balanced", "max"]) {
  let a = 0, b = 0, ta = 0, tb = 0;
  for (const s of samples) {
    const c = compress(s.text, level);
    a += s.text.length; b += c.length;
    ta += estimateTokens(s.text); tb += estimateTokens(c);
  }
  console.log(`| ${level} | ${a} -> ${b} | -${((1 - b / a) * 100).toFixed(1)}% | ~${ta} -> ~${tb} | -${((1 - tb / ta) * 100).toFixed(1)}% |`);
}
console.log("\nPer-sample (balanced):\n");
for (const s of samples) {
  const c = compress(s.text, "balanced");
  console.log(`- ${s.id} (${s.category}): ${s.text.length} -> ${c.length} chars (-${((1 - c.length / s.text.length) * 100).toFixed(1)}%)`);
}
