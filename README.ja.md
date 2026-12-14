# ja-token-trim

日本語プロンプトを決定的ルールで圧縮するライブラリ＋CLI＋MCPサーバー。APIキー不要、モデル呼び出しなし、通信なし。敬語・クッション言葉・フィラー・冗長構文を削り、コードブロック／インラインコード／URL／メールアドレス／「引用」は保護します。

英語に翻訳して圧縮する方式と違い、日本語のまま削るのでニュアンスが残ります。

```text
お世話になっております。以下の仕様について、詳しく教えていただけますでしょうか。よろしくお願いいたします。
↓
以下の仕様を詳しく教えて。
```

## ベンチマーク（正直な数字）

日本語プロンプト12種（丁寧文多め）。`npm run benchmark` で再現できます。

| レベル | 文字数 | 削減 | 推定トークン | 削減 |
|---|---|---|---|---|
| light | 2823 -> 2378 | -15.8% | ~1844 -> ~1528 | -17.1% |
| balanced | 2823 -> 2130 | -24.5% | ~1844 -> ~1354 | -26.6% |
| max | 2823 -> 1971 | -30.2% | ~1844 -> ~1265 | -31.4% |

注意: サンプルは小さく丁寧文に寄っているため、もともと簡潔な文では削減率は下がります。トークン数は概算（日本語約1.4文字/token）で、特定トークナイザーの実測ではありません。送信前に出力の確認を推奨します（特に助詞を落とす `max`）。

ライブラリでは不明なレベルを `balanced` として扱います。CLI と MCP は不正なレベルを拒否します。CLI の入力は NUL 文字を含まない UTF-8 テキストです。全レベルで手順の繰り返しと Markdown の空白を維持します。

## 使い方

```bash
npx ja-token-trim --level balanced prompt.txt
cat CLAUDE.md | npx ja-token-trim --stats
npx ja-token-trim --audit CLAUDE.md AGENTS.md   # 書き換えず削減見込みだけ表示
npx -y ja-token-trim-mcp                        # MCPサーバー
```

```js
const { compress } = require("ja-token-trim");
compress("ご確認いただけますと幸いです。", "balanced"); // "確認して。"
```

## エージェント向けの圧縮と原文取得

人が書いたプロンプトには `compress()`、ログや検索結果などを短く表示し、必要な箇所を後から読み直す場合には `crush()` を使います。省略箇所には原文の ID を含む印が付きます。印を含めて短くならない場合は原文を返します。

```js
const { crush, retrieve } = require("ja-token-trim/crush");
const result = crush(text, { level: "balanced" });
const original = retrieve(result.id);
const excerpt = retrieve(result.id, { start: 1, end: 20 });
```

戻り値は `text`、`id`、`kind`、`originalChars`、`crushedChars`、`truncated` です。自動判定を上書きするには `kind` に `csv`、`tsv`、`diff`、`stack`、`json`、`log`、`grep`、`files`、`code`、`table`、`prose` のいずれかを指定します。`level` は文章に適用されます。MCP の `crush_context` に `{text, kind?, level?, maxChars?}` を渡すと結果が JSON 文字列で返ります。同じサーバーの `retrieve_original` に `{id, range?: {start, end}}` を渡して原文を取得できます。行番号は 1 から始まり、終了行も含みます。

原文はプロセス内の LRU キャッシュに最大 200 件、UTF-16 換算で合計 50 MiB まで保持します。上限を超える単一入力は受け付けません。期限切れ・未知の ID にはライブラリは `undefined`、MCP はエラーを返します。ID が分かると原文を読めるため、信頼できるセッションごとにサーバーを分けてください。

`npx ja-token-trim --crush build.log` または標準入力で利用でき、統計は標準エラー出力に表示されます。既定では CLI 終了時にキャッシュが消えます。

ライブラリと MCP の `originalTokens`、`crushedTokens` は推定値です。`maxChars`（CLI は `--max-chars`、最小 48）で印を含む文字数の上限を指定できます。超過時はエラー行を優先した抜粋か冒頭を返します。CSV・TSV は 1 行 1 レコードに対応します。差分では変更行を、スタックトレースでは先頭と末尾のフレームを優先します。

専用の非公開ディレクトリを用意し、`ja-token-trim --crush --cache-dir DIR build.log` の後に `ja-token-trim retrieve ID --cache-dir DIR` で原文を復元できます。環境変数 `JA_TOKEN_TRIM_CACHE_DIR` でも指定できます。原文は暗号化されません。上限は 200 件、50 MiB で、保存から 24 時間後に失効し、次回アクセス時に削除されます。CLI 専用で、同時アクセス時にはエラーになります。

### 合成データによる測定

`node benchmark/crush-generate.js` で固定シードから入力を再生成し、`npm run benchmark:crush` で測定できます。文字数は省略の印を含む UTF-16 コード単位数です。全体の削減率は合計文字数から算出しています。

| 合成データ | 原文 | 圧縮後 | 削減率 |
|---|---:|---:|---:|
| API 応答（JSON） | 19,179 | 581 | 97.0% |
| ビルドログ | 24,927 | 1,179 | 95.3% |
| ファイル一覧 | 12,400 | 3,237 | 73.9% |
| grep 結果 | 19,385 | 5,098 | 73.7% |
| 日本語の議事録 | 1,988 | 1,697 | 14.6% |
| ソースコード | 11,067 | 6,990 | 36.8% |
| Markdown 表 | 1,381 | 191 | 86.2% |
| CSV | 2,304 | 266 | 88.5% |
| TSV | 2,304 | 266 | 88.5% |
| Diff | 927 | 343 | 63.0% |
| Stack | 1,083 | 230 | 78.8% |
| Mixed (log) | 1,289 | 385 | 70.1% |
| **合計** | **98,234** | **20,463** | **79.2%** |

従来の 7 件では削減率が 74.8% から 79.0% に向上しました。ログ・JSON・スタックトレースの混在例はログと判定され、失敗したリクエストの JSON が残ります。

繰り返しや整形済み JSON を含む合成例 12 件の結果です。実際の節約量は入力の構造、トークナイザー、原文の再取得頻度によって変わります。形式や外れ値の判定には限界があり、重要な行が省略されたり順序が変わったりします。JSON の解析、コードの実行、正確な文言の確認には原文を使ってください。

ライセンス: MIT。English README: [README.md](README.md)
