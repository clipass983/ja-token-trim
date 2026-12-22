// node compress.test.js
const assert = require("assert");
const { compress, estimateTokens } = require("../src/compress.js");
for (const text of ["", "あぁんァヶ一龯ー😀abc", "日本語".repeat(100000),
  Array.from({length: 65536}, (_, i) => String.fromCharCode(i)).join("")]) {
  const ja = (text.match(/[ぁ-んァ-ヶ一-龯ー]/g) || []).length;
  assert.strictEqual(estimateTokens(text), Math.round(ja / 1.4 + (text.length - ja) / 4));
}
assert.strictEqual(compress("読んでおります。", "light"), "読んでいます。");
assert.strictEqual(compress("次の駅でおります。", "light"), "次の駅でおります。");
for (const fence of ["~~~", "```"]) {
  for (const [open, body] of [["> ", "> "], ["> > ", ">> "], ["- ", "  "], ["> 1. - ", ">      "]]) {
    const code = open + fence + "js\n" + body + "const s = '可能であれば';";
    const closed = code + "\n" + body + fence;
    assert.strictEqual(compress(code), code);
    assert.strictEqual(compress(closed + "\n可能であれば"), closed + "\n可能なら");
  }
}
const samples = require("../benchmark/samples.json");
// Two independent examples per balanced rewrite, including upstream polite forms.
for (const [input, expected] of [
  ["ご協力ありがとうございました", "ご協力に感謝"], ["ご参加ありがとうございました", "ご参加に感謝"],
  ["お疲れ様です。次へ", "次へ"], ["お疲れさまです。報告", "報告"],
  ["配送をお願いできますでしょうか", "配送をお願いできるか"], ["予約をお願いできるでしょうか？", "予約をお願いできるか？"],
  ["お送りいただくことは可能でしょうか", "お送りいただけるか"], ["ご参加いただくことは可能でしょうか", "ご参加いただけるか"],
  ["ご提示ください", "提示して"], ["ご持参ください", "持参して"],
  ["忘れないようにお願いします", "忘れないように"], ["開かないようにお願いします", "開かないように"],
  ["届いておりません", "届いていない"], ["読んでおりません", "読んでいない"],
  ["事故がございました", "事故があった"], ["質問がございました", "質問があった"],
  ["不要という回答があった", "不要との回答があった"], ["欠席という連絡がありました", "欠席との連絡があった"],
  ["保存することはできません", "保存できません"], ["登録することはできません", "登録できません"],
  ["扉を開けることができなくなる", "扉を開けられなくなる"], ["仕事を続けることができなくなる", "仕事を続けられなくなる"],
  ["検索をしましたところ、該当なし", "検索したところ、該当なし"], ["調査をしましたところ、不明", "調査したところ、不明"],
  ["決まりましたら、連絡", "決まったら、連絡"], ["分かりましたら、報告", "分かったら、報告"],
  ["読んでしまいました", "読んでしまった"], ["壊れてしまいました", "壊れてしまった"],
  ["選んでみました", "選んでみた"], ["開けてみました", "開けてみた"],
  ["迷っているので保留", "迷ってるので保留"], ["走っている場合", "走ってる場合"],
  ["手配します", "手配する"], ["更新します", "更新する"],
  ["移動できるようにします", "移動できるようにする"], ["入室できるようにします", "入室できるようにする"],
  ["違うようなのですが、確認", "違うようだが、確認"], ["雨のようなのですが、決行", "雨のようだが、決行"],
  ["帰るところですので、後で", "帰るところなので、後で"], ["着いたところですので、待って", "着いたところなので、待って"],
  ["３人でしたら、可", "３人なら、可"], ["12時でしたら可能", "12時なら可能"],
  ["ご依頼いただきました件は保留", "ご依頼いただいた件は保留"], ["ご質問いただきました件、回答", "ご質問いただいた件、回答"],
  ["10秒かかります", "10秒かかる"], ["2時間かかります", "2時間かかる"],
  ["明日でも構いません", "明日でも構わない"], ["可能な範囲で構いません", "可能な範囲で構わない"],
]) {
  assert.strictEqual(compress(input, "balanced"), expected, input);
}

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

