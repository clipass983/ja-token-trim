"use strict";
const assert = require("node:assert/strict");
const run = require("./run-script").bytes;
const cli = "../bin/cli";
if (process.argv[2] === "--inject") {
  require("../src/crush").crush = () => { throw Error("forced"); };
  process.argv.splice(2, 1, "run", "--", process.execPath, "-e",
    'require("fs").writeSync(1,"INFO processed request 123 successfully\\n".repeat(100))');
  return require(cli);
}
const launch = (...args) => run(cli, "", "run", ...args);
// Direct writes also work on hosts restricting Node's socket operations.
function child(script, options = [], ...args) {
  return launch(...options, "--", process.execPath, "-e",
    'const write = require("fs").writeSync;' + script, "--", ...args);
}
assert.equal(require("../package.json").bin.jtt, "bin/cli.js");
const args = ["a b", "'quoted\"", "$HOME", "*", "--stats", "a;b"];
const split = child('write(1,JSON.stringify(process.argv.slice(1)));write(2,"oops");process.exit(37)', [], ...args);
assert.equal(split.status, 37);
assert.deepEqual(JSON.parse(split.stdout), args);
assert.equal(String(split.stderr), "oops");

const line = "INFO processed request 123 successfully\n";
const log = n => `write(1,${JSON.stringify(line)}.repeat(${n}))`;
const compressed = child(log(4000), ["--capture", "--level", "max", "--stats"]);
assert.equal(compressed.status, 0);
assert.match(String(compressed.stdout), /3999 repeats omitted/);
assert.doesNotMatch(String(compressed.stdout), /id=|\[jtt\]/);
assert.match(String(compressed.stderr), /stdout 160000 -> /);
for (const prefix of [Buffer.from([0,255]), Buffer.from([255]), Buffer.from("\x1b[31m")]) {
  const result = child(`write(1,Buffer.from([${[...prefix]}]));` + log(100));
  assert.deepEqual(result.stdout, Buffer.concat([prefix, Buffer.from(line.repeat(100))]));
}
assert.equal(String(child(log(100), ["--raw"]).stdout), line.repeat(100));
assert.equal(String(child('for(let i=0;i<100;i++)' + log(100)).stdout), line.repeat(10000));
const fallback = run("./run.test.js", "", "--inject");
assert.equal(String(fallback.stdout), line.repeat(100));
assert.equal(launch("--", "jtt-nonexistent-72a40a").status, 127);
assert.equal(launch("--level", "bad", "--", process.execPath).status, 2);
if (process.platform !== "win32")
  assert.equal(child('process.kill(process.pid,"SIGTERM")').signal, "SIGTERM");
console.log("run wrapper passed");
