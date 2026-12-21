"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { crush, retrieve } = require("../src/crush");
const { commandFormat } = require("../src/formatters");
const rows = (fn,n=30) => Array.from({length:n},(_,i) => fn(i)).join("\n");
function check(command,input,...parts) {
  const formatter = commandFormat(command.split(" "));
  assert(formatter);
  const result = crush(input,{formatter});
  assert.deepEqual(crush(input,{formatter}),result);
  assert.equal(retrieve(result.id),input);
  assert(result.text.length <= input.length);
  for (const part of parts) assert(result.text.includes(part),part+" missing in "+result.text);
  return result.text;
}
test("diff and show keep edits and binary sizes",() => {
  const input = "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,31 +1,31 @@\n"+
    rows(i => " context "+i)+"\n-old\n+new\ndiff --git a/b b/b\nGIT binary patch\nliteral 300\n"+
    "zabcdef0123456789\n".repeat(20);
  for (const sub of ["diff","show"]) check("git "+sub,input,"a/f b/f","@@ -1,31 +1,31 @@","-old\n+new","a/b b/b","literal 300","20 binary lines omitted");
});
test("status groups porcelain XY states and long sections",() => {
  check("git status --porcelain",rows(i => " M file "+i)+"\nM  staged\n?? new","[ M]","[M ]","[??]","file 29","staged","new");
  check("git status","On branch main\nChanges to be committed:\n"+rows(i => "\tmodified:   src/"+i),
    "Changes to be committed:\nmodified:","src/29");
});
test("log preserves important bodies and one-line subjects",() => {
  const entry = "commit abcdef123456\nAuthor: Developer <dev@example.org>\nDate:   today\n\n    change subject\n\n    ";
  check("git log",entry+"details here\n"+entry+"IMPORTANT: migration\n"+entry.replace("Author:","Merge: a b\nAuthor:")+"merged details",
    "abcdef123456 change subject","metadata/body lines omitted","IMPORTANT: migration","merged details");
  const short = rows(i => "abcdef0 subject "+i);
  assert.equal(check("git log --oneline",short),short);
});
test("test passes aggregate without touching failures or summary",() => {
  for (const [cmd,pass] of [["npx jest","✓ saves item"],["vitest","✔ loads item"],["pytest","test.py::test_read PASSED"],["node --test","ok 1 - saves item"],["cargo test","test saves ... ok"]]) {
    const fail = "FAIL reads item\nExpected: 7\nActual: 0\nCause: offline\n    at test.js:3:9\nTests: 1 failed, 30 passed";
    const input = rows(() => pass)+"\n"+fail;
    check(cmd,input,"PASS 30","30 lines omitted",fail);
    assert(crush(input).text.includes(fail));
  }
  check("vitest",rows(i => " ✓ tests/"+i+".js (5 tests) 12ms"),"PASS 150","tests/29.js (5)");
  check("pytest",".".repeat(100)+" [100%]\n100 passed in 1s","PASS 100","100 passed in 1s");
  check("jest",rows(i => "PASS src/"+i+".test.js"),"PASS 30 suites","src/29.test.js");
  check("node --test","TAP version 13\n"+rows(i => "# Subtest: check\nok "+(i+1)+" - check\n  ---\n  duration_ms: 1\n  ...")+"\n# pass 30","PASS 30","150 lines omitted","# pass 30");
});
test("tsc groups identical diagnostics with continuations",() => {
  const input = rows(() => "lib/app.ts(7,3): error TS2322: bad type\n  nested reason")+"\nother.ts:1:2 - warning TS1234: note";
  check("tsc",input,"lib/app.ts:7:3 error TS2322: bad type","nested reason","x30","other.ts:1:2 warning TS1234: note");
  assert(crush(input).text.includes("29 duplicates omitted"));
});
test("eslint stylish and unix group severity and rule",() => {
  for (const input of [
    "/app/src.js\n"+rows(i => "  "+i+":4  error    unused name  no-unused-vars")+"\n  33:1  warning  bad  no-console\n✖ 31 problems",
    rows(i => "/app/src.js:"+i+":4: unused name [Error/no-unused-vars]")+"\n/app/src.js:33:1: bad [Warning/no-console]"
  ]) check("eslint",input,"/app/src.js","29:4 unused name","no-unused-vars","33:1 bad","no-console","30 errors, 1 warnings");
});
test("search caps each file, retaining diagnostics and last matches",() => {
  check("grep -n",rows(i => i+":another matching line"),"29:another matching line","10 matches omitted");
  const input = rows(i => "src/app.ts:"+i+":"+(i===25?"warning 503":"needle"))+"\nb:3:more";
  for (const cmd of ["rg -n","grep -n"]) {
    const out = check(cmd,input,"src/app.ts","25:warning 503","29:needle","9 matches omitted","b\n3:more");
    assert.equal(out.split("src/app.ts").length,2);
  }
});
test("unknown commands and tiny formats fall back",() => {
  assert.equal(commandFormat(["unknown"]),undefined);
  for (const cmd of ["git diff","git status","git log","jest","tsc","eslint","rg"]) assert.equal(check(cmd,"?"),"?");
  assert.equal(check("jest","✓ ok"),"✓ ok");
});

