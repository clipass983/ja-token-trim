// node compress.test.js
const assert = require("assert");
const { compress, estimateTokens } = require("../src/compress.js");
const samples = require("../benchmark/samples.json");

// 保護対象が壊れない
const code = "以下のコードを直してください。\n```js\nconst a = \"について\";\n```\nhttps://example.com/a?b=1 を見てください。";
const out1 = compress(code, "max");
assert(out1.includes('const a = "について";'), "code block preserved");
assert(out1.includes("https://example.com/a?b=1"), "url preserved");

const quote = "以下の文章を翻訳してください。「お世話になっております。よろしくお願いいたします。」";
assert(compress(quote, "max").includes("「お世話になっております。よろしくお願いいたします。」"), "quote preserved");

// 既知の変換
assert(compress("詳しく教えていただけますでしょうか。", "balanced").includes("教えて"));
assert(!compress("集計することができる関数を教えてください。", "balanced").includes("すれる"));
assert(compress("お詫びをするとともに、伝える必要があります。", "max").includes("とともに"));
assert(compress("交えながら説明してください。", "max").includes("ながら"));
assert(compress("どのような影響がありますか。", "balanced").includes("どんな影響"));

// 短くならない場合は原文
assert.strictEqual(compress("猫", "max"), "猫");

// 全サンプルで削減され、推定値が妥当
for (const s of samples) {
  for (const level of ["light", "balanced", "max"]) {
    const c = compress(s.text, level);
    assert(c.length < s.text.length, `${s.id}/${level} should shrink`);
    assert(estimateTokens(c) < estimateTokens(s.text), `${s.id}/${level} tokens shrink`);
  }
}
// 旧ルールは「ではないから」を「ではら」に、数字列を別の数値にしていた。
for (const level of ["light", "balanced", "max"]) {
  for (const clause of ["ではないから", "ではないかどうか", "ではないか"]) {
    assert(compress("対象" + clause + "確認してください。", level).includes(clause));
  }
  for (const prohibition of ["変更してはいけません", "省略してはならない", "長くなりすぎない"]) {
    assert(compress(prohibition + "。ご確認ください。", level).includes(prohibition));
  }
  assert(!compress("ご教示いただけませんか。", level).includes("教えてません"));
  for (const numbers of ["1、2、3。4", "１２、３４", "10は20", "12.34567890.34567890.1234"]) {
    assert(compress("金額" + numbers + "について教えてください。", level).includes(numbers));
  }
  for (const span of ["「親「内」について教えてください。」", "https://example.org/a(b)please",
    "```js\nplease  test", "\uE0000\uE001", "\uE0020\uE003", "constructor", "__proto__"]) {
    assert(compress("確認してください。\n" + span, level).includes(span), span);
  }
  assert.strictEqual(compress("お世話になっております。", level), "お世話になっております。");
  const material = "株式会社 「株式会社」 `株式会社` https://example.org/株式会社 製品1";
  const options = {protectWords: ["製品1", "1"], customDict: [["株式会社","社"], ["1","2"]]};
  assert.strictEqual(compress(material, level, options), material.replace("株式会社", "社"));
  assert.strictEqual(compress("製品について教えてください。", level,
    {protectWords:["製品について","製品"]}).includes("製品について"), true);
  assert.strictEqual(compress("a", level, {customDict:Array(30).fill(["a","aa"])}), "a");
}
console.log("all tests passed");