// Include a compressible suffix so that a fallback to the original cannot
// conceal damage to the prefix.
for (const level of ["light", "balanced", "max"]) {
  const end = level === "max" ? "" : "。";
  const request = "ご確認いただけますと幸いです。";
  for (const prefix of [
    "あまり高くない。できるだけ多く。ちょっと待って。ももは果物。はがきも買う。",
    "消えてしまいます。走ることができる。話しませんでした。席を外します。",
    "説明してくださいませんでした。承認していただけますかどうかは不明。",
    "これは義務ではなかったか。資料をPDFでください。身についてはいる。ことによっては別。",
    "AもBも必須。100万円、200万円。第１条、第２条。3.14、-2.50%。",
    "I just need one. This is very important. Make sure to never delete it.",
    "- 手順をもう一度繰り返す\n- 手順をもう一度繰り返す\n  - 子項目  \n\n",
    "|  A  |  B  |\r\n| --- | --- |\r\n|  1  |  2  |\r\n",
    "    Please keep  this ご確認ください。\n",
    "~~~/js\nご確認ください。\n~~~\n",
    "````md\n```\nご確認ください。\n```\n````\n",
    "```js\nconst s = '```';\nご確認ください。\n```\n",
    "``ご確認ください。 ` ご確認ください。``",
    "「外『内』ご確認ください。」https://example.org/ご確認ください。 ",
    "a+tag@sub.example-domain.jp ",
  ]) {
    assert.strictEqual(compress(prefix + request, level), prefix + "確認して" + end, prefix);
  }
  for (const [input, expected] of [
    ["お手数ですが、ご確認のほどよろしくお願い申し上げます。", "確認して"],
    ["ご多忙のところ恐縮ですが、ご返信いただければと存じます。", "返信して"],
    ["読んでいただけますでしょうか。", "読んで"],
    ["教えていただけますと幸いでございます。", "教えて"],
    ["ご意見をいただければ幸いです。", "意見をください"],
    ["削除しないでください。", "削除しないで"],
    ["ご覧いただきたく存じます。", "見て"],
    ["集計することができない。", "集計できない"],
  ]) assert.strictEqual(compress(input, level), expected + end);
  for (const span of ["~~~/js\nご確認ください。", "``ご確認ください。", "「未完の引用 ご確認ください。"]) {
    assert.strictEqual(compress(request + "\n" + span, level), "確認して" + end + "\n" + span);
  }
  for (const input of ["", "\0" + request, "\uFFFD" + request, "  \n\t"]) {
    assert.strictEqual(compress(input, level), input);
  }
  const opts = {protectWords:["aba"], customDict:[["ba",""],["example","x"],["domain","x"],["jp",""]]};
  assert.strictEqual(compress("ababa a@sub.example-domain.jp " + request, level, opts),
    "ababa a@sub.example-domain.jp 確認して" + end);
  for (const to of ["b","longer",""]) {
    assert.strictEqual(compress("a", level, {customDict:[["a",to]]}), "a");
  }
}
assert.strictEqual(compress("確認しません。"), "確認しない。");
assert.strictEqual(compress("確認しませんでした。"), "確認しませんでした。");
assert.strictEqual(compress("食べることができる。"), "食べられる。");
assert.strictEqual(compress("検討を実施し、調査を行う。"), "検討し、調査する。");
assert.strictEqual(compress("仕様について、詳しく教えてください。"), "仕様を詳しく教えて。");
assert.strictEqual(compress("ご確認ください。", "bogus"), compress("ご確認ください。"));
for (const opts of [{customDict:[null]}, {protectWords:[5]}, {customDict:"bad"}, {customDict:Array(2)}]) {
  assert.strictEqual(compress("ご確認ください。", "max", opts), "ご確認ください。");
}
assert.strictEqual(estimateTokens(""), 0);
assert.strictEqual(estimateTokens(1234), 1);
const huge = "ご確認ください。\n".repeat(20000);
assert.strictEqual(compress(huge), "確認して。\n".repeat(20000));
assert.strictEqual(compress(" ".repeat(100000) + "x"), " ".repeat(100000) + "x");

const run = require("./run-script");
for (const level of ["light", "balanced", "max"]) {
  for (const indent of ["", "   ", "    ", "      ", "\t"]) {
    for (const block of ['    const close = "」";', "ご確認ください。", "~~~\n」ご確認ください。\n~~~", "```\n「\n```"]) {
      const quote = indent + "「引用開始\n" + block + "\nご確認ください。\n" + indent + "引用終了」";
      const out = compress(quote + "\nご確認ください。", level);
      assert(out.startsWith(quote + "\n確認して"), out);
    }
  }
  for (const stem of ["見", "食べ", "決め"]) {
    for (const ending of ["ます", "ました"]) {
      const original = stem + "させていただき" + ending;
      assert.strictEqual(compress(original, level), original);
    }
  }
}
assert.strictEqual(compress("確認させていただきます。報告させていただきました。", "light"),
  "確認します。報告しました。");