test("run selects grep even below the omission cap", {skip:process.platform === "win32"}, () => {
  const run = require("./run-script");
  const result = run("../bin/cli","hit\n".repeat(10),"run","--","grep","-nH","hit");
  assert.equal(result.status,0);
  assert.match(result.stdout,/^.+\n1:hit\n2:hit/);
  assert(!result.stdout.includes("id="));
});

test("Cargo and verbose Go preserve failure context, timings and numbered paths", () => {
  for (const [cmd,pass,fail] of [
    ["cargo test","test module::read ... ok","test read2 ... ok\ntest write ... FAILED\nthread panicked at src/lib.rs:42:9\nleft: 5\nright: 8\ntest result: FAILED. 30 passed"],
    ["go test -v ./...","=== RUN   TestRead\n--- PASS: TestRead (0.03s)","=== RUN   TestWrite\n    write_test.go:87: expected 9 got 3\n--- FAIL: TestWrite (0.01s)\nFAIL example.org/pkg 0.43s"]
  ]) {
    const input = rows(() => pass)+"\n"+fail;
    const out = check(cmd,input,cmd.startsWith("go") ? "PASS 30" : "PASS 31","30 lines omitted",fail);
    assert.equal(crush(input).text,out);
    if (cmd.startsWith("go")) assert.equal(out.match(/0\.03s/g).length,30);
  }
  check("go test -v",rows(i => "--- PASS: TestRead"+i+" (0.08s)"),"PASS 30","TestRead23 0.08s");
  check("go test ./...",rows(i => "ok  example.org/app/pkg"+i+"  1.2s"),"PASS 30 suites","pkg29  1.2s");
});
test("package managers and bundlers count repeats and keep diagnostics and totals", () => {
  const end = "npm WARN deprecated lib@3\nerror in src/app.js:7\nadded 123 packages in 4s";
  for (const cmd of ["npm ci","npm install","npm run build","pnpm install","pnpm build","yarn","yarn build","webpack","npx vite build","next build"]) {
    check(cmd,rows(() => "transforming...")+"\n"+end,"29 repeated progress lines omitted",end);
  }
  const changing = rows(i => "Progress: resolved "+i+", reused 7, downloaded 2");
  assert.equal(check("pnpm install",changing,"  23, reused 7", "  29, reused 7"),crush(changing).text);
});
test("find groups directories without sampling basenames or splitting diagnostics", () => {
  for (const cmd of ["find .","rg --files"]) {
    const input = rows(i => "./src/components/view "+i+".js")+"\nfind: ./private/x: Permission denied";
    const out = check(cmd,input,"./src/components/\n  view 0.js","find: ./private/x: Permission denied");
    for (let i=0;i<30;i++) assert(out.includes("view "+i+".js"));
  }
});
test("show retains commit header and significant context, default log keeps dates and paths", () => {
  const head = "commit abcdef123456\nAuthor: Dev <dev@example.org>\nDate:   Mon Nov 2 12:34:56 2026 +0000\n\n    update\n\n    src/lib.rs version 12\n";
  const diff = "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,33 +1,33 @@\n limit 42\n src/a.js\n"+rows(() => " unchanged context")+"\n-old\n+new";
  check("git show",head+diff,head," limit 42"," src/a.js","lines omitted","-old\n+new");
  check("git log",head+"    ordinary details ".repeat(10),"abcdef123456 update","2026 +0000","src/lib.rs version 12","metadata/body lines omitted");
});

test("CRLF preserves fenced Japanese, formatted paths and cached originals", () => {
  const { compress } = require("../src/compress");
  const crlf = text => text.replaceAll("\n", "\r\n");
  const request = "ご確認ください。\n~~~\nご確認ください。\n~~~\n";
  assert.equal(compress(crlf(request)), crlf("確認して。\n~~~\nご確認ください。\n~~~\n"));
  for (const [exe, input] of [
    ["git.exe status", rows(i => " M file "+i)],
    ["tsc.cmd", rows(i => "C:\\work\\long-name.ts("+i+",2): error TS1234: issue "+i)]
  ]) {
    const lf = check(exe, input);
    assert(lf.length < input.length);
    assert.equal(check(exe, crlf(input)), crlf(lf));
  }
  const unknown = "unknown\r\noutput\r\n";
  assert.equal(check("git status", unknown), unknown);
});
