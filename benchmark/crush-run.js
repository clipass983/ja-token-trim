"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { crush } = require("../src/crush");
const dir = path.join(__dirname, "crush-samples");
let before = 0, after = 0;
function report(kind, a, b) {
  console.log(kind, a, b, ((1-b/a)*100).toFixed(1)+"%");
}
console.log("Synthetic traces only | kind | original chars | crushed chars | reduction");
for (const file of fs.readdirSync(dir).sort()) {
  const result = crush(fs.readFileSync(path.join(dir,file),"utf8"));
  before += result.originalChars;
  after += result.crushedChars;
  report(result.kind, result.originalChars, result.crushedChars);
}
report("overall",before,after);
const log = fs.readFileSync(path.join(dir,"build.txt"));
const input = Buffer.concat(Array(Math.ceil(1048576/log.length)).fill(log)).subarray(0,1048576).toString();
const start = performance.now();
const result = crush(input);
console.log("Separate repeated build log:", Buffer.byteLength(input), "bytes,", result.kind, (performance.now()-start).toFixed(1), "ms");
