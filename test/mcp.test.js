"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const execute = require("./run-script");
const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "jtt-"));
const root = path.join(tmp,"project");
const write = (name,text) => fs.writeFileSync(path.join(root,name), text);
const original = "export class Example {\r\n" + "  // needle 日本語\r\n".repeat(10) +
  "}\r\nfunction run(x) {\r\n  return x;\r\n}\r\n";
const denied = [".npmrc","nested/.NPMRC",".aws/credentials","nested/.ENV","ID_RSA.backup","id_ed25519","nested/.aws/config",".env",".env.local","nested/.EnV.PrOd","nested/.GiT/config","id_rsa","cert.pem","test.KEY","id_rsa.pub","credentials.json",".git/config"];
function session(env = {}) {
  const requests = [], checks = [];
  function call(name,args,verify) {
    const id = requests.length + 1;
    requests.push(JSON.stringify({jsonrpc:"2.0", id, method:name ? "tools/call" : "tools/list",
      params:{name,arguments:args}}));
    checks.push(response => {
      assert.equal(response.id,id);
      if (!verify) return assert.equal(response.error?.code,-32602,name);
      assert.ifError(response.error && new Error(name+" #"+id+": "+response.error.message));
      verify(name ? response.result.content[0].text : response.result.tools);
    });
  }
  function oversized() {
    requests.push(" ".repeat(4194305));
    checks.push(response => assert.equal(response.error.code,-32600));
  }
  function run() {
    const previous = {...process.env};
    try {
      Object.assign(process.env,{JTT_WORKSPACE:root,JTT_ALLOW_SENSITIVE:"0",JTT_TOKENIZER:"",...env});
      const result = execute("../mcp/server", requests.join("\n")+"\n");
      assert.equal(result.status,0,result.stderr);
      const replies = result.stdout.trim().split("\n").map(line => JSON.parse(line));
      assert.equal(replies.length,checks.length);
      checks.forEach((check,i) => check(replies[i]));
    } finally { for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key]; Object.assign(process.env, previous); }
  }
  return {call,oversized,run};
}

try {
  fs.mkdirSync(path.join(root,".git"),{recursive:true});
  fs.mkdirSync(path.join(root,"nested",".GiT"),{recursive:true});
  for (const name of denied) fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});
  write("empty","");
  write("invalid",Buffer.from([255,254]));
  write("literal","(a+)+$");
  write("example.js",original);
  write("other.txt","needle\nneedle\n");
  write("binary","needle\0");
  write("big","needle".repeat(180000));
  for (const file of denied) write(file,"needle secret");
  write("../outside","needle outside");
  fs.symlinkSync(tmp,path.join(root,"escape"),"junction");
  fs.symlinkSync(path.join(root,"escape"),path.join(root,"chain"),"junction");
  const links = [];
  if (process.platform !== "win32") {
    for (const [name,target] of Object.entries({internal:"example.js",external:"../outside",broken:"missing"})) {
      fs.symlinkSync(target,path.join(root,name));
      links.push(name);
    }
    for (const name of ["nested\\example.js","%2e%2e%2foutside"]) {
      write(name,"needle secret");
      links.push(name);
    }
  }
  const files = fs.readdirSync(root);
  const {call,oversized,run} = session();
  call(null,{},tools => {
    for (const name of ["read_compressed_file","search_compressed","git_diff_summary","compression_stats",
      "crush_context","retrieve_original","estimate_tokens","compress_japanese_prompt"]) assert(tools.some(t => t.name === name));
  });
  const file = {path:"example.js"};
  const id = require("../src/crush").crush(original).id;
  let preview;
  call("read_compressed_file",file,out => {
    preview = JSON.parse(out);
    assert.notEqual(preview.id,id);
    assert.equal(preview.kind,"outline");
    assert.equal(preview.text,"1: export class Example\n13: function run(x)");
  });
  call("retrieve_original",{id,range:{start:13,end:14}});
  call("compression_stats",file,out => {
    const stats = JSON.parse(out);
    assert.deepEqual(stats.chars,{before:original.length,after:preview.text.length});
    assert.equal(stats.estimatedTokens.after,preview.crushedTokens);
    assert(!stats.measuredTokens);
  });
  for (const glob of ["**", "*"]) call("search_compressed",{pattern:"needle",glob},out => {
    assert.equal(out.split("example.js").length,2);
    assert(out.includes("2:   // needle 日本語"));
    assert.equal(out.split("needle").length,13);
  });
  for (const glob of [path.join(tmp,"*"),"**/*","../*"]) call("search_compressed",{pattern:"needle",glob});
  call("search_compressed",{pattern:"needle",glob:"*.txt"},out => assert.equal(out,'"other.txt"\n1: needle\n2: needle\n'));
  call("search_compressed",{...file,pattern:"needle",maxChars:48},out => assert(out.length <= 48 && out.endsWith("[... truncated]")));
  for (const path of [...denied,...links,"escape/../example.js","escape/./outside/","nested/.GiT/./config/","../outside/.",tmp+"/outside","../outside","x/../example.js",tmp,"escape/outside","chain/outside","..\\outside","%2e%2e/outside","x\0y"]) {
    call("read_compressed_file",{path});
    call("compression_stats",{path});
    call("search_compressed",{path,pattern:"needle"});
  }
  for (const path of ["big","binary","invalid",root,"."]) call("read_compressed_file",{path});
  call("read_compressed_file",{path:path.join(root,"empty")},out=>assert.equal(JSON.parse(out).text,""));
  call("search_compressed",{path:root,pattern:"(a+)+$"},out=>assert.equal(out,'"literal"\n1: (a+)+$\n'));
  call("search_compressed",{pattern:"(a+)+$".repeat(100000)});
  for (const [name,args] of [
    ["read_compressed_file",{path:[],maxChars:48}],
    ["read_compressed_file",{...file,maxChars:65537}],
    ["search_compressed",{pattern:"a",glob:"*".repeat(257)}],
    ["search_compressed",{pattern:"a\nb"}],
    ["git_diff_summary",{text:{}}],
    ["compression_stats",{text:null}],
    ["compression_stats",{text:"a",tokenizer:"./bad"}]
  ]) call(name,args);
  call("read_compressed_file",{...file,level:"bad"});
  call("compression_stats",{...file,text:"a"});
  call("search_compressed",{pattern:""});
  call("git_diff_summary",{command:"git diff"});
  const text = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,51 +1,51 @@\n" + " context line\n".repeat(50) + "-old\n+new\n";
  call("git_diff_summary",{text},out => {
    const diff = JSON.parse(out);
    assert(diff.text.includes("+new") && diff.text.length < text.length);
  });
  oversized();
  call("retrieve_original",{id});
  run();
  assert.deepEqual(fs.readdirSync(root),files);
  const alias = path.join(tmp,"alias");
  fs.symlinkSync(root,alias,"junction");
  for (const dir of [alias,root+path.sep]) {
    const second = session({JTT_WORKSPACE:dir});
    second.call("read_compressed_file",{path:"./example.js"},out => assert.notEqual(JSON.parse(out).id,preview.id));
    second.call("retrieve_original",{id:preview.id});
    second.call("git_diff_summary",{path:"example.js"});
    second.run();
  }
  for (const dir of [path.parse(root).root,path.join(root,"missing"),path.join(root,"empty")]) {
    const previous = {...process.env};
    try {
      process.env.JTT_WORKSPACE = dir;
      assert.notEqual(execute("../mcp/server","").status,0);
    } finally { for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key]; Object.assign(process.env, previous); }
  }
  const override = session({JTT_ALLOW_SENSITIVE:"1"});
  override.call("read_compressed_file",{path:".env"},out => assert.equal(JSON.parse(out).text,"needle secret"));
  override.call("read_compressed_file",{path:"escape/outside"});
  override.run();
  const invalid = session({JTT_TOKENIZER:"./counter.js"});
  invalid.call("compression_stats",{text:"test"});
  invalid.run();
  let installed = false;
  try { require.resolve("js-tiktoken"); installed = true; } catch {}
  if (installed) {
    const measured = session({JTT_TOKENIZER:"o200k_base"});
    measured.call("compression_stats",{text:"hello"},out => assert.equal(JSON.parse(out).measuredTokens.before,1));
    measured.run();
  }
  const tree = path.join(root,"tree");
  fs.mkdirSync(tree);
  for (let i=0;i<4097;i++) write("tree/"+i,"");
  const scans = session();
  const truncated = out=>assert.equal(out,"[... truncated]");
  scans.call("search_compressed",{path:"tree",pattern:"absent"},truncated);
  fs.mkdirSync(path.join(root,"deep",...Array(32).fill("d")),{recursive:true});
  scans.call("search_compressed",{path:"deep",pattern:"absent"},truncated);
  fs.mkdirSync(path.join(root,"bytes"));
  for (let i=0;i<17;i++) write("bytes/"+i,"a".repeat(1048576));
  scans.call("search_compressed",{path:"bytes",pattern:"absent"},truncated);
  scans.call("read_compressed_file",{path:"bytes/0",maxChars:48},out=>assert(JSON.parse(out).text.length<=48));
  scans.run();
  console.log("MCP workspace tests passed");
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }

