"use strict";
// Synthetic, deterministic command outputs. Measure the run preview without cache IDs.
const assert = require("node:assert/strict");
const { crush } = require("../src/crush");
const { commandFormat } = require("../src/formatters");
const rows = (n, fn) => Array.from({length:n},(_,i) => fn(i)).join("\n");
const fixtures = [
  ["git diff", "diff --git a/app.ts b/app.ts\n--- a/app.ts\n+++ b/app.ts\n@@ -1,81 +1,81 @@\n" +
    rows(81,i => i === 40 ? "-retry(2)\n+retry(5)" : " unchanged application setting "+i),
    ["a/app.ts","b/app.ts","@@ -1,81 +1,81 @@","-retry(2)","+retry(5)","39 lines omitted"]],
  ["jest", rows(80,i => "  ✓ renders dashboard item "+i+" (3 ms)") +
    "\nFAIL view.test.js\n  ✕ renders title\nExpected: 2\nReceived: 0\nCause: offline\n    at view.test.js:51:3\nTests: 1 failed, 80 passed, 81 total",
    ["PASS 80","FAIL view.test.js","✕ renders title","Expected: 2","Received: 0","Cause: offline","view.test.js:51:3","Tests: 1 failed, 80 passed, 81 total"]],
  ["tsc", rows(80,i => "src/api/client.ts("+(i%8+1)+",4): error TS2304: Cannot find name 'client'."),
    ["src/api/client.ts:1:4","src/api/client.ts:8:4","TS2304","Cannot find name 'client'.","9 duplicates omitted"]],
  ["rg -n", rows(80,i => "src/components/dashboard.ts:"+(i+1)+":"+(i===47 ? "ERROR status 503" : "render(item)")),
    ["src/components/dashboard.ts","1:render(item)","48:ERROR status 503","80:render(item)","59 matches omitted"]]
];
console.log("Synthetic command previews | characters before -> after | retention");
for (const [command,input,required] of fixtures) {
  const result = crush(input,{formatter:commandFormat(command.split(" "))});
  const output = result.text.replaceAll(", id="+result.id+"]","]");
  for (const part of required) assert(output.includes(part),part);
  assert(output.length < input.length);
  console.log(command,input.length,"->",output.length,required.length+"/"+required.length);
}
