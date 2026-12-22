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
  assert.throws(() => crush("invalid",{kind:"json"}));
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
  assert.equal(child.status,0);
  assert.equal(child.stdout,crush(input).text);
  assert(child.stderr.includes("id="+crush(input).id));
  assert(child.stderr.includes(input.length+" -> "+child.stdout.length+" chars"));
});

function checkMcpPreview(actual, expected) {
  assert.match(actual.id, /^[A-Za-z0-9_-]{16}$/);
  assert.notEqual(actual.id, expected.id);
  assert.deepEqual(actual, {...expected, id:actual.id, text:expected.text.replaceAll(expected.id,actual.id)});
}

test("MCP retrieves only with a live session id", {timeout:10000}, async t => {
  const text = sample("build.txt");
  const { PassThrough } = require("node:stream");
  const input = new PassThrough(), output = new PassThrough();
  const serving = require("../mcp/server")(input, output);
  t.after(() => output.end());
  const lines = require("node:readline").createInterface({input:output})[Symbol.asyncIterator]();
  let seq = 0;
  async function call(name,args) {
    input.write(JSON.stringify({id:++seq,method:name ? "tools/call" : "initialize",
      params:name ? {name,arguments:args} : {}})+"\n");
    const reply = JSON.parse((await lines.next()).value);
    assert.equal(reply.id,seq);
    return reply.error?.code ?? reply.result.content?.[0].text;
  }
  const preview = JSON.parse(await call("crush_context",{text}));
  checkMcpPreview(preview,crush(text));
  const {id} = preview;
  assert.equal(await call("retrieve_original",{id,range:null}),-32602);
  assert.equal(await call("crush_context",{text:7}),-32602);
  for (const guess of ["missing",crush(text).id]) assert.equal(await call("retrieve_original",{id:guess}),-32602);
  assert.equal(await call("retrieve_original",{id,range:{start:1,end:2}}),text.split("\n").slice(0,2).join("\n"));
  assert.equal(await call("retrieve_original",{id}),text);
  assert.equal(await call("estimate_tokens",{text:"hello"}),"1");
  const file = JSON.parse(await call("read_compressed_file",{path:"package.json"}));
  assert.equal(await call("retrieve_original",{id:file.id}),fs.readFileSync("package.json","utf8"));
  await call();
  assert.notEqual(JSON.parse(await call("crush_context",{text})).id,id);
  for (const old of [id,file.id]) assert.equal(await call("retrieve_original",{id:old}),-32602);
  input.end();
  await serving;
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
  checkMcpPreview(JSON.parse(JSON.parse(response.stdout).result.content[0].text),crush(text,{maxChars:80}));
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
    const lock = path.join(dir,".jtt-lock");
    fs.mkdirSync(lock);
    assert.notEqual(cli("retrieve",id).status,0);
    fs.utimesSync(lock,1,1);
    assert.equal(cli("retrieve",id).stdout,text);
    fs.mkdirSync(lock);
    const live = path.join(lock,String(process.pid));
    fs.writeFileSync(live,"");
    fs.utimesSync(lock,1,1);
    assert.notEqual(cli("--clear-cache").status,0);
    fs.renameSync(live,path.join(lock,"2147483647"));
    fs.utimesSync(lock,1,1);
    assert.equal(cli("retrieve",id).stdout,text);
    fs.writeFileSync(file,"corrupted");
    assert.notEqual(cli("retrieve",id).status,0);
    fs.utimesSync(file,1,1);
    assert.notEqual(cli("retrieve",id).status,0);
    assert(!fs.existsSync(file));
    const other = path.join(dir,"unrelated");
    fs.writeFileSync(other,"keep");
    assert.equal(cli("--crush").status,0);
    assert.notEqual(cli("--clear-cache","--crush").status,0);
    assert(fs.existsSync(file));
    assert.equal(cli("--clear-cache").status,0);
    assert(!fs.existsSync(file));
    fs.symlinkSync(other,file);
    assert.notEqual(cli("--clear-cache").status,0);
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

test("multi-file patches count header-like edits, preserve fences and diagnostics", () => {
  const input = "preamble\n".repeat(90) + "--- a/a\n+++ b/a\n@@ -1,31 +1,31 @@\n" +
    " boilerplate\n".repeat(30) + "--- literal\n+++ literal\n@@ -50 +50,2 @@\n-old\n+new\n+extra\n" +
    "--- a/b\n+++ b/b\n@@ -1,32 +1,32 @@\n" + " unchanged\n".repeat(15) +
    " not ok 3\n \u0060\u0060\u0060\n" + " unchanged\n".repeat(15);
  check(input,"diff","+++ b/a\nchanges +3 -2","--- literal\n+++ literal","@@ -50 +50,2 @@",
    "-old\n+new\n+extra","+++ b/b\nchanges +0 -0"," not ok 3");
  const only = "--- a\n+++ b\n@@ -1,30 +1,30 @@\n" + " unchanged\n".repeat(30);
  check(only,"diff","changes +0 -0","30 lines omitted");
  const tiny = "--- a\n+++ b\n@@ -1 +1 @@\n-a\n+b";
  assert.equal(crush(tiny).text,tiny);
});

test("log templates keep endpoints, distinct failure codes, test and exit lines", () => {
  const lines = Array.from({length:100},(_,i) =>
    "INFO task="+i+" uuid=abcd1234-1234-1234-1234-"+String(i).padStart(12,"0")+" took "+i+".5ms");
  const failures = ["ERROR request 400","ERROR request 401","INFO status=503","INFO status=504",
    "INFO code 72","INFO code 73","✗ checks 8","not ok 9","Process exited with code 2","exit_status=17","exit(9)","return_code: 5"];
  lines.splice(40,0,...failures);
  const out = check(lines.join("\n")+"\n","log",lines[0],lines.at(-1),...failures);
  assert(out.startsWith(lines[0]+"\n") && out.endsWith(lines.at(-1)+"\n"));
  assert(!out.includes(lines[20]));
});

test("JSON distributions distinguish nulls, nested arrays, and diagnostics", () => {
  const data = Array.from({length:50},(_,i) => ({
    id:i, status:i%2 ? "ready" : "pending", flag:i%2 ? null : true,
    items:[null,[1,2]], error:i===23 ? "broken" : null
  }));
  const out = check(JSON.stringify(data),"json",'"status" "pending"=25 "ready"=25',
    '"flag" true=25 null=25','"id":23','"error":"broken"','"items":[null,[1,2]]');
  assert(!out.includes('"items" ['));
  const nested = "[".repeat(55)+'{"error":"bad"}'+"]".repeat(55);
  assert(crush(nested).text.includes('"error":"bad"'));
  const escaped = JSON.stringify(data).replace('"broken"', '"\\u0062roken"');
  check(escaped,"json","\\u0062roken");
});

test("long output keeps ends and failures, binary and tiny data pass through", () => {
  const lines = Array.from({length:140},(_,i) => "step "+i+" complete");
  check(lines.join("\n"),"prose","116 lines omitted",lines[0],lines.at(-1));
  lines.splice(70,0,"exit code: 9","FAIL suite","ERROR middle");
  check(lines.join("\n"),"prose","exit code: 9","FAIL suite","ERROR middle");
  for (const input of ["", "x", lines.join("\0\n")]) {
    assert.equal(crush(input).text,input);
  }
  for (const kind of ["files","grep"]) {
    const rows = lines.map((_,i) => kind==="files" ? "dir/item"+i+".js" : "a.js:"+i+":foo");
    rows[42] += "FAIL";
    check(rows.join("\n"),kind,rows[0],rows[1],rows[42],rows.at(-1));
  }
});

test("budget counts original lines and flags diagnostics that cannot fit", () => {
  const input = "head\n"+"INFO worker 1\n".repeat(120)+"tail";
  const result = crush(input,{maxChars:60});
  assert.equal(result.text,"head\n[... 120 lines omitted, id="+result.id+"]\ntail");
  for (const maxChars of [48,60,90]) {
    const text = input+"\nERROR "+"😀".repeat(100)+"\nexit code 8";
    const out = crush(text,{maxChars});
    assert(out.text.length <= maxChars);
    assert(out.text.includes("diagnostics omitted, id="+out.id+"]"));
    assert(!/[\uD800-\uDFFF]/u.test(out.text));
    assert.equal(retrieve(out.id),text);
  }
});

test("nested error payloads and tight-budget failures take priority", () => {
  const payload = JSON.stringify({details:"x".repeat(300),codes:Array.from({length:20},(_,i)=>i)});
  check('{"error":'+payload+',"data":['+"1,".repeat(100)+'1]}',"json",payload);
  const log = "WARN low\n".repeat(30)+"ERROR high\nINFO end";
  assert(crush(log,{maxChars:60}).text.includes("ERROR high"));
  assert(crush("INFO start\n".repeat(30)+"ERROR 1",{maxChars:48}).text.includes("ERROR 1"));
});

test("scalar JSON, nested arrays and binary-only patches", () => {
  for (const text of ["null", "true", "-1.2e3", JSON.stringify("ご確認ください。".repeat(100))]) {
    const result = crush(text);
    assert.equal(result.kind, "json");
    assert.deepEqual(result, crush(text, {kind:"json"}));
    assert.equal(retrieve(result.id), text);
  }
  const rows = Array.from({length:60}, (_,i) => [i, i === 32 ? "ERROR rare" : "value".repeat(10)]);
  check(JSON.stringify(rows), "json", "ERROR rare");
  for (const marker of ["Binary files a/p and b/p differ", "GIT binary patch"]) {
    const patch = "diff --git a/p b/p\r\n" + marker + "\r\n";
    assert.equal(crush(patch).kind, "diff");
    assert.equal(crush(patch).text, patch);
  }
});

test("diagnostics survive grouping and minimum budgets", () => {
  const log = Array.from({length:80}, (_,i) => "INFO job \x1b[31mERR\x1b[0m " + i);
  const text = log.join("\n");
  assert.equal(crush(text).text, text);
  const repeated = "WARN abc\nERROR bad\n".repeat(50);
  for (const maxChars of [48, 49, 64, Number.MAX_SAFE_INTEGER]) {
    const result = crush(repeated, {maxChars});
    assert(result.text.includes("ERROR bad"));
    assert(result.text.length <= maxChars);
    assert.equal(retrieve(result.id), repeated);
  }
  const paths = Array.from({length:40}, (_,i) => "C:\\a:12:part"+i+".js:42:match");
  assert.equal(crush(paths.join("\n")).text, paths.join("\n"));
  const grep = paths.map((_,i) => "C:\\a:b.js:"+i+":"+(i===20 ? "ERROR here" : "match"));
  check(grep.join("\n"), "grep", grep[20]);
});

test("fictional tool previews retain diagnostics, failing names and literal locations", () => {
  const {missing} = require("../benchmark/crush-realistic-run");
  const samples = require("../benchmark/crush-realistic");
  for (const [name,input] of Object.entries(samples)) {
    const result = crush(input);
    assert.deepEqual(missing(input,result.text),[],name);
    assert.equal(retrieve(result.id),input);
  }
  assert.deepEqual(missing("✕ reload\nError: bad\na.js:12","a.js:123"),["✕ reload","Error: bad","a.js:12"]);
});

test("code and prose consolidate omission counts without merging diagnostics", () => {
  const source = sample("source.js").replace("  const limit", "  // 詳細.ts:32:1\n  const limit");
  check(source,"code","詳細.ts:32:1","body lines omitted");
  assert.equal((crush(source).text.match(/body lines omitted/g)||[]).length,1);
  const paragraph = "Confirm the updated schedule with everyone on the project.";
  const notes = [paragraph,"keep this",paragraph,"WARN pending",paragraph,"WARN pending"].join("\n\n");
  check(notes,"prose","2 duplicate paragraphs omitted","keep this","WARN pending\n\nWARN pending");
});

test("locations survive grouped matches, log counters and omitted stack frames", () => {
  const matches = Array.from({length:30},(_,i) => "view.ts:"+i+":17:  const title = translate(key, locale);");
  check(matches.join("\n"),"grep","view.ts:14:17",matches[1],matches.at(-1));
  check(sample("build.txt")+"\nINFO see view.ts:71\nINFO see view.ts:72","log",
    "view.ts:71","view.ts:72","src/check.ts:105:5");
  const trace = sample("stack.txt");
  check(trace,"stack",...trace.match(/\/app\/jobs.js:\d+:\d+/g));
});

test("JSON cache boundaries and parse ordering in an isolated process", () => {
  function checkBoundaries() {
    const assert = require("node:assert/strict");
    const { crush, retrieve } = require("ja-token-trim/crush");
    const limit = 26214400;
    const exact = '"' + "a".repeat(limit - 2) + '"';
    const over = '"b' + exact.slice(1);
    for (const options of [undefined, {kind:"json"}]) {
      const result = crush(exact, options);
      assert.equal(result.kind, "json");
      assert.ok(retrieve(result.id) === exact);
    }

    const parse = JSON.parse;
    let calls = 0;
    JSON.parse = (...args) => {
      calls++;
      return parse(...args);
    };
    for (const options of [undefined, {kind:"json"}]) {
      assert.throws(() => crush(over, options), {
        name:"RangeError", message:"Original exceeds 50 MiB UTF-16 cache capacity"
      });
    }
    assert.throws(() => crush(over, {maxChars:1}), /maxChars/);
    JSON.parse = parse;
    assert.equal(calls, 0);

    const bad = '{"missing":';
    const id = require("node:crypto").createHash("sha256")
      .update(bad, "utf16le").digest("hex").slice(0, 16);
    assert.throws(() => crush(bad, {kind:"json"}), SyntaxError);
    assert.equal(retrieve(id), undefined);
  }
  const child = require("node:child_process").spawnSync(process.execPath,
    ["-e", "(" + checkBoundaries.toString() + ")()"], {stdio:"inherit", cwd:path.join(__dirname,"..")});
  assert.ifError(child.error);
  assert.equal(child.status, 0);
});

test("plain shortened previews give one next step per successful result", () => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"private & cache "));
  const key = "JA_TOKEN_TRIM_CACHE_DIR", previous = process.env[key];
  const input = sample("api.json");
  const cli = (...args) => run("../bin/cli",input,"--crush","--max-chars","48",...args);
  const hint = /jtt retrieve|stdin was not saved|Read the source file/;
  try {
    delete process.env[key];
    let seed = 0xdec22226;
    const random = () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 2**32;
    for (let i = 0; i < 24; i++) {
      const groups = [["--stats"], ["--stats"], ["--json"], ["--audit"],
        ["--budget=100"], ["--cache-dir",dir], ["--level=max"]]
        .filter(() => random() < 0.5);
      const args = [];
      while (groups.length) args.push(...groups.splice(Math.floor(random()*groups.length),1)[0]);
      const result = run("../bin/cli",input,"--crush","--max-chars","256",...args);
      assert.equal(result.status,0,result.stderr);
      const expected = args.includes("--stats") &&
        !args.some(a => ["--json","--audit","--budget=100"].includes(a));
      assert.equal((result.stderr.match(new RegExp(hint,"g")) || []).length, Number(expected),args.join(" "));
      assert(!result.stderr.includes(dir));
      if (args.includes("--json")) JSON.parse(result.stdout);
    }
    const plain = cli("--stats");
    assert.equal(plain.stdout,"fa[... diagnostics omitted, id=61c3a9955801be25]");
    assert.equal(plain.stdout,cli().stdout);
    assert.equal(plain.stderr.match(/stdin was not saved/g).length,1);
    assert.equal(cli("--stats","--json").stdout,cli("--json").stdout);
    for (const result of [cli(), cli("--stats","--json"), cli("--stats","--audit"),
      run("../bin/cli","short","--crush","--stats")]) assert.doesNotMatch(result.stderr,hint);
    const originals = [input,"INFO sample\r\n".repeat(100)+"終"];
    const files = originals.map((text,i) => {
      const file = path.join(dir,"input "+i);
      fs.writeFileSync(file,text);
      return file;
    });
    assert.equal(cli("--stats",...files).stderr.match(/Read the source file/g).length,2);
    const failed = cli("--stats","--cache-dir",files[0]);
    assert.notEqual(failed.status,0);
    assert.doesNotMatch(failed.stderr,hint);
    const counter = path.join(dir,"counter.cjs");
    fs.writeFileSync(counter,"module.exports = text => text.length === 48 ? 2 : 1");
    const guarded = cli("--stats","--tokenizer",counter,"--token-guard");
    assert.equal(guarded.stdout,input);
    assert.doesNotMatch(guarded.stderr,hint);
    process.env[key] = path.join(dir,"missing");
    const batch = cli("--stats","--cache-dir",dir,...files);
    assert.equal(batch.status,0,batch.stderr);
    const reports = batch.stderr.split("\n").filter(line => line.includes("jtt retrieve"));
    assert.equal(batch.stderr.match(/jtt retrieve/g).length,2);
    originals.forEach((text,i) => {
      const id = crush(text).id;
      assert(reports[i].includes(files[i]));
      assert(reports[i].endsWith("(id="+id+") jtt retrieve "+id+" --cache-dir DIR (DIR is the same private directory)"));
      assert.equal(run("../bin/cli","","retrieve",id,"--cache-dir",dir).stdout,text);
    });
    process.env[key] = dir;
    const inherited = cli("--stats");
    assert.equal(inherited.stdout,plain.stdout);
    assert(inherited.stderr.includes("jtt retrieve "+crush(input).id+" (in the same environment)"));
    assert(!inherited.stderr.includes(dir));
    assert.equal(run("../bin/cli","","retrieve",crush(input).id).stdout,input);
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