for (const protocolVersion of ["2024-11-05", "2025-03-26", "2025-06-18", "unknown", undefined]) {
  const init = run("../mcp/server.js", JSON.stringify({jsonrpc:"2.0", id:1, method:"initialize", params:{protocolVersion}}));
  assert.strictEqual(JSON.parse(init.stdout).result.protocolVersion,
    !protocolVersion || protocolVersion === "unknown" ? "2025-06-18" : protocolVersion);
}

const cli = (input, ...args) => run("../bin/cli.js", input, ...args);
assert.strictEqual(cli("").stdout, "");
assert.strictEqual(cli(huge).stdout, "確認して。\n".repeat(20000));
assert.strictEqual(cli("", "--level", "bad").status, 2);
assert.strictEqual(cli("", "--level").status, 2);
assert.strictEqual(cli("", "--", "--missing-file").status, 1);
assert.strictEqual(JSON.parse(cli("ご確認ください。", "--json").stdout)[0].output, "確認して。");
for (const input of [Buffer.from([0xff]), "a\0b"]) {
  const result = cli(input);
  assert.strictEqual(result.status, 1);
  assert.strictEqual(result.stdout, "");
}
const call = (id, args) => JSON.stringify({jsonrpc:"2.0", id, method:"tools/call",
  params:{name:"compress_japanese_prompt", arguments:args}});
const server = run("../mcp/server.js", ["{", "null", call(1, {text:123}), call(2, {text:"",level:"bad"}),
  call(undefined, {text:""}), call(0, {text:"ご確認ください。"})].join("\n"));
