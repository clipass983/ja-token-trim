"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { compress, estimateTokens } = require("../src/compress");
const { crush, retrieve } = require("../src/crush");
const { commandFormat } = require("../src/formatters");

const read = file => fs.readFileSync(path.join(__dirname,file),"utf8");
const rows = (n, fn) => Array.from({length:n},(_,i) => fn(i)).join("\n");
const letters = i => String.fromCharCode(97+Math.floor(i/676),97+Math.floor(i/26)%26,97+i%26);
const tool = (cmd,input,...keep) => ({input,keep,options:cmd ? {formatter:commandFormat(cmd.split(" "))} : {}});
const jp = (input,...keep) => ({input,keep});
const short = jp(require("./samples.json")[0].text,"React","setCount(count + 1)");
const spec = jp(read("realistic/product-spec.txt"),"「棚の輪」","v1.3","2026-12-11");
const guide = jp(`# AGENTS.md / CLAUDE.md
## 作業手順
まず最初に、対象の仕様と既存のテストを確認してください。変更は src/ と test/ の範囲に限定してください。
公開 API を変更する必要がある場合は、実装に着手する前に必ず相談してください。
## 検証
Node.js 18 以上で npm test を実行してください。失敗した場合は、該当ファイルと行番号、期待値と実際の値を報告してください。
ネットワーク接続を必要とするテストは実行しないでください。
## 提出
変更の理由、検証結果、未確認の項目について、それぞれ簡潔に説明していただけますでしょうか。
.env は読み込まないでください。コミットと公開は禁止です。`,"src/","test/","18","npm test","実行しないで",".env","禁止");
const cargo = tool("cargo test",rows(4000,i => "test parser::accepts_"+letters(i)+" ... ok")+
  "\ntest parser::limit ... FAILED\nthread panicked at src/lib.rs:83:7\nleft: 42\nright: 41\ntest result: FAILED. 4000 passed",
  "parser::limit","src/lib.rs:83:7","left: 42","right: 41","4000 passed");
const go = tool("go test -v",rows(2000,i => "=== RUN   TestRead"+letters(i)+"\n--- PASS: TestRead"+letters(i)+" (0.01s)")+
  "\n--- FAIL: TestWrite (0.03s)\n    io_test.go:91: got 5 want 6\nFAIL example/pkg 20.03s",
  "TestWrite","io_test.go:91","got 5 want 6","example/pkg 20.03s");
const build = tool("pnpm build",rows(100,i => "transforming...\n".repeat(25)+"dist/chunk-"+i+".js  12 kB")+
  "\nwarning src/ui.ts:28 large chunk\nerror src/app.ts:42 missing export\nbuilt 100 chunks in 8s",
  "dist/chunk-53.js","warning src/ui.ts:28","error src/app.ts:42","100 chunks in 8s");
const ts = tool("tsc",rows(2000,i => "src/view"+i%100+".ts:12:4 - error TS2322: Type 'string' is not assignable to type 'number'."),
  "src/view99.ts","12:4","TS2322","'number'");
const search = tool("rg -n",rows(3000,i => "src/view"+Math.floor(i/100)+".ts:"+(i+1)+":return lookup(record.key);")+
  "\nsrc/view29.ts:3001:warning missing key","src/view0.ts","src/view29.ts","3001:warning missing key");
const sample = name => read("crush-samples/"+name);
const diff = tool("git diff",sample("change.patch"),"@@ -1,41","-timeout=4","+timeout=9");
const json = tool(null,sample("api.json"),"TKT-5100","TKT-5154","TKT-5219","results");
const source = tool(null,sample("source.js"),"parseRecord39","missing name","./utils.js");
const fixtures = [
  ["short","realistic",[short]],["spec","realistic",[spec],[30,40]],["guide","realistic",[guide]],
  ...Object.entries({cargo,go,build,ts,search,diff,json,source}).map(([name,item]) =>
    [name,"synthetic",[item],["cargo","go","build","ts"].includes(name) ? [70,95] : null]),
  ["session","synthetic",[guide,search,{...source,range:{start:2,end:8}},diff,ts,build]]
];

function preview(step,input=step.input) {
  if (!step.options) return compress(input,"balanced");
  const result = crush(input,step.options);
  return result.text;
}
const pct = (a,b) => 100*(1-b/a);
async function main() {
  let count, installed;
  try { installed = require.resolve("js-tiktoken"); }
  catch { console.log("js-tiktoken absent; measured tokens unavailable"); }
  if (installed)
    count = await require("../src/tokenizer").loadCounter("o200k_base");
  console.log("fixture type chars(in>out) char% est% o200k_base% checks stable median_ms netChars% target(chars)");
  for (const [name,type,steps,target] of fixtures) {
    const run = () => steps.map(s => preview(s));
    const outputs = run(), times = [];
    for (let i=0;i<5;i++) {
      const start = performance.now();
      run();
      times.push(performance.now()-start);
    }
    let hits=0,total=0,stable=0,extra=0;
    for (const [i,s] of steps.entries()) {
      const out = outputs[i];
      assert(out.length <= s.input.length);
      if (s.options) {
        const {id} = crush(s.input,s.options);
        assert.equal(retrieve(id),s.input);
        if (s.range) extra += retrieve(id,s.range).length;
      }
      stable += preview(s,out) === out;
      for (const key of s.keep) {
        assert(s.input.includes(key),key);
        total++;
        if (out.includes(key)) hits++;
        else { console.error(name,"missing",key); process.exitCode=1; }
      }
    }
    const inputs = steps.map(s => s.input);
    const sum = (items,fn) => items.reduce((n,s) => n+fn(s),0);
    const a=sum(inputs,s=>s.length), b=sum(outputs,s=>s.length), rate=pct(a,b);
    const tokens = async items => (await Promise.all(items.map(count))).reduce((a,b)=>a+b,0);
    console.log(name,type,a+">"+b,rate.toFixed(1),pct(sum(inputs,estimateTokens),sum(outputs,estimateTokens)).toFixed(1),
      count ? pct(await tokens(inputs),await tokens(outputs)).toFixed(1) : "n/a",
      hits+"/"+total,stable+"/"+steps.length,times.sort((a,b)=>a-b)[2].toFixed(2),pct(a,b+extra).toFixed(1),
      target ? target.join("-")+"% "+(rate<target[0]?"below":rate>target[1]?"above":"within") : "-");
  }
  console.log("Process peak RSS (KiB)",process.resourceUsage().maxRSS);
}
main().catch(e => { console.error(e); process.exitCode=1; });
