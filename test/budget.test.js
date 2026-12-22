"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const run = require("./run-script");
const { crush, retrieve } = require("../src/crush");
const { estimateTokens } = require("../src/compress");
const cli = (...args) => run("../bin/cli", input, ...args);
const input = "PASS case\n".repeat(250) + "explanation\nWARN deprecated\nsrc/main.js:31\n+change\nERROR missing\nCause: offline\n必ず確認";
const result = crush(input, {budget:60, maxChars:180});
assert.equal(retrieve(result.id), input);
assert(result.text.includes(result.id));
assert(result.text.length <= 180 && result.crushedTokens <= 60);
assert.match(result.text, /src\/main.js:31\n\+change\nERROR missing\nCause: offline\n必ず確認/);
assert.match(result.text, /omitted .*retrieve/);
const ranked = crush("progress 99%\n".repeat(100) + "details ".repeat(20) +
  "\nWARN " + "w".repeat(100) + "\napp.js:42\nERROR bad\nMUST retry", {budget:35}).text;
assert.match(ranked,/app.js:42\nERROR bad\nMUST retry/);
assert(!ranked.includes("WARN"));
const errors = Array.from({length:200},(_,i) => "ERROR failure "+i).join("\n");
const oversized = "MUST " + "x".repeat(1000);
const overflow = run("../bin/cli", oversized, "--budget", "30");
assert.equal(overflow.status, 0);
assert.match(overflow.stdout, /overflow: omitted (1 error|E1)/);
assert(estimateTokens(overflow.stdout) <= 30);
assert.match(cli("--budget=1").stderr, /overflow/);
const lost = crush(errors,{budget:50}).text;
assert.equal(+lost.match(/omitted (\d+) error/)[1] + lost.split("\n").length-1, 200);
assert.match(crush("FAIL x\n".repeat(100),{budget:40}).text, /duplicate error/);
assert.throws(() => crush(input,{budget:1}), /too small.*omitted/);
for (const budget of [0,-1,1.1,NaN,Infinity,2**53,null,"2"]) {
  assert.throws(() => crush(input,{budget}), /budget/);
  if (budget !== "2") assert.equal(cli("--budget", String(budget)).status,2);
}
assert.equal(cli("--budget").status,2);
assert.equal(cli("run","--budget=0","--","missing").status,2);
const capped = cli("--budget=100","--max-chars","90");
assert.equal(capped.status,0);
assert(capped.stdout.length <= 90 && capped.stdout.includes("ERROR"));
const child = cli("run","--budget","60","--",process.execPath,"-e",
  'require("fs").writeSync(1,'+JSON.stringify(input)+');process.exit(37)');
assert.equal(child.status,37);
assert(estimateTokens(child.stdout) <= 60);
assert.match(child.stdout,/ERROR missing[\s\S]*rerun --raw/);
const dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"budget-"));
try {
  const modulePath = dir+"/counter.cjs";
  fs.writeFileSync(modulePath,"module.exports = async text => text.length");
  const measured = cli("--budget","160","--tokenizer",modulePath,"--cache-dir",dir);
  const withStats = cli("--budget","160","--tokenizer",modulePath,"--cache-dir",dir,"--stats");
  assert.equal(withStats.stdout,measured.stdout);
  assert.equal((withStats.stdout+withStats.stderr).match(/jtt retrieve/g).length,1);
  assert.equal(measured.status,0,measured.stderr);
  assert(measured.stdout.length <= 160 && measured.stdout.includes("ERROR"));
  const captured = cli("run","--budget=100","--tokenizer",modulePath,"--",process.execPath,"-e",
    'require("fs").writeSync(2,'+JSON.stringify(input)+');process.exit(13)');
  assert.equal(captured.status,13);
  assert(captured.stderr.length <= 100 && captured.stderr.includes("ERROR"));
  const id = measured.stdout.match(/jtt retrieve ([a-f0-9]{16})/)[1];
  assert.equal(cli("retrieve",id,"--cache-dir",dir).stdout,input);
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}

const read = file => fs.readFileSync(__dirname+"/../benchmark/"+file,"utf8");
const fixtures = {
  tests: Array.from({length:400},(_,i) => "PASS dashboard test "+i).join("\n")+
    "\nFAIL view.test.js\nExpected: 2\nReceived: 0\nCause: offline\n    at view.test.js:51:3",
  diff: read("crush-samples/change.patch"),
  log: read("crush-samples/build.txt"),
  jp: read("realistic/agent-task.txt")
};
for (const [name,text] of Object.entries(fixtures)) {
  const diagnostics = text.split("\n").filter(line => /^(FAIL|Expected:|Received:|Cause:)| ERROR /.test(line));
  const scores = [200,500,1000,2000].map(budget => {
    const out = crush(text,{budget}).text;
    assert(estimateTokens(out) <= budget);
    for (const line of diagnostics) assert(out.split("\n").includes(line));
    if (name === "diff") assert(out.includes("+timeout=9"));
    return estimateTokens(out);
  });
  console.log(name,scores.join("/"),"retained", diagnostics.length,"of",diagnostics.length);
}

const borderline = "ERROR bad\n" + "progress ".repeat(30);
for (const maxChars of [50, 51, 52]) {
  const preview = crush(borderline, {budget:100, maxChars});
  assert.match(preview.text, /^ERROR bad\n\[omitted D1 retrieve/);
  assert(preview.text.length <= maxChars);
  assert.equal(retrieve(preview.id), borderline);
}