require("node:test")("workspace checks precede descriptor reads", async t => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"jtt-race-"));
  const workspace = path.join(dir,"project");
  fs.mkdirSync(workspace);
  const previous = {...process.env};
  t.after(() => {
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
    fs.rmSync(dir,{recursive:true,force:true});
  });
  Object.assign(process.env,{JTT_WORKSPACE:workspace,JTT_ALLOW_SENSITIVE:"0"});
  const { tools, run } = require("../mcp/workspace");
  const read = file => run(tools.find(tool => tool.name === "read_compressed_file"),{path:file},
    require("../src/crush").crush);
  const file = path.join(workspace,"safe");
  const outside = path.join(dir,"outside");
  fs.writeFileSync(file,"public");
  fs.writeFileSync(outside,"secret");
  const upper = path.join(dir,"PROJECT","safe");
  if (process.platform === "win32" || process.platform === "darwin") assert.equal(JSON.parse(await read(upper)).text,"public");
  else await assert.rejects(read(upper),/Outside/);
  for (const name of [".ENV",".Git/config",".NpMrC"]) await assert.rejects(read(name),/Sensitive/);

  const { lstatSync, openSync, readSync, readlinkSync } = fs;
  t.after(() => Object.assign(fs,{lstatSync,openSync,readSync,readlinkSync}));
  // Simulate the lstat result Node supplies for a directory junction.
  fs.lstatSync = (name,...args) => path.basename(name) === "junction"
    ? {isSymbolicLink:()=>true} : lstatSync(name,...args);
  await assert.rejects(read("junction/safe"),/Symlink/);
  fs.lstatSync = lstatSync;
  let reads = 0;
  fs.readSync = (...args) => { reads++; return readSync(...args); };
  fs.openSync = (name,...args) => openSync(path.basename(name) === "safe" ? outside : name,...args);
  await assert.rejects(read("safe"),/File changed/);
  const search = tools.find(tool => tool.name === "search_compressed");
  assert.equal(await run(search,{pattern:"secret",glob:"**"}),"");
  fs.openSync = openSync;
  if (process.platform === "linux") {
    fs.readlinkSync = () => outside;
    await assert.rejects(read("safe"),/File changed/);
  }
  assert.equal(reads,0);
});