assert.strictEqual(server.status, 0, server.stderr);
const replies = server.stdout.trim().split("\n").map(JSON.parse);
assert.deepStrictEqual(replies.slice(0,4).map(r => r.error.code), [-32700,-32600,-32602,-32602]);
assert.strictEqual(replies.length, 5);
assert.strictEqual(replies[4].id, 0);
assert(replies[4].result.content[0].text.startsWith("確認して。"));
// Fresh prompts. Each row also runs inside a protected span, and beside
// another request so the shorter-only fallback cannot hide a failed guard.
const balancedCases = [
  ["予算について再検討して", "予算を再検討して", "予算について検討中"],
  ["気候について考察して", "気候を考察して", "気候について考察中"],
  ["税制について協議が行われました", "税制を協議した", "税制について協議が必要"],
  ["雪を想定した場合、休校", "雪を想定すれば、休校", "雪を想定した場合だけ"],
  ["印刷した場合も鮮明", "印刷しても鮮明", "印刷した場合もある"],
  ["延期を実施することについては慎重に", "延期には慎重に", "延期を実施しないこと"],
  ["気温が上昇している原因として考えられることについて考察して", "気温が上昇している原因の候補を考察して", "上昇しない原因を考察して"],
  ["回復傾向にある状況です", "回復傾向だ", "回復傾向にある状況なら"],
  ["倍増という形で変化している", "倍増と変化している", "倍増という形では変化しない"],
  ["市内の範囲内に限定", "市内の範囲に限定", "市内の範囲外に限定"],
  ["店の担当者の方で、親切", "店の担当者で、親切", "店の担当者の方が早い"],
  ["修理にはどれくらいの時間がかかるのか", "修理にはどれくらい時間がかかるか", "どれくらいの時間がかかるのか不明"],
  ["ターゲットとしては、学生", "対象としては、学生", "ターゲットとしてはずす"],
  ["できるだけ平易な文", "極力平易な文", "できるだけ多く"],
  ["なぜ飛ぶのかについても説明して", "なぜ飛ぶのかも説明して", "なぜ飛ぶのかについて考える"],
  ["なぜ光るのかについて、図で説明して", "なぜ光るのか、図で説明して", "なぜ光るのかについて、調べて"],
  ["速度についても教えて", "速度も教えて", "速度についても疑問"],
  ["手紙を、母に送る", "手紙を母に送る", "1を、2にする"],
  ["予定は、明日", "予定は明日", "1は、2より小さい"],
  ["物価について、質問", "物価に関し、質問", "身について、安心"],
  ["言葉使いについては、丁寧に", "言葉使いは、丁寧に", "使いについては、未定"],
  ["誰に頼めばよいのか、教えて", "誰に頼めばよいか、教えて", "頼めばよいのか不明"],
  ["休憩することが重要", "休憩するのが重要", "休憩しないことが重要"],
  ["保存できるような機能", "保存できる機能", "保存できるような気がする"],
  ["進むべきであるとの声", "進むべきとの声", "進むべきではないとの声"],
  ["開催する予定の祭り", "開催予定の祭り", "開催しない予定の祭り"],
  ["水が漏れることがないように", "水が漏れないように", "水が漏れることがないとは言えない"],
  ["資料を比べるようにして", "資料を比べて", "比べるようにしてから"],
  ["自動で保存されるようにして", "自動で保存されるように", "保存されるようにしておく"],
  ["欠席についてお詫びをする", "欠席を詫びる", "欠席についてお詫びをしない"],
  ["練習をする余裕", "練習する余裕", "練習をする理由"],
  ["何の検査を実施しているのか", "何の検査をしているのか", "検査を実施していない"],
  ["質問をしますので、待って", "質問するので、待って", "質問をしませんので"],
  ["地理について質問させて", "地理について質問", "地理について質問させてほしい"],
  ["証拠に基づいて、判断", "証拠に基づき、判断", "証拠に基づいていない"],
  ["海に対してどんな影響を与えているのか", "海にどんな影響を与えているのか", "海に対してどんな態度か"],
  ["親の立場から見た場合に危険", "親の立場で見ると危険", "親の立場から見た場合に限る"],
  ["雨が降っているにもかかわらず、開催", "雨が降っているのに、開催", "雨にもかかわらず、開催"],
  ["一方で、秋は涼しい", "一方、秋は涼しい", "増える一方で、困る"],
  ["今週の水曜日に集合", "今週水曜に集合", "毎週の水曜日に集合"],
  ["アプリケーションを起動", "アプリを起動", "アプリケーション層"],
  ["スマートフォンを充電", "スマホを充電", "スマートフォント"],
  ["ペンを使用するため", "ペンを使うため", "再使用するため"],
  ["広く使用されている", "広く使われている", "再使用されている"],
  ["筆を使用して", "筆を使って", "筆を使用してから"],
];
// Commas can separate nouns, and について can mean arrival.
for (const input of [
  "もも、リンゴ、かに、海老、しょうが、昆布",
  "東京駅について、電車を待つ",
  "次の週に関し、相談",
  "資料を確認するのが重要",
  "再使用して",
  "印刷した場合もある",
  "値が下がらないかどうかも確認して",
  "走ることができる。あまり走らない",
]) {
  assert.strictEqual(compress(input + "。ご確認ください", "max"), input + "。確認して");
}
const maxCases = [
  ["以下の資料に関し、質問", "下記資料：質問", "以下の3点"],
  ["以下の表を読む", "下記表を読む", "10以下の数"],
  ["特に、冬は寒い", "特に冬は寒い", "例えば、20人"],
  ["歩き、極力静かに", "歩き極力静かに", "1、2、3"],
  ["雪が降って、休校", "雪が降って休校", "雨で、3日休校"],
  ["比較し、選ぶ", "比較し選ぶ", "比較し、2個選ぶ"],
  ["理由を列挙して", "理由を列挙", "列挙してから"],
  ["十分かどうか、意見をください", "十分かどうか、意見求む", "意見をください"],
  ["準備するのが重要", "準備が重要", "準備しないのが重要"],
  ["延期することで合意した", "延期することで合意", "延期することで合意したい"],
  ["移転することになった", "移転することに", "移転することになったら"],
  ["高いとの意見が出た", "高いとの意見あり", "高いとの意見が出たら"],
  ["遅いとの指摘があった", "遅いとの指摘あり", "遅いとの指摘があったら"],
  ["歴史について質問", "歴史の質問", "歴史について質問中"],
  ["旅するという方々を想定", "旅する人々を想定", "旅するという説"],
  ["すぐ読めるという手軽さ", "すぐ読める手軽さ", "読めるという噂"],
  ["客の立場で見ると", "客から見ると", "客の立場で考える"],
  ["分かりやすい本", "分かり易い本", "分かりにくい本"],
  ["だいたいどれくらい時間がかかるか。", "概算所要時間は？", "所要時間はどれくらいか"],
  ["申し込み先", "申込先", "申し込みたい"],
  ["取り組みを紹介", "取組を紹介", "取り組みたい"],
  ["ナビゲーションメニューを開く", "ナビメニューを開く", "ナビゲーション機器"],
  ["電子レンジで温める", "レンジで温める", "電子レンジで温めない"],
  ["図を交えながら説明", "図を交え説明", "図を交えながら説明する"],
  ["失敗の例を示す場合は", "失敗の例を示す際は", "失敗の例を示す場合だけ"],
  ["研究のための費用", "研究用費用", "家族のための時間"],
  ["急ぐ必要がある", "急ぐ必要あり", "急ぐ必要があるとは限らない"],
];
for (const [level, cases] of [["balanced", balancedCases], ["max", maxCases]]) {
  for (const [input, expected, guard] of cases) {
    assert.strictEqual(compress(input, level), expected, input);
    const suffix = "。ご確認ください";
    assert.strictEqual(compress(guard + suffix, level), guard + "。確認して", guard);
    assert.strictEqual(compress(input + suffix, level, { protectWords:[input] }),
      input + "。確認して", input);
  }
}
for (const {text} of samples) {
  for (const level of ["light","balanced","max"]) {
    const out = compress(text, level);
    assert.deepStrictEqual(out.match(/[0-9０-９]+(?:[.,][0-9０-９]+)*/g),
      text.match(/[0-9０-９]+(?:[.,][0-9０-９]+)*/g));
    for (const span of text.match(/```[\s\S]*?```|「[^」]*」|https?:\/\/\S+/g) || []) {
      assert(out.includes(span));
    }
  }
}
{
  const { compressWithDiff } = require("ja-token-trim");
  for (const input of ["", "unchanged", "ご確認ください。\0"]) {
    const result = compressWithDiff(input);
    assert.deepStrictEqual(result.changes, []);
    assert.strictEqual(result.stats.ratio, 0);
    assert.strictEqual(result.text, input);
  }
  assert.deepStrictEqual(compressWithDiff("Please run now").stats,
    { charsBefore: 14, charsAfter: 7, tokensBefore: 4, tokensAfter: 2, ratio: 0.5 });
  const input = "😀ご確認ください。\r\n`ご確認ください`ご確認ください。固定語longword";
  const options = { protectWords: ["固定語"], customDict: [["longword", "a\nb"]] };
  for (const level of ["light", "balanced", "max"]) {
    const result = compressWithDiff(input, level, options);
    assert.strictEqual(result.original, input);
    assert.strictEqual(result.text, compress(input, level, options));
    assert.strictEqual(result.changes.length, 3);
    let replay = input;
    for (const { before, after, index } of result.changes.slice().reverse()) {
      assert(!/固定語|`/.test(before + after));
      assert.strictEqual(replay.slice(index, index + before.length), before);
      replay = replay.slice(0, index) + after + replay.slice(index + before.length);
    }
    assert.strictEqual(replay, result.text);
  }
  assert.deepStrictEqual(compressWithDiff("abc", "light", { customDict: [["abc", "longer"]] }).changes, []);
  const greeting = "ご確認ください。ありがとうございます。よろしくお願いします。";
  assert.strictEqual(compress(greeting, "balanced", { preset: "chat" }), "確認して。ありがとうございます。よろしくお願いします。");
  assert.strictEqual(compress(greeting, "balanced", { preset: "email" }), greeting);
  assert.strictEqual(compressWithDiff(greeting, "balanced", { preset: "email", protectWords: [] }).text,
    compress(greeting));
  assert.strictEqual(compress(greeting, "balanced", { preset: "email", protectWords: ["ご確認ください"] }), "ご確認ください。");

  assert.strictEqual(cli("", "--max-chars", "80").status, 2);
  for (const marker of ["\uFFFD", "\uE000", "\uE003"]) {
    const input = "可能であれば" + marker;
    assert.strictEqual(compress(input), input);
    const report = cli(input, "--check", "--json");
    assert.strictEqual(report.status, 2);
    const [row] = JSON.parse(report.stdout);
    assert.strictEqual(row.skipped, true);
    assert.strictEqual(row.reason, "U+" + marker.charCodeAt(0).toString(16).toUpperCase());
  }
  assert.match(cli("\uFFFD", "--check").stdout, /skipped .*U\+FFFD/);
  assert.strictEqual(cli("", "--check").status, 0);
  assert.strictEqual(cli("unchanged", "--check").status, 0);
  assert.strictEqual(cli("Please run now", "--check", "--threshold", "50").status, 0);
  assert.strictEqual(cli("Please run now", "--check", "--threshold=49.99").status, 1);
  for (const value of ["-1", "101", "NaN", ""]) assert.strictEqual(cli("", "--check", "--threshold", value).status, 2);
  assert.strictEqual(cli("", "--check", "--threshold").status, 2);
  assert.strictEqual(cli("", "--check", __filename + ".missing").status, 2);
  assert.strictEqual(cli("", "--check", "--crush").status, 2);
  assert.match(cli("Please run now", "--diff").stdout, /@@ offset 0 @@\n-Please run now\n\+run now/);
  assert.strictEqual(cli("unchanged", "--diff").stdout, "");
  const fs = require("node:fs");
  const dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "trim-check-"));
  try {
    const a = dir + "/CLAUDE.md", b = dir + "/AGENTS.md";
    fs.writeFileSync(a, "alpha");
    fs.writeFileSync(b, "beta");
    assert.strictEqual(cli("", "--crush", "--max-chars", "80", a, b).stdout, "alpha\nbeta");
    fs.writeFileSync(a, "unchanged");
    fs.writeFileSync(b, "Please run now");
    const result = cli("", "--check", a, b);
    assert.strictEqual(result.status, 1);
    assert.match(result.stdout, /CLAUDE.md: .*0\.0%.*\n.*AGENTS.md: .*50\.0%/);
    assert.strictEqual(fs.readFileSync(b, "utf8"), "Please run now");
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}
for (const level of ["light", "balanced", "max"]) {
  for (const quote of [String.raw`"内側の\"確認します\"を説明してください。"`, "“「確認します」ご案内します。”"]) {
    assert.strictEqual(compress(quote + "ご確認ください。", level, {customDict: [["案内", "X"]]}),
      quote + "確認して" + (level === "max" ? "" : "。"));
  }
  for (const phrase of [
    "設計の確認を行う", "資料の分析を実施する", "内容の調査を行い、報告する",
    "私のことについては秘密", "詳細についてはっきり説明", "私について説明してほしい",
  ]) {
    assert.strictEqual(compress("お手数ですが、" + phrase + "。", level),
      phrase + (level === "max" ? "" : "。"));
  }
}
{
  const { compressWithDiff } = require("../src/compress.js");
  const dense = "`a` 「可能であれば」 `b` ".repeat(2048).trimEnd();
  for (const level of ["light", "balanced", "max"]) {
    assert.strictEqual(compress(dense, level), dense);
    const result = compressWithDiff("お手数ですが、" + dense + "可能であれば", level);
    assert.strictEqual(result.text, dense + "可能なら");
    assert.deepStrictEqual(result.changes.map(edit => edit.compressedIndex), [0, dense.length]);
    const options = { protectWords: ["XYZ", "ZXY"], customDict: [["XYZ", "!"], ["可能なら", "可"]] };
    assert.strictEqual(compress("`a`「b」XYZXYZ可能であれば", level, options), "`a`「b」XYZXYZ可");
    assert.strictEqual(compress("    「可能であれば\n可能であれば」可能であれば", level),
      "    「可能であれば\n可能であれば」可能なら");
  }
}
require("./seams");


for (const level of ["light", "balanced", "max"]) {
  assert.strictEqual(compress("\\` と `ご確認ください。`", level), "\\` と `ご確認ください。`");
  const end = level === "max" ? "" : "。";
  assert.strictEqual(compress("少し休ませていただけますか。", level), "少し休ませていただけますか" + end);
  assert.strictEqual(compress("見せていただけますか。", level), "見せて" + end);
  for (const protectedText of ["`abc`", "「abc」", "abc"]) {
    const input = "えっと、お手数ですが、確認してください。" + protectedText + "ご確認ください。";
    const diff = require("../src/compress").compressWithDiff(input, level, protectedText === "abc" ? {protectWords:["abc"]} : {});
    assert.strictEqual(diff.text, "確認して。" + protectedText + "確認して" + end);
    let replay = input;
    for (const {index, compressedIndex, before, after} of diff.changes.reverse()) {
      assert(!before.includes("abc") && !after.includes("abc"));
      assert.strictEqual(diff.text.slice(compressedIndex, compressedIndex + after.length), after);
      replay = replay.slice(0,index) + after + replay.slice(index + before.length);
    }
    assert.strictEqual(replay, diff.text);
  }
}
console.log("all tests passed");
