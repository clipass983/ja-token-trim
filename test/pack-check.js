"use strict";
// npm run test:pack — keep all consumer resolution outside this checkout.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const pkg = require("../package.json");
const root = path.resolve(__dirname, "..");
const cwd = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "jtt-pack-"));
const windows = process.platform === "win32";
const env = { ...process.env, npm_config_cache: path.join(cwd,"cache"), NODE_PATH: "", JTT_WORKSPACE: cwd, JTT_STATS_DIR: path.join(cwd,"stats") };
function run(file, args, input = "", dir = cwd) {
  // File descriptors also work on runners that restrict socket pairs.
  const stdin = path.join(cwd,"stdin");
  const stdout = path.join(cwd,"stdout");
  fs.writeFileSync(stdin,input);
  const stdio = [];
  try {
    stdio.push(fs.openSync(stdin,"r"));
    stdio.push(fs.openSync(stdout,"w"));
    execFileSync(file, args, { cwd: dir, stdio: [...stdio, "inherit"], env, timeout: 60000 });
  } finally {
    stdio.forEach(fd => fs.closeSync(fd));
  }
  return fs.readFileSync(stdout,"utf8");
}
function npm(args, dir) {
  return process.env.npm_execpath
    ? run(process.execPath, [process.env.npm_execpath, ...args], "", dir)
    : run("npm", args, "", dir);
}
function bin(name, args, input) {
  const file = path.join("node_modules", ".bin", name);
  // Only fixed, shell-safe test arguments reach cmd.exe.
  return windows ? run("cmd.exe", ["/d", "/c", file+".cmd", ...args], input)
    : run("./"+file, args, input);
}
function expand(file) {
  const local = path.join(root, file);
  return fs.statSync(local).isDirectory()
    ? fs.readdirSync(local).flatMap(child => expand(file+"/"+child)) : [file];
}
try {
  const [pack] = JSON.parse(npm(["pack","--json","--ignore-scripts","--offline","--pack-destination",cwd], root));
  const actual = pack.files.map(f => f.path);
  const expected = pkg.files.flatMap(expand);
  const missing = expected.filter(f => !actual.includes(f));
  const extra = actual.filter(f => !expected.includes(f));
  console.log({ files: actual.length, bytes: pack.size, unpacked: pack.unpackedSize, missing, extra });
  assert.deepEqual(missing, []);
  assert.deepEqual(extra, ["package.json"]); // npm always includes the manifest
  fs.writeFileSync(path.join(cwd,"package.json"), '{"private":true}');
  npm(["install","--ignore-scripts","--offline","--no-audit","--no-fund","./"+pack.filename]);
  const installed = path.join(cwd,"node_modules",pkg.name);
  for (const file of Object.values(pkg.bin)) {
    const target = path.join(installed,file);
    assert(fs.readFileSync(target,"utf8").startsWith("#!/usr/bin/env node\n"));
    if (!windows) fs.accessSync(target,fs.constants.X_OK);
  }
  for (const file of [pkg.types,...Object.values(pkg.exports).map(e => e.types)])
    assert(fs.statSync(path.join(installed,file)).size > 0);
  run(process.execPath, ["--input-type=module","-e", `
    import assert from "node:assert/strict";
    import { createRequire } from "node:module";
    const require = createRequire(import.meta.url);
    for (const key of ${JSON.stringify(Object.keys(pkg.exports))}) {
      const name = "ja-token-trim" + key.slice(1);
      const api = require(name);
      assert.equal((await import(name)).default, api);
      if (key === "./crush") assert.equal(api.retrieve(api.crush("sample").id), "sample");
      else assert.equal(api.compress("ご確認ください。"), "確認して。");
    }
  `]);
  assert.equal(bin(pkg.name, [], "ご確認ください。").trim(), "確認して。");
  assert.equal(bin("jtt", ["run","--","node","-e","require('fs').writeSync(1,'731')"]).trim(), "731");
  const requests = [
    {id:1, method:"initialize", params:{protocolVersion:"2025-06-18", capabilities:{}, clientInfo:{name:"pack",version:"1"}}},
    {method:"notifications/initialized"},
    {id:2, method:"tools/list"}
  ].map(msg => JSON.stringify({jsonrpc:"2.0", ...msg})).join("\r\n")+"\r\n";
  const replies = bin(pkg.name+"-mcp", [], requests).trim().split(/\r?\n/).map(s => JSON.parse(s));
  assert.equal(replies.find(r => r.id === 1).result.serverInfo.name, pkg.name);
  const tools = replies.find(r => r.id === 2).result.tools;
  assert(tools.some(t => t.name === "compress_japanese_prompt"));
  console.log("Installed exports, declarations, CLI aliases and MCP passed (%d tools)", tools.length);
} finally {
  fs.rmSync(cwd,{recursive:true,force:true});
}
