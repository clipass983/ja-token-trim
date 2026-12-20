"use strict";
// Fictional tool output generated locally. No real user data.
const rows = (n, fn) => Array.from({length:n}, (_,i) => fn(i)).join("\n");
const areas = ["catalog","billing","search","account","reports","inbox","settings","orders"];
const area = i => areas[i % areas.length];
const actions = ["renders empty state","restores scroll position","rejects expired sessions",
  "updates the page title","resets filters on logout","handles a missing translation"];
const tests = rows(240,i => i === 87 || i === 159 ?
  `  ✕ ${area(i)} › preserves selection on reload (12 ms)
    AssertionError: expected 2 selected rows, received 0
    at verify (test/${area(i)}.spec.ts:${i}:13)` :
  `  ✓ ${area(i)} › page ${1+Math.floor(i/48)} › ${actions[Math.floor(i/8)%6]} (${i%19+1} ms)`);
const stack = rows(3,i => `TypeError: cannot read properties of undefined (reading 'items')
    at render (src/${area(i)}.ts:42:7)
    at update (src/view.ts:18:3)
    at dispatch (src/store.ts:${73+i}:12)
    at flush (lib/queue.js:124:8)
    at processTicksAndRejections (node:internal/process/task_queues:95:5)
    at async run (test/harness.js:92:2)`);
const git = rows(125,i =>
  `${(0xabcdef1-i*12473).toString(16)} ${["fix","feat","test","docs"][i%4]}(${area(i)}): ${actions[i%6]} (#${954-i})`);
const grep = rows(144,i =>
  `src/${area(i)}/view.ts:${12+i*3}:    const title${i} = translate("${area(i)}.section.${i}", locale);`);
const build = rows(320,i => i%83 === 41 ?
  `WARN unused import 'format' in src/${area(i)}.ts:${i}:4` :
  `INFO bundled src/${area(i)}/chunk-${i}.js (${i%43+3}.2 KiB) in ${i%17+1} ms`);
const source = 'import { request } from "./client";\n' + rows(48,i =>
  `export async function load${area(i)}Page${Math.floor(i/8)}(session, query) {
  const params = new URLSearchParams(query);
  params.set("page", "${Math.floor(i/8)}");
  const response = await request("/${area(i)}?" + params, session);
  if (!response.ok) throw new Error("Cannot load ${area(i)}");
  const data = await response.json();
  return data.items.map(item => ({ ...item, selected: false }));
}`);
const notes = ["検索結果","注文履歴","通知設定","請求書","未読一覧","利用状況","商品詳細","配送先"].map((topic,i) =>
  `第${i+1}回　${topic}の確認
${topic}の画面について、${i+2}日までに修正内容をご確認いただけますでしょうか。承認がない場合は公開しないでください。

確認後は、変更点と再現手順を議事録に追記していただけますと幸いです。回答は担当者全員に共有してください。`).join("\n\n");

module.exports = {tests: tests+"\nTests: 2 failed, 238 passed", stack, git, grep, build, source, notes};
