"use strict";
const assert = require("node:assert/strict");
const { compress, compressWithDiff } = require("ja-token-trim");
const { crush, retrieve } = require("ja-token-trim/crush");
const run = require("./run-script");
const cli = (input,...args) => run("../bin/cli.js",input,...args);

for (const fn of [compress, compressWithDiff]) {
  assert.throws(() => fn("", "max", {preset:"typo",protectWords:[]}), RangeError);
}
const greeting = "ご確認ください。ありがとうございます。";
const dict = [["ご確認ください","X"],["ありがとうございます","Y"]];
assert.equal(compress(greeting,"max",{preset:"email",customDict:dict}),greeting.slice(0,-1));
assert.equal(compress(greeting,"max",{preset:"email",protectWords:[],customDict:dict}),
  compress(greeting,"max",{customDict:dict}));

for (const mode of ["--check","--diff"]) {
  for (const args of [["--crush"],["--level","bad"],["--preset=bad"],[__filename,__filename+".missing"]]) {
    const result = cli("",mode,...args);
    assert.equal(result.status,2);
    assert.equal(result.stdout,"");
  }
  for (const input of ["a\0b", Buffer.from([255])]) assert.equal(cli(input,mode).status,2);
  assert.equal(cli("",mode).status,0);
  assert.equal(cli("a".repeat(200000),mode).status,0);
  const email = cli(greeting,mode,"--preset","email");
  assert.equal(email.status,0);
  if (mode === "--diff") assert.equal(email.stdout,"");
}
for (const flag of ["--json","--stats","--audit","--check"]) assert.equal(cli("","--diff",flag).status,2);
for (const n of [0,100]) {
  const result = cli(greeting,"--check","--audit","--stats","--json","--threshold="+n);
  assert.equal(result.status,n===0 ? 1 : 0);
  assert(!("output" in JSON.parse(result.stdout)[0]));
}
assert.equal(cli("","--check","--level=bad","--level=max").status,2);
assert.equal(cli("","--check","--threshold=-1","--threshold=100").status,2);

const requests = [
  ["crush_context",{level:"bad"}], ["crush_context",{preset:"bad"}],
  ["compress_japanese_prompt",{preset:"bad"}], ["compress_japanese_prompt",{level:"bad"}],
  ["compress_japanese_prompt",{preset:"email"}],
  ["compress_japanese_prompt",{preset:"coding",text:"- ご確認ください。"}]
].map(([name,args],id) => JSON.stringify({id,method:"tools/call",params:{name,arguments:{text:greeting,...args}}}));
const replies = run("../mcp/server.js",requests.join("\n")).stdout.trim().split("\n").map(JSON.parse);
for (let i=0; i<4; i++) {
  assert.equal(replies[i].id,i);
  assert.equal(replies[i].error.code,-32602);
}
assert(replies[4].result.content[0].text.startsWith(greeting));

assert(replies[5].result.content[0].text.startsWith("- 確認して。"));
assert.equal(cli("- ご確認ください。","--preset=coding").stdout.trim(), "- 確認して。");

let seed = 0x5a17c0de;
function pick(list) {
  seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
  return list[Math.floor(seed / 2**32 * list.length)];
}
const spans = ["「ご確認ください」","`ありがとうございます`","https://example.org/ご確認ください","a+b@example.org"];
const atoms = [...spans,"😀","お疲れ様です。","ご確認ください。","ありがとうございます。","\r\n","123","しない","xyz","部分固定語"];
const customDict = [...dict,["xyz","a\nb"],["部分",""],["固定語","Z"],["1234","x"]];
for (let i=0;i<40;i++) {
  const input = "😀ありがとうございます。\r\n"+spans.join(" ")+"部分固定語xyz"+
    Array.from({length:16},()=>pick(atoms)).join(" ")+" 98271 削除しない";
  for (const level of ["light","balanced","max"]) {
    for (const options of [{},{preset:"chat"},{preset:"email",customDict},
      {preset:"email",protectWords:[],customDict},{protectWords:["部分固定","固定語"],customDict}]) {
      const r = compressWithDiff(input,level,options);
      assert.deepEqual(r,compressWithDiff(input,level,options));
      assert.equal(r.text,compress(input,level,options));
      const protectedParts = [...spans];
      if (options.protectWords?.length) protectedParts.push("部分固定語");
      for (const part of [...protectedParts,"98271","削除しない"]) assert(r.text.includes(part));
      let forward = input, undo = r.text;
      for (const {index,compressedIndex,before,after} of r.changes.slice().reverse()) {
        for (const part of protectedParts) {
          for (let at=input.indexOf(part); at>=0; at=input.indexOf(part,at+1))
            assert(index+before.length<=at || index>=at+part.length);
        }
        assert.equal(forward.slice(index,index+before.length),before);
        assert.equal(undo.slice(compressedIndex,compressedIndex+after.length),after);
        forward = forward.slice(0,index)+after+forward.slice(index+before.length);
        undo = undo.slice(0,compressedIndex)+before+undo.slice(compressedIndex+after.length);
      }
      assert.equal(forward,r.text);
      assert.equal(undo,input);
      const opts = {level,maxChars:pick([48,80,Number.MAX_SAFE_INTEGER])};
      const preview = crush(r.text,opts);
      assert.deepEqual(preview,crush(r.text,opts));
      assert(preview.text.length<=opts.maxChars);
      assert.equal(retrieve(preview.id),r.text);
    }
  }
}
console.log("Seam checks and 600 seeded cases passed");
