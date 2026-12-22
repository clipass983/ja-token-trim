"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { crush, retrieve } = require("../src/crush");
const { estimateTokens } = require("../src/compress");
const history = require("../bin/history");
const run = require("./run-script");

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(require("node:os").tmpdir(), "r9-")));
const dir = path.join(tmp,"private");
const file = path.join(dir,"stats.jsonl");
const secret = "SECRET_R9";
Object.assign(process.env, { JTT_EXPERIMENTAL_STATS:"1", JTT_STATS_DIR:dir, JTT_NO_STATS:"0", JA_TOKEN_TRIM_CACHE_DIR:"" });
const cli = (input,...args) => run("../bin/cli",input,...args);

function budgets() {
  assert.match(crush("あ".repeat(39),{budget:15}).text,/omitted/);
  assert.match(crush("1".repeat(200000),{budget:30}).text,/omitted/);
  let seed = 0x94b8e271;
  const pick = a => a[(seed = (Math.imul(seed,1664525)+1013904223) >>> 0) % a.length];
  const parts = ["必ず","ERROR","WARN","a.js:1","進捗","😀","99%","", "あ".repeat(39)];
  for (let i=0;i<1500;i++) {
    const text = Array.from({length:pick([1,3,10,100,45])},()=>pick(parts)).join(pick(["\r\n","\n",""]));
    const budget = pick([1,10,15,27,80,200,Number.MAX_SAFE_INTEGER]);
    const maxChars = pick([48,80,201,undefined,Number.MAX_SAFE_INTEGER]);
    try {
      const r = crush(text,{budget,maxChars});
      assert(estimateTokens(r.text)<=budget && r.text.length<=Math.min(maxChars??Infinity,text.length));
      assert.equal(retrieve(r.id),text);
      if (text.length <= (maxChars??Infinity) && estimateTokens(text)<=budget) assert.equal(r.text,text);
      else assert.match(r.text,/omitted/);
    } catch (e) {
      if (e.code !== "BUDGET_TOO_SMALL") throw e;
      assert(estimateTokens(text)>budget || text.length>maxChars);
    }
  }
}

async function stats() {
  fs.mkdirSync(dir);
  const counter = path.join(tmp,secret+".cjs");
  fs.writeFileSync(counter,"module.exports = async s => s.length");
  const input = ("ERROR "+secret+"\n").repeat(200);
  const flags = ["--stats","--tokenizer",counter];
  const capped = cli(input,"--max-chars","64","--budget","70",...flags);
  assert.equal(capped.status,0,capped.stderr);
  assert(capped.stdout.length<=64 && capped.stdout.includes("ERROR"));
  for (const n of [1,80]) {
    const r = cli("", "run","--capture","--budget",String(n),...flags,"--",process.execPath,"-e",
      "require('fs').writeSync(1,process.argv[1]);process.exitCode=17",input);
    assert.equal(r.status,17,r.stderr);
    assert.match(r.stderr,/stdout measured/);
    assert.match(n === 1 ? r.stderr : r.stdout, /overflow: omitted/);
    assert(n===1 ? !r.stdout : r.stdout.length<=80 && r.stdout.includes("ERROR"));
  }
  // A counter failing on remeasurement must not flush the uncapped original.
  fs.writeFileSync(counter,"let n=0; module.exports=s=>s.length>1000 && ++n===2 ? NaN : s.length");
  const failed = cli("", "run","--capture","--budget","80",...flags,"--",process.execPath,"-e",
    "require('fs').writeSync(1,process.argv[1])",input);
  assert.notEqual(failed.status,0);
  assert.equal(failed.stdout,"");
  const events = fs.readFileSync(file,"utf8").trim().split(/\n+/).map(JSON.parse);
  assert.deepEqual(events.map(e=>e.category),["crush","run","run"]);
  assert.equal(events[1].measured.after,0);
  history.record(secret,input,"",1);
  history.record("run",input,"",secret);
  history.record("run",input,"",1,{measured:true,before:secret,after:0});
  const raw = fs.readFileSync(file,"utf8");
  assert(!raw.includes(secret) && !raw.includes(tmp));
  fs.appendFileSync(file,JSON.stringify({...events[0],ms:1e308})+"\n{broken");
  assert.equal((await history.aggregate("all")).total.count,3);
  const link = path.join(tmp,"redirect");
  fs.symlinkSync(dir,link,"junction");
  process.env.JTT_STATS_DIR = link;
  const saved = fs.readFileSync(file,"utf8");
  history.record("run",input,"",1);
  assert.equal(cli("","stats","--reset").status,2);
  assert.equal(fs.readFileSync(file,"utf8"),saved);
  process.env.JTT_STATS_DIR = dir;
  const alias = path.join(tmp,"alias");
  fs.linkSync(file,alias);
  assert.equal(cli("","stats","--reset").status,2);
  fs.unlinkSync(alias);
  const worker = async reset => {
    const code = reset ? 'for(let i=0;i<50;i++) h.display(["--reset"])' :
      'for(let i=0;i<100;i++) h.record("run","abc","a",1)';
    const child = spawn(process.execPath,["-e",'const h=require("./bin/history");'+code],
      {cwd:path.join(__dirname,".."),stdio:["ignore","ignore","inherit"]});
    assert.equal((await once(child,"close"))[0],0);
  };
  await Promise.all([worker(false),worker(false),worker(false)]);
  assert.equal((await history.aggregate("all")).total.count,303);
  await Promise.all([worker(true),worker(false),worker(false)]);
  history.record("run",input,"",1);
  const rows = fs.readFileSync(file,"utf8").trim().split(/\n+/).map(JSON.parse);
  assert(rows.length>=1 && rows.length<=201);
  assert.equal((await history.aggregate("all")).total.count,rows.length);
}
(async()=>{
  budgets();
  await stats();
  console.log("R9 budgets (1500), combined flags and concurrent stats passed");
})().finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
