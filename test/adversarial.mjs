import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as esm from "ja-token-trim";
import * as preview from "ja-token-trim/crush";
import run from "./run-script.js";

const require = createRequire(import.meta.url);
const cjs = require("ja-token-trim");
const common = require("ja-token-trim/crush");
const prompt = "ご確認ください。";
for (const value of [null, 42, {}, []]) {
  assert.equal(esm.compress(value), String(value));
  assert.equal(esm.compressWithDiff(value).original, String(value));
  assert.equal(esm.compress(prompt, value, value), esm.compress(prompt));
  assert.throws(() => preview.crush(value), TypeError);
  assert.throws(() => preview.crush(prompt, {level:value}), RangeError);
}
for (const options of [
  {protectWords:false}, {protectWords:[null]}, {protectWords:[/x/]},
  {customDict:0}, {customDict:[["確認","X",1]]}, {customDict:[["確認",{}]]},
]) assert.equal(esm.compress(prompt, "balanced", options), prompt);
for (const maxChars of [0, 1, -1, NaN, Infinity, 1e30])
  assert.throws(() => common.crush("", {maxChars}), RangeError);
assert.equal(common.crush("", {maxChars:Number.MAX_SAFE_INTEGER}).text, "");

// Mutate a sequence of whole spans, alternating the cache writer on each step.
let state = 0xc07a512d;
function next(n) {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return (state >>> 0) % n;
}
const literal = "[.*+?^$]確認(語)\\";
const spans = [literal, "「確認してください」", "`ご確認ください`", "https://a.jp/確認"];
const atoms = [...spans, prompt, "😀", "株式会社", "お疲れ様です。", "ありがとうございます。", "可能であれば", "改行\n"];
const tokens = [];
for (let i=0; i<800; i++) {
  if (tokens.length > 30) tokens.splice(0, 15);
  tokens.splice(next(tokens.length+1), next(2), atoms[next(atoms.length)]);
  if (next(3) === 0) tokens.reverse();
  const input = tokens.join(" ");
  const level = ["light","balanced","max","other"][next(4)];
  const options = {
    preset:["email","chat",undefined][next(3)],
    protectWords:[literal.slice(0,-3),literal.slice(-5),literal.slice(-5)],
    customDict:[["確認","X"],["株式会社",["社","","$&"][next(3)]]]
  };
  const out = esm.compress(input,level,options);
  assert.equal(out,cjs.compress(input,level,options));
  assert.equal(out,esm.compress(input,level,options));
  assert(out.length <= input.length);
  for (const span of spans) assert.equal(out.split(span).length,input.split(span).length);
  const diff = cjs.compressWithDiff(input,level,options);
  assert.equal(diff.text,out);
  assert.deepEqual(diff,esm.compressWithDiff(input,level,options));
  assert.equal(esm.estimateTokens(out),cjs.estimateTokens(out));
  const opts = {maxChars:64+next(256)};
  const [writer,reader] = i%2 ? [preview,common] : [common,preview];
  const result = writer.crush(out,opts);
  assert.equal(reader.retrieve(result.id),out);
  assert.deepEqual(reader.crush(out,opts),result);
  assert(result.text.length <= Math.min(out.length,opts.maxChars));
}
const cli = (input,...args) => run("../bin/cli.js",input,...args);
for (const args of [["--unknown"],["-z"],["--cache-dir","--check"],["--max-chars","--check"]])
  assert.equal(cli("",...args).status,2);
assert.equal(cli("","--check",".").status,2);
assert.equal(cli("","--check","missing-round5-file").status,2);
assert.equal(cli("x","--check").status,0);
const huge = prompt.repeat(131072);
assert.equal(cli(huge,"--check").status,1);
assert.equal(cli(huge).stdout,"確認して。".repeat(131072)+"\n");
assert.equal(esm.compressWithDiff(huge).text,esm.compress(huge));
const nearMiss = "Binary files "+" and ".repeat(210000);
const scan = cli(nearMiss,"--crush");
assert.equal(scan.status,0);
assert.match(scan.stderr,/stdin prose /);

const request = (method,params,id=1) => ({jsonrpc:"2.0",id,method,params});
const call = (name,args) => request("tools/call",{name,arguments:args});
const frames = [
  [], {...request("ping"),jsonrpc:"1.0"},request("ping",{},[]), request("ping",false),
  request("initialize",{protocolVersion:{}}), request("notifications/unknown"),
  call("no_such_tool",{text:"x"}),call("estimate_tokens"),call("estimate_tokens",[]),
  call("retrieve_original",{id:1}),call("crush_context",{text:[]}),
  call("estimate_tokens",{text:"x".repeat(4*1024*1024)}),request("ping",{},0)
];
const server = run("../mcp/server.js",frames.map(f=>JSON.stringify(f)).join("\n"));
assert.equal(server.status,0,server.stderr);
const replies = server.stdout.trim().split("\n").map(JSON.parse);
assert.deepEqual(replies.pop(),{jsonrpc:"2.0",id:0,result:{}});
assert.deepEqual(replies.map(r=>r.error.code),[
  -32600,-32600,-32600,-32602,-32602,-32601,-32602,-32602,-32602,-32602,-32602,-32600
]);
console.log("Round 5 misuse, CLI, MCP and 800 seeded parity cases passed");
