"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const run = require("./run-script");
const { compress } = require("../src/compress");
const { crush, retrieve } = require("../src/crush");
const init = require("../bin/init");
const root = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"jtt-r13-"));
const cwd = process.cwd(), log = console.log;
const cli = require.resolve("../bin/cli");
function invoke(args, status = 0) {
  const r = run(cli,"",...args);
  assert.equal(r.status,status,r.stderr);
  return r;
}
try {
  process.chdir(root);
  process.env.JTT_EXPERIMENTAL_STATS = "1";
  process.env.JTT_EXPERIMENTAL_INIT = "";
  assert.match(invoke(["init","--client","generic","--write"],2).stderr,/Experimental/);
  assert.deepEqual(fs.readdirSync(root), []);
  process.env.JTT_EXPERIMENTAL_INIT = "1";
  process.env.JTT_STATS_DIR = root;
  process.env.JTT_NO_STATS = "0";
  console.log = () => {};
  const write = ["--client","generic","--write"];
  const md = "AGENTS.md", config = "jtt-mcp.json";
  const read = file => fs.readFileSync(file,"utf8");
  for (const file of [config,md,".jtt-init.json"]) {
    if (process.platform === "win32") break;
    fs.symlinkSync("absent",file);
    assert.throws(() => init(write),/regular/);
    fs.unlinkSync(file);
  }
  for (const bad of ['{"x":1,}', '{/* comment */}']) {
    fs.writeFileSync(config,bad);
    assert.throws(() => init(write),/Invalid JSON/);
    assert.equal(read(config),bad);
  }
  fs.unlinkSync(config);
  fs.writeFileSync(md,"");
  fs.truncateSync(md,16*1024*1024+1);
  assert.throws(() => init(write),/oversized/);
  assert(!fs.existsSync(config));
  fs.unlinkSync(md);
  if (process.platform !== "win32") {
    fs.mkdirSync(".cursor",0o555);
    const access = fs.accessSync;
    try {
      if (process.getuid() === 0) fs.accessSync = (dir,mode) => {
        if (dir === ".cursor") throw Error("EACCES");
        access(dir,mode);
      };
      assert.throws(() => init(["--client","all","--write"]),/EACCES/);
    } finally { fs.accessSync = access; }
    assert(!fs.existsSync("jtt-codex.toml"));
    fs.chmodSync(".cursor",0o700);
    fs.rmdirSync(".cursor");
  }
  fs.writeFileSync(config,"{}");
  console.log = msg => {
    if (msg !== "Backup") return;
    assert.throws(() => init(write),/EEXIST/);
    fs.writeFileSync(config,'{"user":true}');
  };
  assert.throws(() => init(write),/changed/);
  assert.equal(read(config),'{"user":true}');
  console.log = () => {};
  invoke(["init",...write]);
  const block = read(md);
  for (const edited of [block.replace("For large","My edit"),"example\n"+block,block+"<!-- jtt:end -->"]) {
    fs.writeFileSync(md,edited);
    assert.throws(() => init([...write,"--uninstall"]),/conflicting/);
    assert.equal(read(md),edited);
    assert(read(config).includes("ja-token-trim"));
  }
  fs.writeFileSync(md,block);
  const ansi = "\x1b[31mERROR\x1b[0m\r\n";
  const child = invoke(["run","--stats","--capture","--",process.execPath,"-e",
    'require("fs").writeSync(1,'+JSON.stringify(ansi)+');require("fs").writeSync(2,"private");process.exitCode=7'],7);
  assert.equal(child.stdout,ansi);
  assert.match(child.stderr,/private.*bytes stdout/);
  invoke(["init","--uninstall","--write"]);
  assert.equal(JSON.parse(invoke(["stats","--json"]).stdout).categories.run.count,2);
  assert(!read("stats.jsonl").includes("private"));
  assert.equal(read(config),'{"user":true}');
} finally {
  process.chdir(cwd);
  console.log = log;
  fs.rmSync(root,{recursive:true,force:true});
}

const http = "npm http fetch GET 503 https://example.org/pkg";
const build = Array.from({length:30},(_,i) => "npm http fetch GET 200 /pkg"+i).join("\r\n")+"\r\n"+http;
for (const formatter of [undefined,"build"]) assert(crush(build,{formatter}).text.includes(http));

let seed = 0x13da6c21;
const pick = xs => xs[((seed = (Math.imul(seed,1664525)+1013904223)>>>0) >>> 8) % xs.length];
const diagnostics = ["ok 2 - expected green got red","✓ permission denied","✓ ECONNRESET",
  "ok 3 - check\n  ---\n  duration_ms: ERROR missing\n  ...","test.py::ok PASSED unexpected output",
  "test assertion mismatch ... ok","--- PASS: ENOTFOUND (0.2s)","✓ Tests: 1 error","✓ test result: ok. 1 ignored",
  "✓ \x1b[31merror\x1b[0m","✓ npm ERR! exit","✓ "+"x".repeat(70000)];
for (let i=0;i<1200;i++) {
  const body = pick(["担当者から説明していただけますか？","担当者にご確認お願いします。",
    "責任者に承認していただけますか？","承認しない限り実行禁止","失敗した場合のみ再試行"]);
  const line = pick(["大変恐縮ですが、","大変お手数ですが、","ご多忙のところ大変恐れ入りますが、"])+body;
  const quoted = pick(["「"+line+"」","『"+line+"』",'"'+line+'"']);
  const out = compress(line+"\n"+quoted,pick(["light","balanced","max"]),{preset:pick([undefined,"email","coding","chat"])});
  assert(out.includes(body) && out.includes(quoted),out);
  const nl = pick(["\n","\r\n"]);
  const error = diagnostics[i%diagnostics.length].replaceAll("\n",nl);
  const pass = pick(["test read ... ok","--- PASS: TestRead (0.1s)","ok 1 - read","✓ saves item"])+nl;
  const input = pass.repeat(i%30+12)+error+nl+pass.repeat(10);
  const result = crush(input,{formatter:"tests"});
  assert(result.text.includes(error),error.slice(0,60));
  assert(result.text.length<=input.length);
  assert.equal(retrieve(result.id),input);
}
console.log("R13 adversarial checks passed, 1200 fuzz iterations");
