// Read eight {cmd, raw, literal} records from stdin. Print measurements only.
const {readFileSync} = require("node:fs");
const assert = require("node:assert/strict");
const {crush, retrieve} = require("../src/crush.js");

const rows = JSON.parse(readFileSync(0, "utf8"));
assert.equal(rows.length, 8);
for (const [index, {cmd, raw, literal}] of rows.entries()) {
  assert(cmd && raw && literal && !literal.includes("\n") && raw.includes(literal));
  if (index % 2) assert(raw !== rows[index - 1].raw);
}

for (const maxChars of [undefined, 512]) {
  let input = 0, preview = 0, hits = 0, fetched = 0;
  for (const [index, {raw, literal}] of rows.entries()) {
    const lines = raw.split("\n");
    const start = lines.findIndex(line => line.includes(literal)) + 1;
    const {id, text, kind} = crush(raw, {level: "balanced", maxChars});
    assert(retrieve(id) === raw, "original mismatch");
    const line = retrieve(id, {start, end: start});
    assert(line === lines[start - 1].replace(/\r$/, "") && line.includes(literal), "range mismatch");
    assert(text.length <= raw.length);
    if (maxChars) assert(text.length <= maxChars);
    const hit = text.includes(literal);
    input += raw.length;
    preview += text.length;
    if (hit) hits++;
    else fetched += line.length;
    console.log(index + 1, kind, raw.length, text.length, start, hit ? "hit" : "miss", line.length);
  }
  const savings = n => (100 * (1 - n / input)).toFixed(2) + "%";
  console.log(maxChars ?? "uncapped", input, preview, savings(preview), hits,
    fetched, preview + fetched, savings(preview + fetched));
}
