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

Tools include `compress_japanese_prompt`, `estimate_tokens`, `crush_context` and `retrieve_original`. Zero dependencies, stdio transport.

## Agent context and retrieval

Use `compress()` for human prompts. Use `crush()` when an agent can inspect a shorter preview and fetch details later. It samples structured rows, groups paths, counts repeated log messages, elides recognizable code bodies and deduplicates prose paragraphs. Markers include the original's ID. If the preview would be as long as the input, the original is returned.

```js
const { crush, retrieve } = require("ja-token-trim/crush");
const result = crush(text, { level: "balanced" });
const original = retrieve(result.id);
const excerpt = retrieve(result.id, { start: 1, end: 20 });
```

The result contains `text`, `id`, `kind`, `originalChars`, `crushedChars` and `truncated`. Set `kind` to override detection with `json`, `log`, `grep`, `files`, `code`, `table` or `prose`. The level applies to prose. MCP tool `crush_context` accepts `{text, kind?, level?}` and returns the result as JSON text. Call `retrieve_original` with `{id, range?: {start, end}}` in the same server. Lines are 1-based and inclusive.

The library and MCP server each keep a process-local LRU of up to 200 originals and 50 MiB of UTF-16 payload. Larger inputs are rejected. A miss returns `undefined` in the library or an MCP error. Keep a trusted server per session since anyone with access and an ID can read the original.

Run `npx ja-token-trim --crush build.log` or pipe UTF-8 text to `npx ja-token-trim --crush`. Stats go to stderr. **The CLI cache disappears on exit.** Keep the input or use MCP/library retrieval.

### Synthetic agent traces

Regenerate with `node benchmark/crush-generate.js` and measure with `npm run benchmark:crush`. Counts include markers and use JavaScript string lengths (UTF-16 code units). The total is weighted by input length.

| Synthetic input | Original | Preview | Reduction |
|---|---:|---:|---:|
| API JSON | 19,179 | 581 | 97.0% |
| Build log | 24,927 | 5,013 | 79.9% |
| File listing | 12,400 | 3,237 | 73.9% |
| Grep results | 19,385 | 5,098 | 73.7% |
| Japanese meeting notes | 1,988 | 1,697 | 14.6% |
| Source code | 11,067 | 6,990 | 36.8% |
| Markdown table | 1,381 | 191 | 86.2% |
| **Total** | **90,327** | **22,807** | **74.8%** |

These seven seeded examples contain repetition and pretty-printed JSON. Actual savings depend on structure, tokenizer and retrieval frequency. Detection and outlier selection are heuristic. Grouping may change order, and previews can miss important details. Fetch the original before parsing JSON, executing code or relying on exact wording.

## Claude Code hook

See [examples/claude-code-hook.md](examples/claude-code-hook.md) for auditing/compressing instruction files, and the companion browser extension for in-chat compression.

## What it protects

Code fences, inline code, URLs, emails, 「…」/『…』 quotes, numbers with separators, negations and prohibitions (ではない / てはいけない …), plus your `protectWords`. If compression would not shrink the text, the original is returned unchanged.

## License

MIT. 日本語README: [README.ja.md](README.ja.md)
