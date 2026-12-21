# ja-token-trim

[English](README.md)

**[デモ](https://clipass983.github.io/ja-token-trim/)** — ブラウザで試せます。

日本語プロンプトを決定的ルールで圧縮するライブラリ＋CLI＋MCPサーバー。APIキー不要、モデル呼び出しなし、通信なし。敬語・クッション言葉・フィラー・冗長構文を削り、コードブロック／インラインコード／URL／メールアドレス／「引用」は保護します。

英語に翻訳して圧縮する方式と違い、日本語のまま削るのでニュアンスが残ります。

```text
お世話になっております。以下の仕様について、詳しく教えていただけますでしょうか。よろしくお願いいたします。
↓
以下の仕様を詳しく教えて。
```

## ベンチマーク（正直な数字）

ベンチマーク用のスクリプトとデータは npm パッケージに含まれません。各コマンドはクローンしたリポジトリのルートで実行してください。

### 短いプロンプト

`npm run benchmark` で、丁寧な依頼表現が多い日本語プロンプト12件を対象に `compress()` の削減率を測定できます。

| レベル | 文字数 | 削減 | 推定トークン | 削減 |
|---|---|---|---|---|
| light | 2823 -> 2378 | -15.8% | ~1844 -> ~1528 | -17.1% |
| balanced | 2823 -> 2129 | -24.6% | ~1844 -> ~1352 | -26.7% |
| max | 2823 -> 1973 | -30.1% | ~1844 -> ~1266 | -31.3% |

### 業務を想定して書き下ろした例文

`npm run benchmark:realistic` では、メールのやり取り、コードレビュー依頼、運用手順書など、日本語の例文10件（各614〜808文字）を `compress()` で圧縮します。実際のユーザーデータは含みません。以下はこの例文での結果であり、実運用での測定値ではありません。

| レベル | 文字数 | 削減 | 推定トークン | 削減 |
|---|---|---|---|---|
| light | 6817 -> 6412 | -5.9% | ~4002 -> ~3718 | -7.1% |
| balanced | 6817 -> 6170 | -9.5% | ~4002 -> ~3543 | -11.5% |
| max | 6817 -> 6042 | -11.4% | ~4002 -> ~3493 | -12.7% |

`balanced` での文字数削減率はメールで19.1%、コードレビュー依頼で4.7%でした。両表とも文字数は JavaScript の文字列長の合計です。トークン数は日本語約1.4文字、その他約4文字を1トークンとして例文ごとに概算し、合計しています。モデル固有のトークナイザーによる実測は行っていません。特に助詞を落とす `max` では、送信前に意味が変わっていないか確認してください。後述の合成データによる測定は `crush()` のプレビューを対象にしています。

ライブラリでは不明なレベルを `balanced` として扱います。CLI と MCP は不正なレベルを拒否します。CLI の入力は NUL 文字を含まない UTF-8 テキストです。全レベルで手順の繰り返しと Markdown の空白を維持します。

### トークン数の実測（2026-12-21）

js-tiktoken 1.0.21 で改行を含む各入力を個別に計測し、合計しました。ガードは無効です。チャット形式の付加分は含みません。エンコーディングによって値が異なるため、各行の入力と出力を比較してください。

| エンコーディング | データ | 入力 | light | balanced | max |
|---|---|---:|---:|---:|---:|
| o200k_base | 実用例 (10) | 4603 | 4393 | 4339 | 4296 |
| o200k_base | 短文 (12) | 1862 | 1646 | 1552 | 1459 |
| cl100k_base | 実用例 (10) | 6365 | 6042 | 5899 | 5836 |
| cl100k_base | 短文 (12) | 2768 | 2393 | 2172 | 2044 |

## オフラインでのトークン計測（Node.js、任意）

どちらのエンコーディングも ja-token-trim と同じプロジェクトに js-tiktoken を追加して使えます。コアの実行時依存はゼロです。未指定時の推定方法と `estimateTokens()` は従来どおりです。

```sh
npm install js-tiktoken
jtt --tokenizer o200k_base --stats prompt.md
ja-token-trim --tokenizer cl100k_base --token-guard --stats prompt.md
jtt run --capture --tokenizer o200k_base --stats -- git diff
```

```js
import { countTokens } from "ja-token-trim";
const n = await countTokens("こんにちは", { tokenizer: "o200k_base" });
```

非同期 API の `tokenizer` には、非負整数またはその Promise を返す関数も指定できます。CLI と API は作業ディレクトリからの相対パス（例 `./counter.mjs`）にも対応します。関数を default または `countTokens` としてエクスポートしてください。実行者の権限で動くため、信頼できるモジュールだけを指定してください。

既定ではトークン数が増えても警告して圧縮結果を出力します。`--token-guard` を付けると、増加時に入力全体を原文に戻します。`--crush` ではプレビュー上限を超える場合があります。実測時の `--check` は指定したエンコーディングで判定します。処理時間は読み込み後の圧縮と計測の合計です。CLI の区切り文字は計測対象外で、単一入力の実測時は末尾に改行を追加しません。

`run` は取り込んだ標準出力と標準エラーを個別に計測します。直接転送時、256 KiB 超、不正な UTF-8、NUL を含む場合は計測せず転送します。端末では `--capture` を指定してください。

## 使い方

```bash
npx ja-token-trim --level balanced prompt.txt
cat CLAUDE.md | npx ja-token-trim --stats
npx ja-token-trim --audit CLAUDE.md AGENTS.md   # 書き換えず削減見込みだけ表示
npx -y --package=ja-token-trim ja-token-trim-mcp                        # MCPサーバー
```

### コマンド出力のプレビュー

標準入力をリダイレクトする場合は `jtt run -- git diff`、端末では
`jtt run --capture --level balanced --stats -- git diff`（標準入力を閉じる）を使います。
標準入力が端末なら既定でそのまま実行します。対話操作やバイナリの完全保持には
`--raw` を指定してください。取得時はパイプ接続のため、子側の色や進捗表示が変わる場合があります。

stdout と stderr を別々に各 256 KiB まで EOF まで保持し、`crush()` で要約します。
上限を超えると保持分から順に原文を流します。不正な UTF-8、NUL 等の制御文字、
ANSI エスケープを含む場合や圧縮失敗時、文字数・バイト数の両方が減らない場合も原文を返します。
表示可能な文字だけのバイナリは判別できません。出力タイミングは変わり得ます。
ディスク保存・取得 ID はないため、必要な原文は別途保存してください。
`--level light|balanced|max` は文章用（既定 balanced）、`--stats` はバイト数または
素通しの旨を stderr に追記します。

子の終了コードを維持します（コマンドなしは 127）。Linux/macOS では INT・TERM・HUP を転送し、
子の終了シグナルを自身にも送ります。Windows ではシグナル対応に制約があります。
`--` 以降はシェルを介さず渡します。呼び出し元で引用し、Windows の .cmd は
.exe や `node script.js` での実行を推奨します。導入前に `command -v jtt` または
`where.exe jtt` で名前の競合を確認できます。`ja-token-trim run` も同じ動作です。
run というファイルには `ja-token-trim -- run` を使います。

### 開発ツールの出力

`jtt run --capture -- git show` や `jtt run --capture -- rg -n TODO src` で試せます。
Git は差分の変更行と位置を残し、状態別にパスをまとめ、通常のコミット本文を省略します。
Jest・Vitest・pytest・Node のテストは成功数を集計し、失敗の詳細と集計行を残します。
tsc はファイル別に重複件数を、ESLint はファイル・ルール別に診断を表示します。
行番号付きの rg・grep は各ファイル最大20件に加えて診断や位置参照を残し、省略件数を示します。
`crush()` 単体でも代表的なプレーンテキスト出力を判別します。

合成データの実測値（`npm run benchmark:formatters`、処理前 → 処理後の文字数）は
diff 2,802 → 220、Jest 3,086 → 168、tsc 5,199 → 759、rg 3,514 → 383 でした。
保持チェックは全24件に合格しました。

### ライブラリ

ES modules (Node.js 18+)

```js
import { compress, estimateTokens } from "ja-token-trim";
import { crush, retrieve } from "ja-token-trim/crush";
```

CommonJS

```js
const { compress } = require("ja-token-trim");
compress("ご確認いただけますと幸いです。", "balanced"); // "確認して。"
```

## 変更点の確認と CI での検査

```js
const { compressWithDiff } = require("ja-token-trim")
const result = compressWithDiff("ご確認ください。ありがとうございます。", "balanced", { preset: "chat" })
```

```sh
ja-token-trim --diff CLAUDE.md
ja-token-trim --check --threshold 10 CLAUDE.md AGENTS.md
```

CommonJS・ESM・TypeScript で使える `compressWithDiff(text, level?, options?)` は、`compress` と同じ引数を取り、`{ original, text, changes, stats }` を返します。`changes` は保護範囲を除いた行ごとの差分 `{ before, after, index, compressedIndex }` の配列です。行数が変わる場合は保護範囲で区切った区間全体を記録します。原文の UTF-16 位置 `index` に配列の末尾から順に適用できます。圧縮結果から復元する場合は末尾から順に `compressedIndex` の位置で `after` を `before` に戻します。変更がなければ空配列です。`--diff` は変更前後を `-` と `+` で表示します。

`stats` には UTF-16 単位の長さ `charsBefore`・`charsAfter`、推定トークン数 `tokensBefore`・`tokensAfter`、推定削減率 `ratio`（小数、元が 0 なら 0）が入ります。

両関数で `preset` は `protectWords` の初期値を指定します。`[]` を含め、明示した配列が優先されます。全レベルで保護語は辞書より優先されます。未知のプリセットは保護語の指定に関係なく `RangeError` になります。CLI の `--preset email|chat` と MCP の `compress_japanese_prompt` の `preset` でも指定でき、不正な値はそれぞれ終了コード 2、エラー `-32602` になります。

- `chat` は「ありがとうございます」「よろしくお願いします」を保護します。
- `email` はさらに「お疲れ様です」「お疲れさまです」「よろしくお願いいたします」「よろしくお願い申し上げます」「ご確認ください」を保護します。

`--check` はファイルごとに推定トークン削減率を表示し、書き換えません。ファイル指定がなければ標準入力を読みます。しきい値は 0～100%（既定 0%）です。丸め前の削減率が 1 件でもしきい値を超えると終了コード 1、すべてしきい値以下なら 0、引数や入出力のエラーは 2 です。`--json` も併用できます。`--check` と `--diff` はNUL を含まない UTF-8 のプロンプト専用です。レベルとしきい値は指定ごとに検証します。`--diff` は成功時 0、エラー時 2 で終了し、`--check`、`--audit`、`--stats`、`--json` と併用できません。

NUL、U+FFFD、U+E000～U+E003 を含む場合、ライブラリは原文をそのまま返します。CLI は NUL を入力時に拒否します。残りの文字を含む場合、`--check` は対象ファイルをスキップし、他のファイルがしきい値を超えても終了コード 2 を返します。JSON には `"skipped": true` と、コードポイントを示す `reason` が入ります。

## エージェント向けの圧縮と原文取得

人が書いたプロンプトには `compress()`、ログや検索結果などを短く表示し、必要な箇所を後から読み直す場合には `crush()` を使います。省略箇所には原文の ID を含む印が付きます。印を含めて短くならない場合は原文を返します。

```js
const { crush, retrieve } = require("ja-token-trim/crush");
const result = crush(text, { level: "balanced" });
const original = retrieve(result.id);
const excerpt = retrieve(result.id, { start: 1, end: 20 });
```

戻り値は `text`、`id`、`kind`、`originalChars`、`crushedChars`、`truncated` です。自動判定を上書きするには `kind` に `csv`、`tsv`、`diff`、`stack`、`json`、`log`、`grep`、`files`、`code`、`table`、`prose` のいずれかを指定します。JSON は文字列、数値、真偽値、null 単体にも対応します。バイナリ差分の印も diff と判定します。grep のパスにコロンで囲まれた数値がある場合はグループ化を控えます。`level` は文章に適用されます。MCP の `crush_context` に `{text, kind?, level?, maxChars?}` を渡すと結果が JSON 文字列で返ります。同じサーバーの `retrieve_original` に `{id, range?: {start, end}}` を渡して原文を取得できます。行番号は 1 から始まり、終了行も含みます。

原文はプロセス内の LRU キャッシュに最大 200 件、UTF-16 換算で合計 50 MiB まで保持します。上限を超える単一入力は受け付けません。期限切れ・未知の ID にはライブラリは `undefined`、MCP はエラーを返します。ID が分かると原文を読めるため、信頼できるセッションごとにサーバーを分けてください。

キャッシュの上限は保持する原文の容量に対するものです。解析時にオブジェクトや行ごとの一時配列を作るため、ピーク時のメモリ使用量は上限を超えることがあります。`maxChars` で制限できるのはプレビューの長さだけで、入力全体を処理してキャッシュします。大きなログはレコードの切れ目で分割し、JSON 配列は要素を丸ごといくつかずつまとめて、それぞれ有効な配列として渡してください。

MCP のリクエストは JSON の記号やエスケープを含めて 1 行あたり 4,194,304 UTF-16 コード単位までです。50 MiB のキャッシュ上限とは別です。大きな入力は分割するか、キャッシュ上限内で CLI またはライブラリを直接利用してください。

`npx ja-token-trim --crush build.log` または標準入力で利用でき、統計は標準エラー出力に表示されます。既定では CLI 終了時にキャッシュが消えます。

ライブラリと MCP の `originalTokens`、`crushedTokens` は推定値です。`maxChars`（CLI は `--max-chars`、最小 48）で印を含む文字数の上限を指定できます。超過時はエラー行を優先した抜粋か冒頭を返します。CSV・TSV は 1 行 1 レコードに対応します。差分では変更行を、スタックトレースでは先頭と末尾のフレームを優先します。

専用の非公開ディレクトリを用意し、`ja-token-trim --crush --cache-dir DIR build.log` の後に `ja-token-trim retrieve ID --cache-dir DIR` で原文を復元できます。環境変数 `JA_TOKEN_TRIM_CACHE_DIR` でも指定できます。認証情報や個人情報も含め、原文全体が平文で残ります。共有・同期フォルダは避けてください。環境変数を設定すると、それを引き継ぐすべての CLI の `--crush` 実行で保存されます。上限は 200 件、50 MiB で、保存から 24 時間後に失効し、次回アクセス時に削除されます。再アクセスがなければ失効後もファイルは残ります。`ja-token-trim --clear-cache --cache-dir DIR` で指定先のキャッシュを全件削除できます。同時アクセス時はエラーになります。異常終了後は 1 分待ってから再試行してください。

### 合成データによる測定

`node benchmark/crush-generate.js` で固定シードから入力を再生成し、`npm run benchmark:crush` で測定できます。文字数は省略の印を含む UTF-16 コード単位数です。全体の削減率は合計文字数から算出しています。

| 合成データ | 原文 | 圧縮後 | 削減率 |
|---|---:|---:|---:|
| API 応答（JSON） | 19,179 | 674 | 96.5% |
| ビルドログ | 24,927 | 1,420 | 94.3% |
| ファイル一覧 | 12,400 | 2,353 | 81.0% |
| grep 結果 | 19,385 | 6,756 | 65.1% |
| 日本語の議事録 | 1,988 | 1,022 | 48.6% |
| ソースコード | 11,067 | 3,600 | 67.5% |
| Markdown 表 | 1,381 | 191 | 86.2% |
| CSV | 2,304 | 266 | 88.5% |
| TSV | 2,304 | 266 | 88.5% |
| Diff | 927 | 231 | 75.1% |
| Stack | 1,083 | 719 | 33.6% |
| Mixed (log) | 1,289 | 505 | 60.8% |
| **合計** | **98,234** | **18,003** | **81.7%** |

ログ・JSON・スタックトレースの混在例はログと判定され、失敗したリクエストの JSON が残ります。

実出力に寄せた架空のツール出力コーパス（`npm run benchmark:crush:realistic`、69,526文字、実ユーザーデータなし）では全体で78.8%削減され、保持チェックの漏れはありませんでした。

繰り返しや整形済み JSON を含む合成例 12 件の結果です。実際の節約量は入力の構造、トークナイザー、原文の再取得頻度によって変わります。形式や外れ値の判定には限界があり、重要な行が省略されたり順序が変わったりします。JSON の解析、コードの実行、正確な文言の確認には原文を使ってください。

ライセンス: MIT。English README: [README.md](README.md)
