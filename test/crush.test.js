"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const run = require("./run-script");
const fs = require("node:fs");
const path = require("node:path");
const { crush, retrieve } = require("ja-token-trim/crush");
const sample = name => fs.readFileSync(path.join(__dirname,"../benchmark/crush-samples",name),"utf8");

function check(input, kind, ...kept) {
  const result = crush(input);
  assert.equal(result.kind, kind);
  assert.deepEqual(crush(input), result);
  assert.equal(result.originalChars, input.length);
  assert.equal(result.crushedChars, result.text.length);
  assert(result.truncated && result.text.length < input.length);
  assert(result.text.includes("id=" + result.id + "]"));
  assert.equal(retrieve(result.id),input);
  for (const part of kept) assert(result.text.includes(part),part);
  return result.text;
}

test("nested JSON, raw numbers, uncommon rows and long strings", () => {
  check(sample("api.json"),"json","schema","TKT-5100","TKT-5154","TKT-5219","rows omitted");
  const rows = Array.from({length:40},(_,i) =>
    `{"id":9007199254740993,"ms":${i===13 ? 99999 : "1.00"},"error":null,"name":"${"あ".repeat(450)}"}`);
  check('{"items":['+rows.join(",")+']}','json',"9007199254740993","1.00","99999","string shortened","rows omitted");
  assert.equal(crush('{"invalid":').text,'{"invalid":');
});

test("log timestamps, surrounding lines and stack frames", () => {
  const log = sample("build.txt");
  const lines = log.split("\n");
  const i = lines.findIndex(s => s.includes("ERROR"));
  check(log,"log",lines.slice(i-1,i+2).join("\n"),"stack frames omitted","repeats omitted",
    ...lines.filter(s => s.includes("WARN")));
  check("INFO 作業中\n".repeat(40)+"警告: ID=AX-0042 /tmp/日本.txt\n","log","警告: ID=AX-0042 /tmp/日本.txt");
});

test("file and grep grouping with multiple groups", () => {
  check(sample("files.txt"),"files","component-0/fixtures/result-0.json","component-11/fixtures/result-0.json","lines omitted");
  check(sample("grep.txt"),"grep","src/view0.ts:10:","src/view14.ts:10:","lines omitted");
});

test("conservative code and Markdown table selection", () => {
  check(sample("source.js"),"code",'import { normalize }','export function parseRecord39(record) {','throw new Error("missing name")');
  check(sample("table.md"),"table","| ID | 担当 | 時間 |","| --- | --- | ---: |","9999","rows omitted");
});

test("Japanese and English paragraphs, protected details and no expansion", () => {
  check(sample("notes.txt"),"prose","議題14","prose shortened","duplicate paragraphs");
  check("Please review in order to proceed.\n\n".repeat(40)+"Error: ID=AB-0001 /tmp/a.txt","prose",
    "review to proceed.","Error: ID=AB-0001 /tmp/a.txt");
  for (const input of ["", "ご確認ください。", "[]", "abc"]) {
    const result = crush(input);
    assert.equal(result.text,input);
    assert.equal(result.truncated,false);
    assert.equal(retrieve(result.id), input);
  }
});

test("inclusive ranges, validation, and LRU touch on read", () => {
  const ids = Array.from({length:200},(_,i) => crush(i+"\r\n二\r\n三\r\n四").id);
  assert.equal(retrieve(ids[0],{start:2,end:3}),"二\r\n三");
  crush("new entry");
  assert.equal(retrieve(ids[1]),undefined);
  assert.equal(retrieve(ids[0]),"0\r\n二\r\n三\r\n四");
  assert.throws(() => retrieve(ids[0],{start:0,end:3}));
  assert.throws(() => crush(123));
  assert.throws(() => crush("x",{kind:"json"}));
});

