"use strict";
const fs = require("node:fs");
const path = require("node:path");
let seed = 314159;
function random(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor(seed / 4294967296 * n);
}
const rows = (n, fn) => Array.from({length:n}, (_,i) => fn(i));
function write(file, data) {
  fs.writeFileSync(path.join(__dirname,"crush-samples",file), data + "\n");
}

write("api.json", JSON.stringify({page:1, results: rows(120, i => ({
  id: "TKT-" + (5100+i), status:i===54 ? "failed" : "ok",
  owner:["佐藤","鈴木","田中"][random(3)], timing:{ms:random(200)}, description:"検索インデックスの更新"
}))}, null, 2));
write("build.txt", rows(480, i => {
  const time = new Date(Date.UTC(2025,2,1,9,0,i)).toISOString();
  if (i===210) return time + " ERROR TS2322 src/index.ts:81 型が一致しません\n" +
    rows(12,j => "    at check" + j + " (src/check.ts:" + (100+j) + ":5)").join("\n");
  if (i%117===0) return time + " WARN cache miss package-" + i;
  return time + " INFO " + (i%8===0 ? "compiled module-" + i : "waiting for worker " + random(12));
}).join("\n"));
write("grep.txt", rows(15, i => rows(10+random(26), j =>
  `src/view${i}.ts:${10+j*4}:  const label${j} = translate("検索", locale);`).join("\n")).join("\n"));
write("files.txt", rows(12, i => rows(12+random(24), j =>
  `packages/component-${i}/fixtures/result-${j}.json`).join("\n")).join("\n"));
const reminder = "次回までに各担当者は、レビューで出た質問と回答を共有フォルダにまとめていただけますと幸いです。資料の最新版もあわせてご確認ください。";
write("notes.txt", rows(14, i => `議題${i+1}　機能${random(500)}の公開について、進捗状況を詳しく教えていただけますでしょうか。担当者からは、来週までに対応する予定であるとの報告がありました。\n\n${reminder}`).join("\n\n"));
write("source.js", 'import { normalize } from "./utils.js";\n' + rows(40,i =>
`export function parseRecord${i}(record) {
  const name = normalize(record.name);
  const items = record.items.filter(item => item.active);
  const limit = ${random(100)};
  const selected = items.slice(0, limit);
  if (!name) throw new Error("missing name");
  return { name, selected };
}`).join("\n"));
write("table.md", "| ID | 担当 | 時間 |\n| --- | --- | ---: |\n" +
  rows(80,i => `| ${i} | ${["山本","田中"][random(2)]} | ${i===45 ? 9999 : random(100)} |`).join("\n"));

for (const sep of [",","\t"]) {
  write(sep === "," ? "jobs.csv" : "jobs.tsv", [
    ["id","queue","ms","state"].join(sep),
    ...rows(100, i => [i,'"batch, east"',i === 35 ? 9000 : random(100),i === 70 ? "paused" : "ok"].join(sep))
  ].join("\n"));
}
write("change.patch", ["diff --git a/demo b/demo","--- a/demo","+++ b/demo","@@ -1,41 +1,41 @@",
  ...rows(20,i => " unchanged setting " + i),"-timeout=4","+timeout=9",
  ...rows(20,i => " unchanged option " + i)].join("\n"));
write("stack.txt", ["TypeError: missing result",...rows(30,i =>
  "    at load" + i + " (/app/jobs.js:" + random(500) + ":9)"),"Caused by: unavailable"].join("\n"));
write("mixed.txt", [...rows(28,i => "12:04:" + String(i).padStart(2,"0") + " INFO fetched batch " + i),
  '12:04:28 ERROR upload failed', '{"request":"r-401","status":503}', "Error: retry exhausted",
  ...rows(9,i => "    at retry" + i + " (/app/upload.js:41:2)"),"12:04:30 WARN offline"].join("\n"));
