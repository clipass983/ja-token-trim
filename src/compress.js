// 日本語プロンプト圧縮エンジン（ルールベース、ローカル処理）
// level: "light" | "balanced" | "max"
// 保護対象: コードブロック / インラインコード / URL / メールアドレス
(function (root) {
  "use strict";

  // メール候補を同じ単語の各文字から再試行しない。
  var PROTECT_RE = /```[\s\S]*?(?:```|$)|`[^`\n]+`|https?:\/\/[^\s」』]+|(?<![\w.+-])[\w.+-]+@[\w-]+\.[\w.]+|[「」『』]/gi;

  // 辞書や保護語とコード等で同じマーカーを二重に割り当てない。
  function mask(text, words, spans) {
    var ranges = [];
    var quotes = [], start;
    for (var match of text.matchAll(PROTECT_RE)) {
      var token = match[0];
      if (token === "「" || token === "『") {
        if (!quotes.length) start = match.index;
        quotes.push(token === "「" ? "」" : "』");
      } else if (quotes.length) {
        if (token === quotes[quotes.length - 1]) {
          quotes.pop();
          if (!quotes.length) ranges.push([start, match.index + 1]);
        }
      } else if (token !== "」" && token !== "』") {
        ranges.push([match.index, match.index + token.length]);
      }
    }
    if (quotes.length) ranges.push([start, text.length]);
    for (var word of new Set(words)) {
      if (!word) continue;
      var pos = 0;
      while ((pos = text.indexOf(word, pos)) !== -1) {
        if (ranges.length >= 200000) return null;
        ranges.push([pos, pos + word.length]);
        pos += word.length;
      }
    }
    if (words.length) ranges.sort(function (a, b) { return a[0] - b[0]; });
    var out = "", last = 0;
    for (var i = 0; i < ranges.length; i++) {
      var from = ranges[i][0], to = ranges[i][1];
      while (i + 1 < ranges.length && ranges[i + 1][0] <= to) {
        to = Math.max(to, ranges[++i][1]);
      }
      out += text.slice(last, from) + "\uE000" + spans.length + "\uE001";
      spans.push(text.slice(from, to));
      last = to;
    }
    return out + text.slice(last);
  }

  // 辞書の連鎖展開で巨大な文字列を生成しない。上限超過時は原文を維持。
  function restore(work, spans, dict, original) {
    var limit = Math.max(65536, original.length * 4);
    var parts = work.split(/(\uE000\d+\uE001)/);
    var size = 0;
    for (var i = 0; i < parts.length; i++) {
      if (i % 2) {
        parts[i] = spans[Number(parts[i].slice(1, -1))];
      } else if (parts[i]) {
        for (var pair of dict) {
          if (!pair[0] || !parts[i].includes(pair[0])) continue;
          var chunks = parts[i].split(pair[0]);
          if (size + parts[i].length + (chunks.length - 1) * (pair[1].length - pair[0].length) > limit) return original;
          parts[i] = chunks.join(pair[1]);
        }
      }
      size += parts[i].length;
      if (size > limit) return original;
    }
    var result = parts.join("");
    return result.trim() ? result : original;
  }

  // [正規表現, 置換] 上から順に適用。長い表現を先に置く。
  var LIGHT = [
    [/ご教示いただけますと幸いです/g, "教えて"],
    [/ご教示いただけますでしょうか/g, "教えて"],
    [/ご教示ください/g, "教えて"],
    [/ご教示いただけませんか/g, "教えて"],
    [/につきましては/g, "は"],
    [/につきまして/g, "について"],
    [/してしまいます/g, "する"],
    [/てしまいます/g, "る"],
    [/してしまう/g, "する"],
    [/ご存知のとおり[、,]?/g, ""],
    [/ご承知のとおり[、,]?/g, ""],
    [/周知のとおり[、,]?/g, ""],
    [/いうまでもなく[、,]?/g, ""],
    [/基本的に[、,]?/g, ""],
    [/一応[、,]/g, ""],
    [/まあ[、,]/g, ""],
    [/なんか[、,]/g, ""],
    [/させていただいております/g, "しています"],
    [/させていただきました/g, "しました"],
    [/させていただいて/g, "して"],
    [/というわけで/g, "ので"],
    [/わけですが/g, "が"],
    [/ものですが/g, "が"],
    [/ところですが/g, "が"],
    [/させていただくことになりました/g, "することになった"],
    [/どのような/g, "どんな"],
    [/そのような/g, "そんな"],
    [/このような/g, "こんな"],
    [/あのような/g, "あんな"],
    [/かということ/g, "か"],
    [/([ぁ-ん])ていただければと思います/g, "$1てほしい"],
    [/^すみません[、,]?/g, ""],
    [/([ぁ-ん])ていただけますと幸いです/g, "$1てほしい"],
    [/をいただけますと幸いです/g, "ほしい"],
    [/いただけますと幸いです/g, "ほしい"],
    [/([ぁ-ん])ていただけますと助かります/g, "$1て"],
    [/([ぁ-ん])ていただけると助かります/g, "$1て"],
    [/([ぁ-ん])ていただけますでしょうか/g, "$1て"],
    [/([ぁ-ん])ていただけないでしょうか/g, "$1て"],
    [/([ぁ-ん])ていただけませんか/g, "$1て"],
    [/([ぁ-ん])ていただけますか/g, "$1て"],
    [/([ぁ-ん])ていただければと思う/g, "$1てほしい"],
    [/([ぁ-ん])ていただきたい/g, "$1てほしい"],
    [/させてください/g, "する"],
    [/考慮に入れた/g, "考慮した"],
    [/考慮に入れて/g, "考慮して"],
    [/考慮に入れる/g, "考慮する"],
    [/場合においては/g, "場合は"],
    [/場合において/g, "場合"],
    [/るという形で/g, "ることで"],
    [/ということ/g, "こと"],
    [/ののでしょうか/g, "のか"],
    [/のでしょうか/g, "か"],
    [/でしょうか/g, "か"],
    [/([ぁ-しせ-ん])ることができます/g, "$1れる"],
    [/([ぁ-しせ-ん])ることができる/g, "$1れる"],
    // 挨拶・クッション言葉
    [/いつもお世話になっております[。\n]?/g, ""],
    [/お世話になっております[。\n]?/g, ""],
    [/お忙しいところ(恐れ入りますが|申し訳ありませんが|すみませんが)[、,]?/g, ""],
    [/恐れ入りますが[、,]?/g, ""],
    [/申し訳(ありません|ございません)が[、,]?/g, ""],
    [/すみませんが[、,]?/g, ""],
    [/よろしければ[、,]?/g, ""],
    [/もしよければ[、,]?/g, ""],
    [/可能であれば[、,]?/g, "可能なら"],
    [/ありがとうございます[。！!\n]?/g, ""],
    [/よろしくお願い(いたします|します)[。\n]?/g, ""],
    [/えっと[、,]?/g, ""],
    [/あの[、,](?=\s*\S)/g, ""],
    // 依頼表現の短縮
    [/していただけますと幸いです/g, "して"],
    [/していただければ幸いです/g, "して"],
    [/していただけると助かります/g, "して"],
    [/していただけますでしょうか/g, "して"],
    [/していただけないでしょうか/g, "して"],
    [/していただけませんか/g, "して"],
    [/していただけますか/g, "して"],
    [/してくださいませんか/g, "して"],
    [/について(詳しく)?(教えて|説明して)ください/g, "を説明して"],
    [/について(詳しく)?知りたいです/g, "を説明して"],
    [/ご確認(のほど)?(よろしく)?お願い(いたします|します)/g, "確認して"],
    [/ご確認ください/g, "確認して"],
    [/ご了承ください/g, "了承して"],
    [/ご覧ください/g, "見て"],
    [/お読みください/g, "読んで"],
    [/検討いただけますと幸いです/g, "検討して"],
    [/ようにしてください/g, "ようにして"],
    [/してください/g, "して"],
    [/して下さい/g, "して"],
    [/お願いいたします/g, "お願い"],
    [/お願いします/g, "お願い"],
    // 冗長な構文
    [/することができます/g, "できます"],
    [/することができる/g, "できる"],
    [/することが可能です/g, "可能"],
    [/することが可能/g, "可能"],
    [/ことができる/g, "できる"],
    [/ということになります/g, "になる"],
    [/という形になります/g, "になる"],
    [/という形で/g, "で"],
    [/のような形で/g, "のように"],
    [/といったような/g, "のような"],
    [/ではないでしょうか/g, "ではないか"],
    [/ではないかと思います/g, "ではないか"],
    [/だと思います/g, "と思う"],
    [/だと思われます/g, "と思われる"],
    [/かもしれません/g, "かもしれない"],
    [/必要があります/g, "必要"],
    [/する必要がある/g, "必要"],
    [/することが重要です/g, "が重要"],
    [/ことによって/g, "ことで"],
    [/ことにより/g, "ことで"],
    [/における/g, "の"],
    [/においては/g, "では"],
    [/において/g, "で"],
    [/に関しては/g, "は"],
    [/に関して/g, "の"],
    [/に関する/g, "の"],
    [/に対しては/g, "には"],
    [/に対して/g, "に"],
    [/に対する/g, "への"],
    [/によっては/g, "では"],
    [/によって/g, "で"],
    [/のために/g, "のため"],
    [/ために/g, "ため"],
    [/まず最初に/g, "まず"],
    [/最初にまず/g, "まず"],
    [/あらかじめ事前に/g, "事前に"],
    [/事前にあらかじめ/g, "事前に"],
    [/それぞれ各/g, "各"],
    [/しっかりと/g, "しっかり"],
    [/たいと思います/g, "たい"],
    [/たいと考えています/g, "たい"],
    [/したいです/g, "したい"],
    [/してほしいです/g, "してほしい"],
    // 丁寧語の簡略化
    [/させていただきます/g, "します"],
    [/させていただく/g, "する"],
    [/していただきたい/g, "してほしい"],
    [/いただきたい/g, "ほしい"],
    [/いただきます/g, "もらいます"],
    [/いただく/g, "もらう"],
    [/ています/g, "ている"],
    [/ております/g, "ている"],
    [/でございます/g, "である"],
    [/ございます/g, "ある"],
    [/ございました/g, "あった"],
    [/となります/g, "になる"],
    [/となりました/g, "になった"],
    [/となっています/g, "になっている"],
    [/いたします/g, "します"],
    [/いたしました/g, "しました"],
    [/拝見しました/g, "見ました"],
    [/ですので/g, "なので"],
    [/ですから/g, "だから"],
    [/ですが/g, "だが"],
    [/ですけど/g, "だけど"],
  ];

  var BALANCED = [
    [/ような形/g, "形"],
    [/についての/g, "の"],
    [/についても/g, "も"],
    [/について、/g, "、"],
    [/について/g, ""],
    [/できるだけ/g, ""],
    [/あまり(?=[一-龯ぁ-んァ-ヶ])/g, ""],
    [/るような/g, "る"],
    [/のような(?=[一-龯])/g, "の"],
    [/なお、/g, ""],
    [/最終的には/g, "最終的に"],
    [/その代わりとして/g, "代わりに"],
    [/その代わりに/g, "代わりに"],
    [/合意がなされました/g, "合意した"],
    [/合意がなされた/g, "合意した"],
    [/が行われました/g, "した"],
    [/が行われた/g, "した"],
    [/が出されました/g, "が出た"],
    [/べきである/g, "べき"],
    [/([一-龯])の方(?=[で、。はがをに])/g, "$1"],
    [/ちょっと/g, ""],
    [/されました/g, "された"],
    [/れました/g, "れた"],
    [/ていました/g, "ていた"],
    [/いました/g, "いた"],
    [/を実施すること/g, "実施"],
    // ご〜 の除去（頻出語のみ）
    [/ご(確認|検討|連絡|相談|質問|意見|提案|案内|希望|要望|指摘|理解|協力|対応|入力|選択|利用|使用|回答|報告|共有|参加|登録|購入|予約|注文)/g, "$1"],
    // 助詞句の短縮
    [/については/g, "は"],
    [/としては/g, "は"],
    [/というのは/g, "は"],
    [/というものは/g, "は"],
    [/という(?=[一-龯])/g, ""],
    [/ができます/g, "できる"],
    [/ができる/g, "できる"],
    // サ変動詞の圧縮
    [/を実施します/g, "実施"],
    [/を実施する/g, "実施"],
    [/を実施して/g, "実施して"],
    [/を行います/g, "します"],
    [/を行う/g, "する"],
    [/を行って/g, "して"],
    [/を行い/g, "し"],
    // 文末の丁寧語（頻出動詞のみ辞書化）
    [/します/g, "する"],
    [/しました/g, "した"],
    [/しません/g, "しない"],
    [/あります/g, "ある"],
    [/ありました/g, "あった"],
    [/ありません/g, "ない"],
    [/なります/g, "なる"],
    [/なりました/g, "なった"],
    [/できます/g, "できる"],
    [/できました/g, "できた"],
    [/思います/g, "思う"],
    [/考えます/g, "考える"],
    [/使います/g, "使う"],
    [/見ます/g, "見る"],
    [/書きます/g, "書く"],
    [/読みます/g, "読む"],
    [/行きます/g, "行く"],
    [/来ます/g, "来る"],
    [/入ります/g, "入る"],
    [/出ます/g, "出る"],
    [/ください(?=[。\n])/g, ""],
    [/お願い(?=[。\n])/g, ""],
    [/です(?=[。\n])/g, ""],
    [/である(?=[。\n])/g, ""],
    [/かもしれない/g, "かも"],
    [/している/g, "してる"],
    [/している/g, "してる"],
  ];

  var MAX = [
    [/とても/g, ""],
    [/すごく/g, ""],
    [/本当に/g, ""],
    [/ちょっと/g, ""],
    [/ぜひ/g, ""],
    // 助詞削除（意味役割の大きい に/で/と/の/か は残す）
    [/([一-龯ぁ-んァ-ヶーA-Za-z0-9])は(?=[一-龯ぁ-んァ-ヶーA-Za-z0-9])/g, "$1"],
    [/([一-龯ぁ-んァ-ヶーA-Za-z0-9])が(?=[一-龯ぁ-んァ-ヶーA-Za-z0-9])/g, "$1"],
    [/([一-龯ぁ-んァ-ヶーA-Za-z0-9])を(?=[一-龯ぁ-んァ-ヶーA-Za-z0-9])/g, "$1"],
    [/([一-龯ぁ-んァ-ヶーA-Za-z0-9])も(?=[一-龯ぁ-んァ-ヶーA-Za-z0-9])/g, "$1"],
    [/([一-龯ぁ-んァ-ヶーA-Za-z0-9])へ(?=[一-龯ぁ-んァ-ヶーA-Za-z0-9])/g, "$1に"],
    [/[。、]/g, ""],
  ];

  function applyRules(text, rules) {
    var out = text;
    for (var i = 0; i < rules.length; i++) out = out.replace(rules[i][0], rules[i][1]);
    return out;
  }

  function cleanup(text, level) {
    var out = text
      .replace(/(?<![ \t])[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/^[、,]\s*/gm, "")
      .replace(/。{2,}/g, "。")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/ +([.,!?])/g, "$1")
      .replace(/^ +/gm, "")
      .trim();
    if (level !== "light") out = out.replace(/\n{2,}/g, "\n");
    return out;
  }

  var ENGLISH = [
    [/\bI would like you to\b/gi, ""],
    [/\bI want you to\b/gi, ""],
    [/\bCould you please\b/gi, ""],
    [/\bCan you please\b/gi, ""],
    [/\bplease\b/gi, ""],
    [/\bin order to\b/gi, "to"],
    [/\bdue to the fact that\b/gi, "because"],
    [/\bat this point in time\b/gi, "now"],
    [/\ba large number of\b/gi, "many"],
    [/\bis able to\b/gi, "can"],
    [/\bare able to\b/gi, "can"],
    [/\bmake sure to\b/gi, ""],
    [/\bThank you very much\.?/gi, ""],
    [/\bThanks in advance\.?/gi, ""],
    [/\bI hope this (email|message) finds you well\.?/gi, ""],
    [/\bjust\b/gi, ""],
    [/\breally\b/gi, ""],
    [/\bvery\b/gi, ""],
    [/\bbasically\b,?/gi, ""],
    [/\bactually\b,?/gi, ""],
  ];

  function compress(text, level, options) {
    level = level || "balanced";
    options = options || {};
    text = String(text);
    if (/[\uE000-\uE003]/.test(text)) return text;
    var protectedSpans = [];
    var words = options.protectWords || [];
    var dict = options.customDict || [];
    if (text.length * (words.length + dict.length) > 50000000) return text;
    var masked = mask(text, words, protectedSpans);
    if (masked === null) return text;
    var work = masked;
    work = applyRules(work, LIGHT);
    work = applyRules(work, ENGLISH);
    // 重複文の削除（同じ文が2回以上出たら2回目以降を消す）
    if (level !== "light") {
      var seen = new Set();
      work = work.split(/(?<=[。！？.!?\n])/).filter(function (sentence) {
        var key = sentence.trim();
        if (key.length < 8 || /[0-9０-９]/.test(key)) return true;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).join("");
    }
    if (level === "balanced" || level === "max") work = applyRules(work, BALANCED);
    if (level === "max") {
      var keep = [];
      work = work.replace(/ではない|ては(?:いけ|なら)|(?<=[0-9０-９])[。、はがをも](?=[0-9０-９])|とともに|にもかかわらず|ながら|でも|もの|ことも/g, function (m) {
        keep.push(m);
        return "\uE002" + (keep.length - 1) + "\uE003";
      });
      work = applyRules(work, MAX);
      work = work.replace(/\uE002(\d+)\uE003/g, function (_, i) { return keep[Number(i)]; });
    }
    work = cleanup(work, level);
    if (!work || work.length >= masked.trim().length) work = masked.trim();
    return restore(work, protectedSpans, dict, text);
  }

  // トークン数の概算（日本語: 約1.4文字/token、英数: 約4文字/token を基準にした推定）
  function estimateTokens(text) {
    var ja = (text.match(/[ぁ-んァ-ヶ一-龯ー]/g) || []).length;
    var rest = text.length - ja;
    return Math.round(ja / 1.4 + rest / 4);
  }

  var api = { compress: compress, estimateTokens: estimateTokens };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.JaTokenTrim = api;
})(typeof self !== "undefined" ? self : this);