test("CLI crush uses stderr for stats", () => {
  const input = sample("build.txt");
  const child = run("../bin/cli.js",input,"--crush");
  assert.equal(child.stdout.trimEnd(),crush(input).text.trimEnd());
  assert.match(child.stderr,/log .*chars/);
});

test("MCP survives malformed calls and retrieves from the same process", () => {
  const text = sample("build.txt");
  const id = crush(text).id;
  const calls = [
    ["crush_context",{text}],
    ["retrieve_original",{id,range:null}],
    ["crush_context",{text:7}],
    ["retrieve_original",{id:"missing"}],
    ["retrieve_original",{id,range:{start:1,end:2}}],
    ["retrieve_original",{id}],
    ["estimate_tokens",{text:"hello"}],
  ].map(([name,args],i) => JSON.stringify({jsonrpc:"2.0",id:i,method:"tools/call",params:{name,arguments:args}}));
  const replies = run("../mcp/server.js",calls.join("\n")).stdout.trim().split("\n").map(JSON.parse);
  const content = i => replies[i].result.content[0].text;
  assert.deepEqual(JSON.parse(content(0)),crush(text));
  for (const i of [1,2,3]) assert.equal(replies[i].error.code,-32602);
  assert.equal(content(4),text.split("\n").slice(0,2).join("\n"));
  assert.equal(content(5),text);
  assert.equal(content(6),"1");
});

test("all synthetic previews mark omissions with the correct cache id", () => {
  for (const name of fs.readdirSync(path.join(__dirname,"../benchmark/crush-samples"))) {
    const input = sample(name);
    const result = crush(input);
    const markers = result.text.match(/\[\.\.\. [^\]]*\]/g);
    assert(markers && markers.every(m => m.endsWith("id=" + result.id + "]")),name);
    assert.equal(retrieve(result.id),input);
  }
});

test("explicit kind, deep JSON, CRLF and invalid options", () => {
  const input = "[".repeat(100) + "42" + "]".repeat(100);
  check(input,"json","deep subtree omitted");
  const lines = "work done\r\n".repeat(50);
  const result = crush(lines,{kind:"log"});
  assert.match(result.text,/49 repeats omitted/);
  assert.equal(retrieve(result.id),lines);
  assert.throws(() => crush("test",{kind:"unknown"}));
  assert.throws(() => crush("test",{level:"unknown"}));
  assert.throws(() => retrieve(result.id,{start:3,end:2}));
});

test("delimited rows preserve headers, quoted cells, rare states and outliers", () => {
  for (const kind of ["csv","tsv"]) {
    const data = sample("jobs."+kind).replace(/\n/g,"\r\n");
    check(data,kind,data.split("\n")[0],'"batch, east"',"paused","9000");
    const broken = data + '"unfinished';
    assert.equal(crush(broken,{kind}).text,broken);
  }
  const csv = 'name,count\n' + '"a""b,c",2\n'.repeat(30);
  check(csv,"csv",'"a""b,c"');
});

test("patch hunks and stack endpoints survive", () => {
  check(sample("change.patch"),"diff","@@ -1,41","setting 19\n-timeout=4\n+timeout=9\n unchanged option 0");
  check(sample("stack.txt"),"stack","load0 ","load29 ","Caused by:");
  check("Traceback (most recent call last):\n" + Array.from({length:20},(_,i) =>
    '  File "x.py", line '+i+'\n    call()\n').join("")+"ValueError: bad","stack","line 19","ValueError");
  check("java.lang.RuntimeException: no result\n" + "    at com.demo.Job.run(Job.java:9)\n".repeat(25),"stack","RuntimeException");
});

test("mixed trace and colored counters preserve context and originals", () => {
  check(sample("mixed.txt"),"log","upload failed",'{"request":"r-401","status":503}',"retry exhausted","WARN offline");
  const logs = Array.from({length:50},(_,i) => "\x1b[32mINFO\x1b[0m job "+i+"\r\n").join("");
  check(logs+"ERROR bad\r\nINFO job 51","log","range 0..48","job 49\r\nERROR bad\r\nINFO job 51");
  const distinct = "INFO job A\nINFO job B\nINFO job C";
  assert.equal(crush(distinct).text,distinct);
});

