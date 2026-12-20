// Hand-written realistic examples, no real user data. Count the full files,
// including line breaks. Sum per-prompt estimates just like benchmark/run.js.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { compress, estimateTokens } = require("../src/compress.js");

const dir = path.join(__dirname, "realistic");
const samples = fs.readdirSync(dir).filter(name => name.endsWith(".txt")).sort().map(name => ({
  id: path.basename(name, ".txt"),
  text: fs.readFileSync(path.join(dir, name), "utf8"),
}));

function reduction(before, after) {
  return ((after / before - 1) * 100).toFixed(1) + "%";
}

function printRow(id, chars, outChars, tokens, outTokens) {
  console.log(`| ${id} | ${chars} -> ${outChars} | ${reduction(chars, outChars)} | ~${tokens} -> ~${outTokens} | ${reduction(tokens, outTokens)} |`);
}

console.log(`# ja-token-trim realistic benchmark (${samples.length} hand-written samples, no real user data)`);
for (const level of ["light", "balanced", "max"]) {
  console.log(`\n## ${level}\n`);
  console.log("| sample | chars | char reduction | est. tokens | token reduction |");
  console.log("|---|---|---|---|---|");
  let chars = 0, outChars = 0, tokens = 0, outTokens = 0;
  for (const { id, text } of samples) {
    const out = compress(text, level);
    const before = estimateTokens(text), after = estimateTokens(out);
    printRow(id, text.length, out.length, before, after);
    chars += text.length;
    outChars += out.length;
    tokens += before;
    outTokens += after;
  }
  printRow("Total", chars, outChars, tokens, outTokens);
}
