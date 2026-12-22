"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const run = require("./run-script");
const { aggregate } = require("../bin/history");
const dir = fs.realpathSync(fs.mkdtempSync(path.join(require("node:os").tmpdir(), "jtt-")));
const file = path.join(dir, "stats.jsonl");
const secret = "SECRET-PATH-AND-CONTENT";
const input = (secret + " よろしくお願いいたします。\n").repeat(80);
process.env.JTT_STATS_DIR = dir;
function cli(args, env = {}, status = 0) {
  const saved = { ...process.env };
  Object.assign(process.env, { JTT_EXPERIMENTAL_STATS: "1", JA_TOKEN_TRIM_CACHE_DIR: "", JTT_NO_STATS: "0", ...env });
  try {
    const r = run("../bin/cli", input, ...args);
    assert.equal(r.status, status, r.stderr);
    return r.stdout;
  } finally { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
}
const report = (...flags) => JSON.parse(cli(["stats", "--json", ...flags]));
async function test() {
  assert.equal(report().total.count, 0);
  cli([], { JTT_EXPERIMENTAL_STATS: "" });
  cli(["stats"], { JTT_EXPERIMENTAL_STATS: "" }, 2);
  assert.ok(!fs.existsSync(file));
  const normal = cli([], { JTT_NO_STATS: "1" });
  assert.ok(!fs.existsSync(file));
  const tokenizer = path.join(dir, secret + ".cjs");
  fs.writeFileSync(tokenizer, "module.exports = text => text.length");
  assert.equal(cli([], { JTT_STATS_DIR: tokenizer }), normal);
  cli(["--audit"]);
  assert.ok(!fs.existsSync(file));
  cli(["--tokenizer", tokenizer]);
  cli(["run", "--capture", "--", process.execPath, "-e", "require('fs').writeSync(1,process.argv[1])", secret]);
  const [{ id }] = JSON.parse(cli(["--crush", "--json", "--cache-dir", dir]));
  assert.equal(cli(["retrieve", id, "--cache-dir", dir]), input);
  const raw = fs.readFileSync(file, "utf8");
  if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o077, 0);
  for (const value of [secret, dir, id, "よろしく"]) assert.ok(!raw.includes(value));
  const events = raw.split("\n").filter(Boolean).map(JSON.parse);
  assert.deepEqual(events.map(e => e.category), ["compress","run","crush","retrieve"]);
  for (const e of events) {
    assert.deepEqual(Object.keys(e).sort(), ["timestamp","category","ms","estimated","retrievalAdditional",
      ...(e.measured ? ["measured"] : [])].sort());
    for (const pair of [e.estimated, e.measured].filter(Boolean)) {
      assert.deepEqual(Object.keys(pair).sort(), ["after","before","saved"]);
      assert.equal(pair.saved, pair.before - pair.after);
    }
  }
  const { total, categories, notice } = report();
  assert.match(notice, /not API billing or total AI consumption/);
  assert.equal(total.count, 4);
  assert.equal(total.measured.count, 1);
  assert.equal(total.measured.before, input.length);
  assert.equal(total.estimated.saved, events.reduce((n,e) => n + e.estimated.saved, 0));
  assert.equal(total.retrievalAdditional, require("../src/compress").estimateTokens(input));
  assert.ok(total.ms > 0 && categories.crush.estimated.ratePct > 0);
  assert.match(cli(["stats"]), /measured subset/);
  fs.appendFileSync(file, 'null\n{}\n{"timestamp":');
  cli([]);
  assert.equal(report().total.count, 5);
  const now = new Date(2026, 2, 10, 12);
  fs.writeFileSync(file, [0,1,6,7].map(days => JSON.stringify({
    ...events[0], timestamp: new Date(2026, 2, 10 - days).getTime()
  })).join("\n"));
  assert.equal((await aggregate("today", now)).total.count, 1);
  assert.equal((await aggregate("week", now)).total.count, 3);
  assert.equal(report("--today").period, "today");
  assert.equal(report("--week").period, "week");
  cli(["stats","--reset","--today"], {}, 2);
  assert.ok(fs.existsSync(file));
  cli(["stats","--reset"]);
  assert.equal(report().total.count, 0);
  console.log("Local history tests passed");
}
test().finally(() => fs.rmSync(dir, { recursive: true, force: true }));
