"use strict";
const { crush } = require("../src/crush");
const samples = require("./crush-realistic");

// Independent of crush's detectors. Check whole diagnostic lines and literal locations.
function missing(input, preview) {
  const lines = new Set(preview.split("\n"));
  const diagnostics = input.split("\n").filter(s => /error|warn|failed|✕/i.test(s));
  const refs = input.match(/[\w./-]+\.\w+:\d+(?::\d+)?/g) || [];
  const kept = new Set(preview.match(/[\w./-]+\.\w+:\d+(?::\d+)?/g));
  return [...diagnostics.filter(s => !lines.has(s)), ...refs.filter(s => !kept.has(s))];
}
module.exports = {missing};

if (require.main === module) {
  console.log("Locally generated fiction, no user data | sample kind chars preview reduction missing");
  let total = 0, out = 0, lost = 0;
  function report(name,a,b,n) {
    console.log(name,a,b,((1-b/a)*100).toFixed(1)+"%",n);
  }
  for (const [name,input] of Object.entries(samples)) {
    const result = crush(input);
    const misses = missing(input,result.text);
    report(name+" "+result.kind,input.length,result.text.length,misses.length);
    total += input.length;
    out += result.text.length;
    lost += misses.length;
  }
  report("overall",total,out,lost);
  if (lost) process.exitCode = 1;
}
