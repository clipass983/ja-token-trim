// 日本語プロンプト圧縮エンジン（ルールベース、ローカル処理）
// level: "light" | "balanced" | "max"
// 保護対象: コードブロック / インラインコード / URL / メールアドレス
(function (root) {
  "use strict";

  // メール候補を同じ単語の各文字から再試行しない。
  var PROTECT_RE = /^([ \t]*(?:(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]))[ \t]*)*)(~{3,}|`{3,})|^(?: {4}|\t)[^\r\n]*|`+|https?:\/\/[^\s「」『』"“”`]+|(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+|[「」『』"“”]/gim;

  // Opening delimiter has already been consumed. Scan each run only once.
  function codeEnd(text, offset, delimiter, prefix) {
    if (prefix !== undefined) {
      // A closing fence must be at the same blockquote depth.
      var depth = prefix.split(">").length;
      var close = /^ {0,3}$/.test(prefix) ? /^( {0,3})(~+|`+)[ \t]*$/gm : /^([ \t>]*)(~+|`+)[ \t]*$/gm;
      close.lastIndex = offset;
      var line;
      while ((line = close.exec(text))) {
        if (line[2][0] === delimiter[0] && line[2].length >= delimiter.length &&
            line[1].split(">").length === depth) return close.lastIndex;
      }
      return text.length;
    }
    var runs = delimiter[0] === "~" ? /~+/g : /`+/g;
    runs.lastIndex = offset;
    var match;
    while ((match = runs.exec(text))) {
      if (match[0].length === delimiter.length) return runs.lastIndex;
    }
    return text.length;
  }

  // 辞書や保護語とコード等で同じマーカーを二重に割り当てない。
  function mask(text, words, spans) {
    var ranges = [], guard = /いただ|お願い/.test(text) && /に|から/.test(text);
    var collect = words.length || guard;
    var out = "", last = 0, pending = -1;
    function protect(from, to) {
      if (collect) ranges.push([from, to]);
      else merge(from, to);
    }
    function merge(from, to) {
      if (pending < 0 || from > last) {
        if (pending >= 0) spans.push(text.slice(pending, last));
        out += text.slice(last, from) + "\uE000";
        pending = from;
      }
      last = Math.max(last, to);
    }
    var closingQuote = { "「": "」", "『": "』", "“": "”", '"': '"' };
    var quotes = [], start, searchBudget = 50000000;
    // An indented line is protected as a unit, but Japanese quotes can
    // cross its boundaries. Fenced blocks remain opaque.
    function quote(token, from, to) {
      if (quotes.length && token === quotes[quotes.length - 1]) {
        quotes.pop();
        if (!quotes.length) protect(start, to);
      } else if (closingQuote[token]) {
        if (!quotes.length) start = from;
        quotes.push(closingQuote[token]);
      }
    }
    var re = new RegExp(PROTECT_RE), match;
    while ((match = re.exec(text))) {
      var token = match[0];
      if (/^[`「」『』“”"]/.test(token) && text[match.index - 1] === "\\") {
        var slash = match.index;
        while (text[slash - 1] === "\\") slash--;
        if ((match.index - slash) % 2) {
          // The escape consumes only the first tick of a possible run.
          if (token[0] === "`") re.lastIndex = match.index + 1;
          continue;
        }
      }
      if (match[2] || token[0] === "`") {
        re.lastIndex = codeEnd(text, re.lastIndex, match[2] || token, match[1]);
      }
      if (!match[2] && /^(?: {4}|\t)/.test(token)) {
        if (!quotes.length) protect(match.index, re.lastIndex);
        // Ignore delimiters inside string literals in indented code.
        var literal = "";
        for (var mark of token.matchAll(/\\.|["'`「」『』]/g)) {
          if (literal) {
            if (mark[0] === literal) literal = "";
            continue;
          }
          if (/^["'`]$/.test(mark[0])) {
            literal = mark[0];
            continue;
          }
          quote(mark[0], match.index, re.lastIndex);
        }
      } else if (closingQuote[token] || /^[」』”]$/.test(token)) {
        quote(token, match.index, re.lastIndex);
      } else if (!quotes.length) {
        protect(match.index, re.lastIndex);
      }
    }
    if (quotes.length) protect(start, text.length);
    // A possible に/から-marked actor can precede a long object or a line
    // wrap. Ignore punctuation inside scanner spans and common adverbials.
    // Mask the auxiliary so none of the direct request rules can fire.
    if (guard) {
      var actor = false, cursor = 0, scanned = ranges.length;
      var tokens = /[。！？!?]|(?<!最初|最後|事前|簡潔|詳細|具体的|丁寧|よう|せず|過去|の前|特|実際|さら)(?!(?<=以外)には)に(?!ついて|基づ|関し)|から|お願い|いただ(?:け(?:ますと幸いです|れば幸いです|ないでしょうか)?|きた)/g;
      for (var m of text.matchAll(tokens)) {
        while (cursor < scanned && ranges[cursor][1] <= m.index) cursor++;
        if (cursor < scanned && ranges[cursor][0] <= m.index) continue;
        if (m[0] === "に" || m[0] === "から") actor = true;
        else if (m[0] === "お願い" || m[0].startsWith("いただ")) {
          if (actor) protect(m.index, m.index + m[0].length);
        } else actor = false;
      }
    }
    for (var word of new Set(words)) {
      if (!word) continue;
      var pos = 0;
      while ((pos = text.indexOf(word, pos)) !== -1) {
        searchBudget -= word.length;
        if (searchBudget < 0 || ranges.length >= 200000) return null;
        ranges.push([pos, pos + word.length]);
        pos++; // Include overlapping occurrences.
      }
    }
    if (collect) ranges.sort(function (a, b) { return a[0] - b[0]; });
    for (var range of ranges) merge(range[0], range[1]);
    if (pending >= 0) spans.push(text.slice(pending, last));
    return out + text.slice(last);
  }

  // 辞書の連鎖展開で巨大な文字列を生成しない。上限超過時は原文を維持。
  function restore(work, spans, dict, original, masked, changes) {
    var limit = Math.max(65536, original.length * 4);
    // Rules never consume or reorder the reserved separator.
    if (!dict.length && work === masked) return original;
    var marker = /(\uE000)/;
    var parts = work.split(marker);
    var size = 0;
    for (var i = 0; i < parts.length; i++) {
      if (i % 2) {
        parts[i] = spans[(i - 1) / 2];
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
    if (result.length >= original.length || !result.trim()) return original;
    if (changes) {
      var source = masked.split(marker);
      var index = 0;
      for (var j = 0; j < parts.length; j++) {
        if (j % 2) index += parts[j].length;
        else {
          if (source[j] !== parts[j]) recordChanges(source[j], parts[j], index, changes);
          index += source[j].length;
        }
      }
    }
    return result;
  }

  function recordChanges(before, after, index, changes) {
    var lines = before.split("\n"), output = after.split("\n");
    if (lines.length !== output.length) {
      changes.push({ before, after, index });
      return;
    }
    for (var i = 0; i < lines.length; i++) {
      if (lines[i] !== output[i]) changes.push({ before: lines[i], after: output[i], index });
      index += lines[i].length + 1;
    }
  }

  // [正規表現, 置換] 上から順に適用。長い表現を先に置く。
  // Only shorten complete requests. In particular, leave くださいません and
  // いただけますかどうか intact. Keep the verb's own て/で conjugation.
  var REQUEST = /(?:いただけ(?:ますでしょうか|ないでしょうか|ませんか|ますか|ますと(?:幸いです|助かります)|ると(?:助かります|幸いです)|れば(?:幸いです|幸いでございます|助かります|と思います|と存じます))|いただきたく存じます|いただけますと幸いでございます|くださいませんか|[く下]ださい)(?=$|[。！？!?\r\n])/g;
  var ACTION = "確認|検討|連絡|相談|提案|案内|指摘|協力|対応|入力|選択|利用|使用|回答|報告|共有|参加|登録|購入|予約|注文|説明|返信|提出|送付|参照|記入|指定|修正|注意|了承|理解";
  function requestAfter(prefix) {
    // Causatives can ask for permission even without a named actor.
    return new RegExp(prefix + "(?!(?<=[わかがさたなばまら]せて)(?:いただ|くださいませんか))" + REQUEST.source, "g");
  }

  // Require a comma and Japanese prose after the opening. Keep list markers.
  var POLITE_OPENING = [/^((?:[-+*] |\d+[.)] )?)(?:お忙しいところ|ご多忙のところ)?大変(?:恐縮ですが|恐れ入りますが|お手数ですが)、(?=[ぁ-んァ-ヶ一-龯])/gm, "$1"];

  var LIGHT = [
    POLITE_OPENING,
    [/(^|[。！？])(?:いつも)?お世話になっております(?:。|(?=$|\r?\n))/gm, "$1"],
    [/(^|[。！？])(?:(?:お忙しいところ|ご多忙のところ)?(?:恐れ入りますが|申し訳(?:ありません|ございません)が|すみませんが|恐縮ですが)|お手数(?:ですが|をおかけしますが|をおかけいたしますが))[、,]?/gm, "$1"],
    [/^(?:すみません|えっと|あの|まあ)[、,]/gm, ""],
    [/可能であれば/g, "可能なら"],
    [/(^|[。！？\n])(?:どうぞ)?(?:何卒)?よろしくお願い(?:いたします|申し上げます|します)(?:。|(?=$|\r?\n))/gm, "$1"],
    [/(^|[。！？\n])ありがとうございます(?:[。！!]|(?=$|\r?\n))/gm, "$1"],
    [requestAfter("ご教示"), "教えて"],
    [requestAfter("ご覧"), "見て"],
    [requestAfter("お読み"), "読んで"],
    [requestAfter("ご(" + ACTION + ")"), "$1して"],
    [new RegExp("ご(" + ACTION + ")(?:のほど)?(?:、)?(?:何卒)?(?:よろしく)?お願い(?:いたします|します|申し上げます)(?=$|[。！？!?\\r\\n])", "g"), "$1して"],
    [/ご(意見|感想|助言|回答)をいただけ(?:ますと幸いです|れば幸いです|ると助かります)(?=$|[。！？!?\r\n])/g, "$1をください"],
    [requestAfter("(て|んで|いで)"), "$1"],
    [/^(?:ちょっと)?教えていただきたいのですが、/gm, "質問です。"],
    [/(?<![わかがさたなばまら]せ)(て|んで|いで)いただきたい/g, "$1ほしい"],
    [/お願い(?:いたします|申し上げます)(?=$|[。！？!?\r\n])/g, "お願いします"],
    [/につきまして/g, "について"],
    [/どのような/g, "どんな"],
    [/([こそあ])のような/g, "$1んな"],
    [/どのように/g, "どう"],
    [/考慮に入れ(た|て)/g, "考慮し$1"],
    [/考慮に入れる/g, "考慮する"],
    [/場合において(は|も)/g, "場合$1"],
    // おいて can be 置いて in a request or prohibition, not a location marker.
    [/において(?=[はも]、)/g, "で"],
    [/([一-龯ァ-ヶー]{2})することができ(る|ます|ない|ません)/g, "$1でき$2"],
    [/必要があります(?=$|[。！？!?\r\n])/g, "必要がある"],
    [/ことによって(?!は)|ことにより(?=、)/g, "ことで"],
    [/まず最初に|最初にまず/g, "まず"],
    [/あらかじめ事前に|事前にあらかじめ/g, "事前に"],
    // Only known サ変 nouns take します here (見させて → 見します is invalid).
    [new RegExp("(" + ACTION + "|質問|調査|作成)させていただき(ます|ました)", "g"), "$1し$2"],
    [/(て|(?:読|頼|進|済|含|組|込|選|学|呼|遊|望|住)んで|(?:急|泳|継|注)いで)おります/g, "$1います"],
    [/でございます/g, "です"],
    [/いたします/g, "します"],
    [/いたしました/g, "しました"],
    [/拝見しました/g, "見ました"],
    [/のでしょうか(?=$|[。！？!?\r\n])/g, "のか"],
    [/([るいだた])でしょうか(?=$|[。！？!?\r\n])/g, "$1か"],
    [/かどうかについても/g, "かどうかも"],
    [/のかということを/g, "のかを"],
    [/([るたいう])ということを/g, "$1ことを"],
    [/([るたいう])ということについて/g, "$1ことについて"],
    [/であるということ/g, "であること"],
    [/([るたつ])ような形で/g, "$1ように"],
    [/という形になります/g, "となります"],
    [/([るい])と考えています/g, "$1と思う"],
    [/([るい])と思っているのですが/g, "$1と思うのですが"],
    [/([るい])のではないかと思っている/g, "$1のではないかと思う"],
    [/([るい])のではないかと考えている/g, "$1のではないかと考える"],
    [/([るいたう])のですが、/g, "$1が、"],
    [/といったような/g, "といった"],
    [/かということについて/g, "かについて"],
    [/([るうた])という形で合意/g, "$1ことで合意"],
    [/という意見が出されました/g, "との意見が出た"],
    [/という指摘がありました/g, "との指摘があった"],
    [/([るい])という状況です/g, "$1状況です"],
  ];

  // について can also mean arriving or taking up a position.
  var topic = "(結果|契約案|宛名|対策|議事録|サービス|条項|物価|仕様|予算|計画|課題|内容|方法|制度|費用|方針|作成|距離|画像|時期|用語|広告費|回答|変更|手順|条件|原因|影響|詳細|問題|料金|価格)について";
  var BALANCED = [
    [/^(?:お疲れさま|お疲れ様)です。/gm, ""],
    [/(起動|実行|設定|登録|確認)するための手順/g, "$1手順"],
    [/(採用|適用|変更|利用)しません(?=。|$)/g, "$1しない"],
    [/を含めません(?=。|$)/g, "を含めない"],
    [/という話でしたが、/g, "との話だったが、"],
    [/とのことでした(?=。|$)/g, "とのことだった"],
    [/かどうかです(?=。|$)/g, "かどうか"],
    [/あるそうです(?=。|$)/g, "あるそうだ"],
    [/足りていません(?=。|$)/g, "足りていない"],
    [/(利用者|参加者|申請者)に対して(?=[一-龯])/g, "$1に"],
    [/(再現|一致|動作|起動)するかどうか確認/g, "$1するか確認"],
    [/(通常便|速達便|宅配便)でしたら/g, "$1なら"],
    [/を含めて(?=\d+日間)/g, "を含む"],
    [/(プレビュー|実行|作成|保存|登録)の時点で/g, "$1時点で"],
    [/気になっている点/g, "気になる点"],
    // Only use を for transitive actions. Keep passive subjects separate.
    [/([一-龯ァ-ヶー]{2})について(?=(?:再)?(?:検討|分析|調査)(?:を実施し|を行う|し))/g, "$1を"],
    [/(こと|[一-龯]{2})について考察して/g, "$1を考察して"],
    [/([一-龯]{2})について協議が行われました(?=。|$)/g, "$1を協議した"],
    [/(考慮|仮定|想定)した場合、/g, "$1すれば、"],
    [/(表示|利用|接続|使用|変更|実行|印刷|保存|起動|操作)した場合も(?=鮮明|同様|正常|有効)/g, "$1しても"],
    [/(前倒し|延期|変更|移行)を実施することについては/g, "$1には"],
    [/(増加|減少|低下|発生|上昇|悪化|変化)している原因として考えられることを考察して/g, "$1している原因の候補を考察して"],
    [/([一-龯]{2})傾向にある状況です(?=。|$)/g, "$1傾向だ"],
    [/という形で(増加|減少|推移|変化)している/g, "と$1している"],
    [/の範囲内に限定/g, "の範囲に限定"],
    [/の担当者の方で、/g, "の担当者で、"],
    [/どれくらいの時間がかかるのか(?=。|$)/g, "どれくらい時間がかかるか"],
    [/ターゲットとしては、/g, "対象としては、"],
    [/できるだけ(?=平易な|分かりやすい)/g, "極力"],
    // Topic frames and indirect questions. Keep additive も and contrastive は.
    [/(のか|こと)についても(?=、|説明|教え)/g, "$1も"],
    [/のかについて、(?=[^。！？\n\uE000]{0,32}説明して)/g, "のか、"],
    [/([一-龯ァ-ヶー]{2})についても(?=教えて|説明して)/g, "$1も"],
    [/([一-龯ァ-ヶー]{2})を、(?=[一-龯ぁ-んァ-ヶ])/g, "$1を"],
    [/([一-龯ァ-ヶー]{2})は、(?=[一-龯ァ-ヶ])/g, "$1は"],
    [new RegExp(topic + "、(?!(?:詳しく)?(?:教えて|説明して))", "g"), "$1に関し、"],
    [/(色|味|金|言葉|時間|人|気)使いについては、/g, "$1使いは、"],
    [/ばよいのか、/g, "ばよいか、"],
    // Compact predicate and purpose clauses.
    [/することが(望ましい|重要)/g, "するのが$1"],
    [/(集計|計算|検索|表示|取得|出力|変換|保存|処理)できるような(?=関数|方法|仕組み|ツール|機能)/g, "$1できる"],
    [/べきであるとの/g, "べきとの"],
    [/(発売|公開|開催|実施|開始|販売|導入|提出|発表|出発)する予定の/g, "$1予定の"],
    [/(崩|漏|壊|切|途切|外|遅|流|破|汚|ず)れることがないように/g, "$1れないように"],
    [/(まとめ|置き換え|教え|伝え|調べ|比べ|答え|述べ|挙げ)るようにして(?=。|$)/g, "$1て"],
    [/(表示|保存|記録|通知|送信|反映)されるようにして(?=。|$)/g, "$1されるように"],
    [/([一-龯]{2})についてお詫びをする/g, "$1を詫びる"],
    [/(自炊|運動|勉強|仕事|練習)をする(?=時間|余裕|必要)/g, "$1する"],
    [/(処理|作業|検査|調査|実験)を実施している(?=のか)/g, "$1をしている"],
    [/質問をしますので、/g, "質問するので、"],
    [/([一-龯]{2})について質問させて(?=。|$)/g, "$1について質問"],
    [/に基づいて、/g, "に基づき、"],
    [/に対してどんな影響を与えているのか/g, "にどんな影響を与えているのか"],
    [/の立場から見た場合に(?=[一-龯ァ-ヶ])(?!限)/g, "の立場で見ると"],
    [/(ている|ていた|ない)にもかかわらず、/g, "$1のに、"],
    [/(^|[。！？\n])一方で、/g, "$1一方、"],
    [/([来今先])週の([月火水木金土日])曜日(?!日|時|間)/g, "$1週$2曜"],
    [/アプリケーション(?=を開発|の画面|を起動|をインストール)/g, "アプリ"],
    // Avoid abbreviating part of a compound name or model number.
    [/(?<![一-龯ァ-ヶーA-Za-z0-9Ａ-Ｚａ-ｚ０-９])スマートフォン(?![一-龯ァ-ヶーA-Za-z0-9Ａ-Ｚａ-ｚ０-９])/g, "スマホ"],
    [/(?<![一-龯])使用するため/g, "使うため"],
    [/(?<![一-龯])使用されている/g, "使われている"],
    [/(?<![一-龯])使用して(?=。|$)/g, "使って"],
    // ついて can mean following someone or arriving at a destination.
    [new RegExp(topic + "は(?=、|[ \\t一-龯ァ-ヶ])(?!駄目|ダメ|行け|成ら)", "g"), "$1は"],
    [/について、?(詳しく)?教えて/g, "を$1教えて"],
    [/(?<!私|彼|彼女|あなた|先生|さん)について、?(詳しく)?説明して/g, "を$1説明して"],
    [/その代わりとして/g, "代わりに"],
    [/合意がなされました/g, "合意した"],
    [/が行われました/g, "が行われた"],
    [/が出されました/g, "が出た"],
    [/べきである(?=$|[。！？!?\r\n]|という)/g, "べき"],
    [/([てで])いました/g, "$1いた"],
    [/([てで])います/g, "$1いる"],
    [/されました/g, "された"],
    [/(?<!の)(確認|検討|調査|分析|対応|処理|テスト|作業|実験)を実施(?=する|し)/g, "$1"],
    [/(?<!の)(確認|検討|調査|分析|対応|処理|テスト|作業|実験)を行う/g, "$1する"],
    [/(?<!の)(確認|検討|調査|分析|対応|処理|テスト|作業|実験)を行い、/g, "$1し、"],
    [new RegExp("(?<!ご)(" + ACTION + "|分析|翻訳|作成|処理|調査)します", "g"), "$1する"],
    [new RegExp("(?<!ご)(" + ACTION + "|分析|翻訳|作成|処理|調査)しました", "g"), "$1した"],
    [new RegExp("(?<!ご)(" + ACTION + "|分析|翻訳|作成|処理|調査)しません(?!でした|ように)", "g"), "$1しない"],
    [/([一-龯ァ-ヶー])するようにして(?=$|[。！？!?\r\n])/g, "$1して"],
    [/(食べ|調べ|述べ|伝え|答え|教え|変え|考え|見|比べ|まとめ|求め)ることができる/g, "$1られる"],
    [/できるだけ(?=簡潔に|丁寧に|詳しく|分かりやすく|短く|早く)/g, "極力"],
    [/ありませんでした/g, "なかった"],
    [/ありません(?!ように)/g, "ない"],
    [/あります(?!ように)/g, "ある"],
    [/ありました/g, "あった"],
    [/なります(?!ように)/g, "なる"],
    [/なりました/g, "なった"],
    [/できます(?!ように)/g, "できる"],
    [/できました/g, "できた"],
    [/思います/g, "思う"],
    [/考えます/g, "考える"],
    [/([一-龯ァ-ヶーい])です(?=$|[。\r\n])/g, "$1"],
    [/かもしれない(?=$|[。\r\n])/g, "かも"],
    [/かもしれません(?=$|[。\r\n])/g, "かも"],
    // Complete requests, greetings and reported speech. Keep question and hearsay markers.
    [/ご(協力|対応|参加|連絡|支援|回答|返信|確認|出席|紹介|案内|指摘|提供)ありがとうございました(?=。|$)/g, "ご$1に感謝"],
    [/をお願いできるでしょうか(?=。|[？?]|$)/g, "をお願いできるか"],
    [/(お越し|お送り|お読み|お答え|ご確認|ご対応|ご連絡|ご参加)いただくことは可能でしょうか(?=。|[？?]|$)/g, "$1いただけるか"],
    [/ご(提示|記載|記入|提出|持参|用意|準備|報告|確認|連絡)ください(?=。|$)/g, "$1して"],
    [/ないようにお願いします(?=。|$)/g, "ないように"],
    [/(て|んで|いで)おりません(?=。|$)/g, "$1いない"],
    [/がございました(?=。|$)/g, "があった"],
    [/という(報告|連絡|意見|指摘|回答|説明|話)があった/g, "との$1があった"],
    // Preserve tense, aspect, polarity and the scope of conditional clauses.
    [/(比較|確認|使用|利用|変更|実行|保存|登録|送信|表示|操作|削除)することはできません(?=。|$)/g, "$1できません"],
    [/を(止め|変え|使い分け|続け|食べ|開け|受け|調べ)ることができなくなる/g, "を$1られなくなる"],
    [/(?<!の)(確認|調査|検討|分析|比較|検索|計算|照会)をしましたところ、/g, "$1したところ、"],
    [/(終わ|決ま|変わ|分か|わか|見つか|集ま)りましたら、/g, "$1ったら、"],
    [/([てで])しまいました(?=。|$)/g, "$1しまった"],
    [/([てで])みました(?=。|$)/g, "$1みた"],
    [/ている(?=場合|ところ|ため|ので|ように|可能性|状況|点[がはを])/g, "てる"],
    [/(?<!ご)(除外|手配|用意|実施|実行|送信|通知|保存|削除|開始|終了|更新|変更|登録|記録|作成|表示|設定)します(?=。|$)/g, "$1する"],
    [/できるようにします(?=。|$)/g, "できるようにする"],
    [/ようなのですが、/g, "ようだが、"],
    [/ところですので、/g, "ところなので、"],
    [/([0-9０-９](?:日|時|月|年|人|名|件|枚|台|回))でしたら(?=、|[一-龯ァ-ヶ0-9])/g, "$1なら"],
    [/(ご相談|ご依頼|ご連絡|ご指摘|ご質問|ご注文)いただきました件(?=、|について|は|で|を|の|。|$)/g, "$1いただいた件"],
    [/(時間|日数|費用|料金|分|秒|円)かかります(?=。|$)/g, "$1かかる"],
    [/(でも|範囲で)構いません(?=。|$)/g, "$1構わない"],
  ];

  // Short prompt forms only. Arbitrary は/が/も may be part of a word.
  var MAX = [
    // Short prompt headings, compact spellings and sentence-final requests.
    [/(^|[。！？\n])以下の([一-龯ァ-ヶーの]{2,20})に関し、/g, "$1下記$2："],
    [/(^|[。！？\n])以下の(?=[一-龯ァ-ヶ])/g, "$1下記"],
    [/(^|[。！？\n])(また|なお|特に|まず|例えば|一方|最終的には)、(?=[一-龯ァ-ヶ])/g, "$1$2"],
    [/(き|し|に|て|か|で|は)、(?=(?:極力|具体例|要点を|段階的に|全体的に|あまり|次回までに|新しい|当初の))/g, "$1"],
    [/([一-龯ァ-ヶー][でがもはに]|って|して|けて|ので|のに|には|とは|では|ても|ているが|あるが|思うが|ように|として|どうかも)、(?=[一-龯ァ-ヶ])/g, "$1"],
    [/(配置|分析|検討|比較|確認|整理|調査)し、(?=[ァ-ヶ一-龯])/g, "$1し"],
    [/(要約|説明|分析|考察|翻訳|作成|修正|検討|回答|提示|提案|記載|表示|整理|比較|列挙)して(?=。|$)/g, "$1"],
    [/(かどうかも?、?)意見をください(?=。|$)/g, "$1意見求む"],
    [/(?<!を)(対応|確認|検討|調査|準備|練習|保存|保護)するのが重要/g, "$1が重要"],
    [/([一-龯]{2})することで合意した(?=。|$)/g, "$1することで合意"],
    [/([一-龯]{2})することになった(?=。|$)/g, "$1することに"],
    [/との意見が出た(?=。|$)/g, "との意見あり"],
    [/との指摘があった(?=。|$)/g, "との指摘あり"],
    [/([一-龯]{2})について質問(?=。|$)/g, "$1の質問"],
    [/(ている|ない|する)という方々を想定/g, "$1人々を想定"],
    [/([るい])という手軽さ/g, "$1手軽さ"],
    [/の立場で見ると/g, "から見ると"],
    [/分かりやすい/g, "分かり易い"],
    [/だいたいどれくらい時間がかかるか。/g, "概算所要時間は？"],
    [/申し込み(?=[がをはとのも、。欄先期限ァ-ヶ]|$)/g, "申込"],
    [/取り組み(?=[がをはとのも、。]|$)/g, "取組"],
    [/ナビゲーションメニュー/g, "ナビメニュー"],
    [/電子レンジで温める/g, "レンジで温める"],
    [/を交えながら説明(?=。|$)/g, "を交え説明"],
    [/の例を示す場合は/g, "の例を示す際は"],
    [/(確認|検査|調査|準備|開発|研究|試験)のための(期間|時間|費用|予算)/g, "$1用$2"],
    [/必要がある(?=。|$)/g, "必要あり"],
    [/([一-龯ァ-ヶー])を(確認|検討|分析|説明|要約|翻訳|作成|修正|使用|表示)して(?=$|[。！？!?\r\n])/g, "$1$2して"],
    [/ている/g, "てる"],
    [/ようにして(?=$|[。！？!?\r\n])/g, "ように"],
    [/。(?=$|\r?\n)/g, ""],
  ];

  function applyRules(text, rules) {
    var out = text;
    for (var i = 0; i < rules.length; i++) out = out.replace(rules[i][0], rules[i][1]);
    return out;
  }

  var ENGLISH = [
    [/^(?:Could you please|Can you please|Please)[ \t]+(?=[a-z])/gim, ""],
    [/\bin order to\b/gi, "to"],
    [/\bdue to the fact that\b/gi, "because"],
    [/\bat this point in time\b/gi, "now"],
  ];

  var chat = ["ありがとうございます", "よろしくお願いします"];
  var email = chat.concat(["お疲れ様です", "お疲れさまです", "よろしくお願いいたします", "よろしくお願い申し上げます", "ご確認ください"]);

  function compress(text, level, options) {
    return run(String(text), level, options);
  }

  function compressWithDiff(original, level, options) {
    original = String(original);
    var changes = [];
    var text = run(original, level, options, changes);
    var delta = 0;
    for (var edit of changes) {
      edit.compressedIndex = edit.index + delta;
      delta += edit.after.length - edit.before.length;
    }
    var tokensBefore = estimateTokens(original), tokensAfter = estimateTokens(text);
    return { original, text, changes, stats: {
      charsBefore: original.length, charsAfter: text.length, tokensBefore, tokensAfter,
      ratio: tokensBefore ? (tokensBefore - tokensAfter) / tokensBefore : 0
    } };
  }

  // Carry untouched intervals through each pass. Their gaps are the
  // composed edits, even when a later rule rewrites an earlier replacement.
  function compose(original, result, passes, changes) {
    var spans = [{ source: 0, start: 0, end: original.length }];
    for (var edits of passes) {
      var kept = [], cursor = 0, delta = 0, i = 0;
      for (var edit of edits.concat({ index: Infinity })) {
        while (i < spans.length && spans[i].start < edit.index) {
          var span = spans[i], start = Math.max(cursor, span.start);
          var end = Math.min(edit.index, span.end);
          if (start < end) kept.push({ source: span.source + start - span.start,
            start: start + delta, end: end + delta });
          if (span.end > edit.index) break;
          i++;
        }
        if (edit.index === Infinity) break;
        cursor = edit.index + edit.before.length;
        delta += edit.after.length - edit.before.length;
      }
      spans = kept;
    }
    var from = 0, to = 0;
    spans.push({ source: original.length, start: result.length, end: result.length });
    for (var keptSpan of spans) {
      if (from !== keptSpan.source || to !== keptSpan.start)
        recordChanges(original.slice(from, keptSpan.source), result.slice(to, keptSpan.start), from, changes);
      from = keptSpan.source + keptSpan.end - keptSpan.start;
      to = keptSpan.end;
    }
  }

  // Only return a verified fixed point. Each accepted pass strictly
  // shortens the string. Cap latency on deep chains by returning the
  // original (the same deterministic run will decline it again).
  function run(text, level, options, changes) {
    var current = text, passes = changes && [];
    for (var pass = 0; pass < 4; pass++) {
      var edits = changes && [];
      var next = once(current, level, options, edits);
      if (changes && next !== current) passes.push(edits);
      // User dictionaries specify an ordered, single substitution pass.
      if (next === current || (options && options.customDict && options.customDict.length)) {
        if (changes && next !== text) {
          if (passes.length === 1) for (var edit of passes[0]) changes.push(edit);
          else compose(text, next, passes, changes);
        }
        return next;
      }
      current = next;
    }
    return text;
  }

  // In technical documents edit only known prose at line boundaries.
  // Leave the body opaque, including unquoted commands and identifiers.
  var CODING = [
    POLITE_OPENING,
    [/^([ ]{0,3}(?:[-+*] |\d+[.)] )?[ぁ-んァ-ヶー一-龯]+を(?:実行|確認|更新|保存|記録|報告|検証)して)ください。$/gm, "$1。"],
    [/^([ ]{0,3}(?:[-+*] |\d+[.)] )?)(?:お手数ですが|恐れ入りますが|すみません)、(?=[ぁ-んァ-ヶ一-龯])/gm, "$1"],
    [/^([ ]{0,3}(?:[-+*] |\d+[.)] )?)ご(確認|検討|対応|報告|連絡)ください。$/gm, "$1$2して。"],
  ];

  function once(text, level, options, changes) {
    if (level !== "light" && level !== "max") level = "balanced";
    options = options || {};
    if (options.preset !== undefined && options.preset !== "email" && options.preset !== "chat" && options.preset !== "coding")
      throw new RangeError("Unknown preset (email|chat|coding)");
    if (/[\0\uFFFD\uE000-\uE003]/.test(text)) return text;
    var protectedSpans = [];
    var words = options.protectWords !== undefined ? options.protectWords : (options.preset === "email" ? email : options.preset === "chat" ? chat : []);
    var dict = options.customDict === undefined ? [] : options.customDict;
    if (!text || !Array.isArray(words) || !Array.isArray(dict) ||
        text.length * (words.length + dict.length) > 50000000 ||
        words.includes(undefined) || dict.includes(undefined) ||
        !words.every(w => typeof w === "string") ||
        !dict.every(p => Array.isArray(p) && p.length === 2 && typeof p[0] === "string" && typeof p[1] === "string")) return text;
    var masked = mask(text, words, protectedSpans);
    if (masked === null) return text;
    if (options.preset === "coding") return restore(applyRules(masked, CODING), protectedSpans, dict, text, masked, changes);
    var work = applyRules(masked, LIGHT);
    work = applyRules(work, ENGLISH);
    if (level !== "light") work = applyRules(work, BALANCED);
    if (level === "max") work = applyRules(work, MAX);
    // Preserve indentation, hard breaks and repeated steps in structured input.
    if (!work.trim()) return text;
    return restore(work, protectedSpans, dict, text, masked, changes);
  }

  // トークン数の概算（日本語: 約1.4文字/token、英数: 約4文字/token を基準にした推定）
  function estimateTokens(text) {
    text = String(text);
    var ja = 0, japanese = /[ぁ-んァ-ヶ一-龯ー]/g;
    while (japanese.test(text)) ja++;
    var rest = text.length - ja;
    return Math.round(ja / 1.4 + rest / 4);
  }

  var api = { compress, compressWithDiff, estimateTokens };
  if (typeof module !== "undefined" && module.exports) module.exports = Object.assign(api, { countTokens: require("./tokenizer").countTokens });
  root.JaTokenTrim = api;
})(typeof self !== "undefined" ? self : this);
