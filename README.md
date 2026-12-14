# ja-token-trim

Deterministic Japanese prompt compression for LLMs. No API key, no model call, no network — a rule engine that strips keigo (honorifics), cushion phrases, filler and redundant constructions from Japanese text while protecting code blocks, inline code, URLs, email addresses and 「quoted text」.

Japanese is token-expensive: polite, redundant phrasing burns context and rate-limit budget without adding information. Translation-based compressors fix this by converting to English and losing nuance. ja-token-trim keeps the text Japanese and just removes the padding.

```text
お世話になっております。以下の仕様について、詳しく教えていただけますでしょうか。よろしくお願いいたします。
↓
以下の仕様を詳しく教えて。
```

## Benchmark (honest numbers)

12 Japanese prompts (polite-heavy: coding questions, spec instructions, meeting notes, …), reproducible with `npm run benchmark`:

| level | chars | char reduction | est. tokens | token reduction |
|---|---|---|---|---|
| light | 2823 -> 2378 | -15.8% | ~1844 -> ~1528 | -17.1% |
| balanced | 2823 -> 2130 | -24.5% | ~1844 -> ~1354 | -26.6% |
| max | 2823 -> 1971 | -30.2% | ~1844 -> ~1265 | -31.4% |

Caveats, plainly: the sample set is small and polite-heavy, so real-world savings on already-terse text will be lower. Token counts are a heuristic estimate (~1.4 chars/token Japanese, ~4 chars/token other), not a specific tokenizer. An earlier tiktoken measurement (o200k) on a previous rule set gave -16.9% at balanced. Always eyeball the output before sending — rule-based rewriting can occasionally change nuance, especially at `max` (particle dropping).

## Install / CLI

```bash
npx ja-token-trim --level balanced prompt.txt
cat CLAUDE.md | npx ja-token-trim --stats
npx ja-token-trim --audit CLAUDE.md AGENTS.md   # report savings, don't rewrite
```

Levels: `light` (cushion phrases + polite request shortening), `balanced` (+ redundancy, sentence-final politeness), `max` (+ particle dropping; most aggressive).

## Library

```js
const { compress, estimateTokens } = require("ja-token-trim");
compress("ご確認いただけますと幸いです。", "balanced"); // "確認して。"
compress(text, "balanced", {
  protectWords: ["製品名"],              // never rewritten
  customDict: [["株式会社", "社"]],      // your own abbreviations
});
```

The library defaults to `balanced` for unknown levels. The CLI and MCP tool reject invalid levels. The CLI expects UTF-8 text without NUL bytes. All levels preserve repeated steps and Markdown whitespace.

## MCP server

```bash
npx -y ja-token-trim-mcp
```

Tools: `compress_japanese_prompt`, `estimate_tokens`. Zero dependencies, stdio transport.

## Claude Code hook

See [examples/claude-code-hook.md](examples/claude-code-hook.md) for auditing/compressing instruction files, and the companion browser extension for in-chat compression.

## What it protects

Code fences, inline code, URLs, emails, 「…」/『…』 quotes, numbers with separators, negations and prohibitions (ではない / てはいけない …), plus your `protectWords`. If compression would not shrink the text, the original is returned unchanged.

## License

MIT. 日本語README: [README.ja.md](README.ja.md)
