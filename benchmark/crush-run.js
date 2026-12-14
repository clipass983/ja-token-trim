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
  report(file+" "+result.kind, result.originalChars, result.crushedChars);
}
report("overall",before,after);

console.log("Repeated samples | file | detected | bytes | ms (median of 3)");
for (const file of fs.readdirSync(dir).sort()) {
  const sample = fs.readFileSync(path.join(dir,file),"utf8");
  const n = Math.ceil(1048576 / Buffer.byteLength(sample));
  const input = file === "api.json" ? "[" + Array(n).fill(sample).join(",") + "]" : sample.repeat(n);
  const times = [];
  let result;
  for (let i=0; i<3; i++) {
    const start = performance.now();
    result = crush(input);
    times.push(performance.now()-start);
  }
  console.log(file,result.kind,Buffer.byteLength(input),times.sort((a,b)=>a-b)[1].toFixed(1));
}