test("ambiguous prose, fences, NUL and very long lines pass through", () => {
  for (const text of ["Error handling is hard.\nWarning signs are useful.",
    "First, try this.\nThen, try that.\nFinally, stop.",
    "```json\n"+sample("api.json")+"```", "INFO done\0\n".repeat(100),"x".repeat(1048576)]) {
    assert.equal(crush(text).kind,"prose");
    assert.equal(crush(text).text,text);
  }
});

test("budgets include a complete marker, token estimates and no split surrogate", () => {
  const {estimateTokens} = require("../src/compress");
  for (const text of ["😀".repeat(300),sample("api.json"),sample("build.txt")]) {
    const result = crush(text,{maxChars:81});
    assert(result.text.length <= 81 && result.text.includes("id="+result.id+"]"));
    assert(!/[\uD800-\uDFFF]/u.test(result.text));
    assert.equal(result.originalTokens,estimateTokens(text));
    assert.equal(result.crushedTokens,estimateTokens(result.text));
    assert.equal(retrieve(result.id),text);
  }
  for (const maxChars of [47,NaN,48.5,"100"]) assert.throws(() => crush("a",{maxChars}));
  const text = "INFO ok\n".repeat(30)+"ERROR urgent\n"+"INFO ok\n".repeat(30);
  assert.match(crush(text,{maxChars:80}).text,/ERROR urgent/);
  const response = run("../mcp/server.js",JSON.stringify({id:1,method:"tools/call",
    params:{name:"crush_context",arguments:{text, maxChars:80}}}));
  assert.deepEqual(JSON.parse(JSON.parse(response.stdout).result.content[0].text),crush(text,{maxChars:80}));
});

test("CLI cache round trips across processes, expires and rejects unsafe entries", () => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"jtt-"));
  const text = sample("jobs.csv").trimEnd().replace(/\n/g,"\r\n");
  const cli = (...args) => run("../bin/cli.js",text,...args,"--cache-dir",dir);
  try {
    const result = cli("--crush","--max-chars","80");
    const id = crush(text).id;
    assert.equal(result.stdout,crush(text,{maxChars:80}).text);
    assert.equal(cli("retrieve",id).stdout,text);
    assert.notEqual(cli("retrieve","../"+id).status,0);
    const file = path.join(dir,"jtt-"+id+".utf16");
    fs.writeFileSync(file,"corrupted");
    assert.notEqual(cli("retrieve",id).status,0);
    fs.utimesSync(file,1,1);
    assert.notEqual(cli("retrieve",id).status,0);
    assert(!fs.existsSync(file));
    const other = path.join(dir,"unrelated");
    fs.writeFileSync(other,"keep");
    fs.symlinkSync(other,file);
    assert.notEqual(cli("--crush").status,0);
    assert.equal(fs.readFileSync(other,"utf8"),"keep");
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test("disk limits evict old entries and ignore unrelated files", () => {
  const diskCache = require("../bin/cache");
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"jtt-"));
  const file = id => path.join(dir,"jtt-"+id+".utf16");
  try {
    for (let i=0;i<200;i++) fs.writeFileSync(file(String(i).padStart(16,"0")),"x");
    const id = crush("example").id;
    diskCache(dir,id,"example");
    assert.equal(fs.readdirSync(dir).length,200);
    assert.equal(diskCache(dir,id),"example");
    const large = file("aaaaaaaaaaaaaaaa");
    fs.writeFileSync(large,"");
    fs.truncateSync(large,50*1024*1024);
    const past = new Date(Date.now()-60000);
    fs.utimesSync(large,past,past);
    diskCache(dir,crush("next").id,"next");
    assert(!fs.existsSync(large));
    assert.equal(diskCache(dir,id),"example");
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
