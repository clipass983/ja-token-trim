"use strict";
const assert = require("node:assert/strict");
const { countTokens } = require("..");
const Module = require("node:module");
const input = "Please run now\n";
const fake = async text => text.startsWith("Please") ? 2 : 3;
module.exports = fake;

function cli(...args) {
  return require("./run-script")("../bin/cli.js", input, ...args);
}

async function test() {
  assert.equal(await countTokens(input, { tokenizer: fake }), 2);
  assert.equal(await countTokens(input, { tokenizer: __filename }), 2);
  for (const tokenizer of ["gpt-4", "constructor", "", undefined, () => -1])
    await assert.rejects(countTokens(input, { tokenizer }), TypeError);
  const resolve = Module._resolveFilename;
  try {
    Module._resolveFilename = function (name, ...args) {
      if (name === "js-tiktoken") throw Error("absent");
      return resolve.call(this, name, ...args);
    };
    await assert.rejects(countTokens(input, { tokenizer: "o200k_base" }), /npm install js-tiktoken/);
  } finally {
    Module._resolveFilename = resolve;
  }
  const flags = ["--tokenizer", __filename, "--stats"];
  const result = cli(...flags);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "run now\n");
  assert.match(result.stderr, /measured .*tokenizer.test.js: 2 -> 3 tokens, saved -1 \(-50.0%\), [\d.]+ ms .*token increase/);
  const guarded = cli(...flags, "--token-guard");
  assert.equal(guarded.stdout, input);
  assert.match(guarded.stderr, /2 -> 2 tokens.*guard kept original/);
  assert.match(cli("--stats").stderr, /estimated/);
  assert.equal(cli("--token-guard").status, 2);
  assert.match(cli("--tokenizer", "unknown").stderr, /o200k_base/);
  const run = cli("run", ...flags, "--capture", "--", process.execPath, "-e", "require('fs').writeSync(1,'hello')");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /stdout measured .*3 -> 3 tokens/);
  try { require.resolve("js-tiktoken"); }
  catch { return console.log("SKIP real counts (js-tiktoken absent)"); }
  for (const tokenizer of ["o200k_base", "cl100k_base"]) {
    assert.equal(await countTokens("hello world", { tokenizer }), 2);
    assert.ok(await countTokens("<|endoftext|>", { tokenizer }) > 1);
  }
  console.log("Tokenizer tests passed");
}
if (require.main === module) test().catch(error => { console.error(error); process.exitCode = 1; });
