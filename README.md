# ja-token-trim

[日本語](README.ja.md)

**[Live demo](https://clipass983.github.io/ja-token-trim/)** — try it in your browser.

Deterministic Japanese prompt compression for LLMs. No API key, no model call, no network — a rule engine that strips keigo (honorifics), cushion phrases, filler and redundant constructions from Japanese text while protecting code blocks, inline code, URLs, email addresses and 「quoted text」.

Japanese is token-expensive: polite, redundant phrasing burns context and rate-limit budget without adding information. Translation-based compressors fix this by converting to English and losing nuance. ja-token-trim keeps the text Japanese and just removes the padding.

```text
お世話になっております。以下の仕様について、詳しく教えていただけますでしょうか。よろしくお願いいたします。
↓
以下の仕様を詳しく教えて。
```

## 30-second quick start

Node.js 22 or 24 is recommended. Node.js 18 and 20 are EOL and tested for compatibility only.

For repeated use, install once from the npm registry.

```sh
npm install -g ja-token-trim
```

Make sure npm’s global binaries are on your PATH. If another command already uses `jtt`, use `ja-token-trim` instead. For a one-off, try `npx -y --package=ja-token-trim jtt --help`. Installation and npx may need registry access. The installed CLI works offline.

**Compress Japanese text** — Send text on stdin or pass an existing UTF-8 file. Neither command modifies the input. The stdin example prints `確認して。`.

```sh
printf '%s\n' 'ご確認ください。' | jtt
jtt prompt.txt
```

For a file `prompt.txt` containing `ご確認ください。`, the file example also prints `確認して。`.

**Audit a prompt** — In a directory containing `AGENTS.md`, report estimated savings without changing the file.

```sh
jtt --audit AGENTS.md
```

**Preview command output** — Run this independently in Bash or PowerShell. No input file is needed.

```sh
jtt run --capture --stats -- node -e "require('fs').writeSync(1,'INFO ready\n'.repeat(10)+'\n')"
```

The preview prints `INFO ready`, then `[... 9 repeats omitted]` and a blank line. `--stats` reports byte counts on stderr (stdout 111 → 36 bytes, child stderr 0 → 0 bytes).

## How it works

```text
CLI / MCP / Node API
  ├─ compress → protect spans → rewrite Japanese → restore spans
  └─ crush → detect format → preview + ID → retrieve original lines
```

Use [MCP tools](#mcp-server) to preview a file with `read_compressed_file`, then pass its ID to `retrieve_original` for exact lines.

### Limits

Dense instructions leave little room for shortening. Token estimates can differ from measured counts. Previews can omit details. Native Windows and macOS remain unverified.

## Benchmark (honest numbers)

Run all benchmark commands from the root of a git clone. The npm package excludes benchmark scripts and datasets.

All Japanese prompt and instruction benchmarks below use synthetic or hand-written examples. At `balanced` with default settings, the [archived run](benchmark/japanese-after.tsv) saved **5.8% of o200k_base tokens** on 10 realistic Japanese prompts (4,603 → 4,335) and **2.1%** on three instruction docs (468 → 458). The later counts below give **5.5%** on those prompts (4,603 → 4,349).

### Real command output

Across nine real captures, previews reduced 33,037 characters to 9,699. Fetching 3,034 more characters recovered all 52 missed checks, leaving **61.5% net character savings**. Most savings came from `node --help`. Looking up every `rg` function match cost 995 more characters than reading that output in full.

### Short prompts

`npm run benchmark` measures `compress()` on 12 short Japanese prompts with frequent polite requests.

| level | chars | char reduction | est. tokens | token reduction |
|---|---|---|---|---|
| light | 2823 -> 2484 | -12.0% | ~1844 -> ~1605 | -13.0% |
| balanced | 2823 -> 2234 | -20.9% | ~1844 -> ~1428 | -22.6% |
| max | 2823 -> 2093 | -25.9% | ~1844 -> ~1352 | -26.7% |

Token counts and savings are rough estimates. No model tokenizer was run.

### Hand-written realistic prompts

`npm run benchmark:realistic` measures `compress()` on 10 hand-written Japanese examples (614–808 characters each), including an email thread, a code review and an operations runbook. They contain no real user data. These results describe the examples only.

| level | chars | char reduction | est. tokens | token reduction |
|---|---|---|---|---|
| light | 6817 -> 6460 | -5.2% | ~4002 -> ~3751 | -6.3% |
| balanced | 6817 -> 6199 | -9.1% | ~4002 -> ~3568 | -10.8% |
| max | 6817 -> 6076 | -10.9% | ~4002 -> ~3518 | -12.1% |

At `balanced`, the email thread shrank in characters by 17.3% and the code review by 5.3%. Both tables use total JavaScript string lengths and sum per-prompt token estimates (~1.4 characters per Japanese token, ~4 for other text). A model's tokenizer may give different results. Check the output for changes in meaning, especially at `max`. The separate [synthetic trace benchmark](#synthetic-agent-traces) measures `crush()` previews.

### Japanese instructions by corpus

Run `node benchmark/japanese.js` for all levels and presets. Measured columns require js-tiktoken. These balanced results compare totals summed per input. Synthetic requests deliberately repeat polite phrasing. The AGENTS.md / CLAUDE.md examples are hand-written fixtures.

| Corpus | Setting | Characters | Estimated | o200k_base | cl100k_base |
|---|---|---:|---:|---:|---:|
| Synthetic requests (4) | input | 816 | 545 | 542 | 811 |
| Synthetic requests (4) | default | 501 (-38.6%) | 330 (-39.4%) | 374 (-31.0%) | 533 (-34.3%) |
| Synthetic requests (4) | coding | 744 (-8.8%) | 498 (-8.6%) | 491 (-9.4%) | 731 (-9.9%) |
| Instruction docs (3) | input | 822 | 416 | 468 | 632 |
| Instruction docs (3) | default | 742 (-9.7%) | 360 (-13.5%) | 458 (-2.1%) | 605 (-4.3%) |
| Instruction docs (3) | coding | 797 (-3.0%) | 398 (-4.3%) | 462 (-1.3%) | 619 (-2.1%) |
| Realistic (10) | input | 6817 | 4002 | 4603 | 6365 |
| Realistic (10) | default | 6199 (-9.1%) | 3568 (-10.8%) | 4349 (-5.5%) | 5937 (-6.7%) |
| Realistic (10) | coding | 6803 (-0.2%) | 3992 (-0.2%) | 4593 (-0.2%) | 6353 (-0.2%) |

Repeated courtesies account for much of the synthetic savings. Even max saved only 12.5% of characters on docs and 10.9% on realistic inputs. Removing retry limits or exceptions changes the instructions. The runbook also needs its check time and escalation order.

### Measured tokens (2026-12-21)

We summed individual prompt counts with js-tiktoken 1.0.21, including file line breaks, with the guard off. Compare each output to its own encoding’s input. Counts vary by encoding and exclude chat framing.

| Encoding | Corpus | Input | light | balanced | max |
|---|---|---:|---:|---:|---:|
| o200k_base | realistic (10) | 4603 | 4417 | 4349 | 4310 |
| o200k_base | short (12) | 1862 | 1702 | 1607 | 1520 |
| cl100k_base | realistic (10) | 6365 | 6091 | 5937 | 5878 |
| cl100k_base | short (12) | 2768 | 2491 | 2269 | 2146 |

## Optional offline token counts (Node.js)

Install js-tiktoken alongside ja-token-trim for either encoding. The core has zero runtime dependencies. Without a tokenizer, estimates and `estimateTokens()` stay unchanged.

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

The async API also accepts a function returning a nonnegative integer or a promise of one. Both interfaces accept a trusted local path such as `./counter.mjs` (relative to the working directory) exporting that function as default or `countTokens`. Custom modules execute with your permissions.

By default, a token increase triggers a warning and the shorter text is still emitted. Add `--token-guard` to keep the whole original input on any increase. With `--crush` this can override the preview cap. Measured `--check` uses the selected encoding. Stats time covers compression and counting after loading. Counts exclude CLI separators. For a single measured input the CLI adds no newline.

`run` measures each captured UTF-8 stream independently, up to 256 KiB. Raw, oversized, invalid UTF-8 and NUL-containing streams pass through without counts. Use `--capture` at a terminal.

## Install / CLI

```bash
npx ja-token-trim --level balanced prompt.txt
cat CLAUDE.md | npx ja-token-trim --stats
npx ja-token-trim --audit CLAUDE.md AGENTS.md   # report savings, don't rewrite
```

Levels: `light` (cushion phrases + polite request shortening), `balanced` (+ redundancy, sentence-final politeness), `max` (+ particle dropping; most aggressive).

### Experimental local history

Run `jtt stats` for cumulative totals and rates by category. Add `--today` for the local calendar day or `--week` for today and the preceding six local dates. Combine either with `--json` for structured output. Use `jtt stats --reset` alone to delete the history.

History is off by default. Set `JTT_EXPERIMENTAL_STATS=1` for recording and for `jtt stats`. Per-command `--stats` works independently. Set `JTT_NO_STATS=1` to stop recording. The CLI appends to `$XDG_CACHE_HOME/ja-token-trim/stats.jsonl` (fallback `~/.cache/ja-token-trim/stats.jsonl`). Set `JTT_STATS_DIR` to use another private directory. History persists until reset or cache removal. Write failures are ignored and malformed records skipped.

Each compression or crush input (including budgets) counts once. Captured `run` counts each nonempty UTF-8 stream without NUL up to 256 KiB separately, including unchanged output. Raw runs, audit, check, diff, library and MCP calls are excluded. Each successful CLI retrieval counts once and adds estimated tokens separately, without changing the reduction rate. Processing time excludes waiting for the child command.

These are **tool-observed output reductions**, not API billing or total AI consumption savings. Estimates cover all reductions. The measured subset includes only `--tokenizer` runs and may combine different counters. History stores only timestamps, fixed categories, before/after/saved token counts, retrieval counts in tokens and elapsed milliseconds. No text, arguments, paths, IDs or secrets are logged. No external telemetry. The optional originals cache is separate.

### Experimental token budgets

```sh
jtt --budget 2000 prompt.md
jtt --budget 500 --max-chars 1200 --tokenizer o200k_base prompt.md
jtt run --budget 1000 -- npm test
```

```js
const { crush, retrieve } = require("ja-token-trim/crush");
const preview = crush(text, { budget: 1000 });
const original = retrieve(preview.id);
```

A positive safe integer budget implies `--crush`. The API and CLI use `estimateTokens` by default. CLI `--tokenizer` uses measured counts throughout. Each preview including its marker must fit with zero overrun. JSON wrappers, file separators and stats are extra. Estimates can differ from model counts.

`overflow: omitted` flags omitted priority lines (E, F, W or R), even when the preview fits. Retrieve the original before acting on it.

`maxChars` alone caps the usual preview in UTF-16 units (minimum 48). With both limits, the same ranked preview satisfies both. Budget mode works directly on original lines, bypassing prose rewriting and formatter summaries. Input that fits stays unchanged. Otherwise it selects whole lines by priority and prints them in source order. An oversized line can be skipped. The heuristic counts omitted lines by class, using short labels when space is tight.

1. E covers errors, failure causes and mandatory conditions.
2. F covers files, line references and changes.
3. W covers warnings and nearby context.
4. T covers general explanation.
5. D covers duplicates, progress and success logs. R counts repeated E lines separately.

Use `retrieve(id)` in the same process. With CLI disk caching, run `jtt retrieve ID --cache-dir DIR` using the same directory. Otherwise keep the source. If even the marker cannot fit within the limits or original length, the API throws a RangeError and the CLI exits 2 with omission details.

For `run`, a budget enables capture even at a terminal (closes terminal stdin). Each stream has its own budget. Existing passthrough exceptions for streams over 256 KiB, invalid UTF-8 and control characters including ANSI still apply. If the marker cannot fit, omission details go to stderr and the child status is preserved. Rerun with `--raw` without a budget only when safe. Budgets exclude `--raw` and `--token-guard`.

Estimated tokens for synthetic fixtures from `node test/budget.test.js` by budget follow. Every column retained 100% of labeled failure lines (test 4/4, log 1/1). Diff and Japanese task had no labeled errors.

| | 200 | 500 | 1000 | 2000 |
|---|---:|---:|---:|---:|
| Test | 179 | 467 | 965 | 1960 |
| Diff | 181 | 232 | 232 | 232 |
| Log | 185 | 476 | 962 | 1948 |
| JP | 191 | 416 | 416 | 416 |

## Preview command output

`jtt run -- git diff` captures output when stdin is redirected. At a terminal, use
`jtt run --capture --level balanced --stats -- git diff` to close stdin and capture.
TTY stdin defaults to direct passthrough for interactive programs. Use `--raw` to
force passthrough for interactive tools or exact binary data. Captured commands
see pipes, so their own color and progress behavior may change.

Each stream stays separate. Up to 256 KiB per stream is buffered until EOF for
a lossy `crush()` preview. Larger streams flush the prefix and continue unchanged.
Invalid UTF-8, binary controls (including NUL), ANSI escapes, compression errors
and results no shorter in characters or bytes keep the original bytes. Printable
binary can look like text. No disk cache or retrieval IDs. Save originals separately.
`--level light|balanced|max` affects prose (default balanced). Optional `--stats`
appends byte counts or passthrough status to stderr. Stream timing can change.

The child exit status is preserved (missing command 127). Linux/macOS forward
INT, TERM and HUP and re-raise child signals. Windows signal handling is limited.
Arguments after `--` go directly to the executable. Quote for your calling shell.
On Windows prefer an .exe or `node script.js` over .cmd shims.
Check for alias conflicts with `command -v jtt` or `where.exe jtt` before installing.
The full name `ja-token-trim run` works too. Use `ja-token-trim -- run` for a file named run.

### Developer tools

Try `jtt run --capture -- git show` or `jtt run --capture -- rg -n TODO src`.
Git previews keep edits and hunk locations, group status paths and shorten ordinary
commit bodies. Default git log retains dates and paths. Git show keeps the commit header with the patch.
npm, pnpm and Yarn install/build previews count repeated progress lines and retain diagnostics and summaries.
The same rules cover common webpack, Vite and Next.js progress lines. Find and rg --files group all basenames by directory.
Jest, Vitest, pytest, Node, Cargo and Go test previews count passes and keep
failure details and summaries. TypeScript groups diagnostics by file and counts
duplicates. ESLint groups by file and rule. Numbered rg/grep results keep up to
20 matches per file plus diagnostics and referenced locations, with omission counts.
`crush()` also recognizes common plain-text reports without a command.

Synthetic command output (`npm run benchmark:formatters`)

| Command | Input chars | Preview chars | Retention checks |
|---|---:|---:|---:|
| git diff | 2,802 | 220 | 6/6 |
| Jest | 3,086 | 168 | 8/8 |
| tsc | 5,199 | 759 | 5/5 |
| rg -n | 3,514 | 383 | 5/5 |

#### Expanded benchmark

`npm run benchmark:expanded` uses balanced compression for Japanese and crush for tool output.
Realistic examples are fictional. The guide follows AGENTS.md / CLAUDE.md conventions.
Synthetic logs include repeated progress and diagnostics. Reductions use UTF-16 characters,
estimated tokens and measured js-tiktoken counts (skipped when unavailable).
Checks count retained strings. Timing is the median of five warm runs excluding token measurement and varies by machine.

| Input | Type | Chars | Est. | o200k_base | Checks | ms |
|---|---|---:|---:|---:|---:|---:|
| short | realistic | 23.1% | 30.6% | 19.6% | 2/2 | 0.31 |
| spec | realistic | 8.0% | 8.7% | 3.8% | 3/3 | 0.24 |
| guide | realistic | 14.2% | 17.3% | 7.0% | 7/7 | 0.17 |
| cargo | synthetic | 99.9% | 99.9% | 99.8% | 5/5 | 5.05 |
| go | synthetic | 88.3% | 88.3% | 75.5% | 4/4 | 2.13 |
| build | synthetic | 75.8% | 75.8% | 58.4% | 4/4 | 0.71 |
| ts | synthetic | 91.9% | 91.9% | 91.5% | 4/4 | 2.92 |
| search | synthetic | 84.7% | 84.7% | 86.5% | 3/3 | 2.52 |
| diff | synthetic | 75.1% | 75.0% | 62.4% | 3/3 | 0.06 |
| json | synthetic | 96.5% | 96.4% | 96.2% | 4/4 | 1.28 |
| source | synthetic | 67.5% | 67.5% | 67.2% | 3/3 | 0.68 |
| session | synthetic | 86.5% | 86.4% | 86.0% | 24/24 | 6.53 |

The simulated six-step session runs guide, search, source, diff, TS and build in sequence. Counting a retrieval of source lines 2–8 brings character savings to 86.4%.
Go, build and TS fell within the 70–95% character target for redundant logs. Cargo exceeded it.
The Japanese spec missed the 30–40% target. String checks cannot establish semantic equivalence.
The session passed 24/24 retention checks, with 66/66 across the table.

### Remembering when to preview

Paste this into `AGENTS.md` or `CLAUDE.md` if you want the agent to preview large outputs.

```markdown
Use jtt for noninteractive previews of tests, diffs and searches when installed.
For large command outputs use `jtt run --capture -- git diff` (substitute the command).
If jtt is absent, use ordinary commands.
Keep exact output for patches, pipelines, interactive tools and decisions requiring all hits.
Check the original lines before editing. For costly or stateful runs, save the original output first.
```

Optionally, paste these functions into your current Bash or Zsh session.

```bash
jdiff() { jtt run --capture --stats -- git diff "$@"; }
jtest() {
  if [ "$#" -eq 0 ]; then
    printf '%s\n' 'Usage: jtest COMMAND [ARGS...]' >&2
    return 2
  fi
  jtt run --capture --stats -- "$@"
}
```

Try `jdiff --stat` or `jtest node --test`. On Windows, invoke Node.js directly.

```sh
jtt run --capture --stats -- node --test
```

### Connect an agent over MCP (optional)

Use the installed `ja-token-trim-mcp` command over stdio. Choose your client's format and manually merge the `jtt` entry, keeping existing servers. This setup never rewrites client files. **Replace `/REPLACE/with/project` with the absolute path of the smallest project directory the agent needs to read.**

**Codex — `config.toml` (TOML)**

```toml
[mcp_servers.jtt]
command = "ja-token-trim-mcp"
args = []

[mcp_servers.jtt.env]
JTT_WORKSPACE = "/REPLACE/with/project"
```

**Claude Code — project `.mcp.json` (JSON)**

```json
{
  "mcpServers": {
    "jtt": {
      "type": "stdio",
      "command": "ja-token-trim-mcp",
      "args": [],
      "env": { "JTT_WORKSPACE": "/REPLACE/with/project" }
    }
  }
}
```

For either format, keep `env` and change only the launch settings if needed.

- For PATH or shim issues, set `command` to `"node"` and `args` to `["/absolute/path/to/ja-token-trim/mcp/server.js"]`, using the actual absolute path to the installed script.
- Alternatively, set `command` to `"npx"` and `args` to `["-y", "--package=ja-token-trim", "ja-token-trim-mcp"]`. This may download the package at startup.

Real-client smoke tests are separate from configuration and server tests. Codex CLI was verified during v0.7.0 development. Claude Code remains unverified.

## Library

ES modules (Node.js 18+)

```js
import { compress, estimateTokens } from "ja-token-trim";
import { crush, retrieve } from "ja-token-trim/crush";
```

CommonJS

```js
const { compress, estimateTokens } = require("ja-token-trim");
compress("ご確認いただけますと幸いです。", "balanced"); // "確認して。"
compress(text, "balanced", {
  protectWords: ["製品名"],              // never rewritten
  customDict: [["株式会社", "社"]],      // your own abbreviations
});
```

The library defaults to `balanced` for unknown levels. The CLI and MCP tool reject invalid levels. The CLI expects UTF-8 text without NUL bytes. All levels preserve repeated steps and Markdown whitespace.

## Review changes and check CI limits

```js
const { compressWithDiff } = require("ja-token-trim")
const result = compressWithDiff("ご確認ください。ありがとうございます。", "balanced", { preset: "chat" })
```

```sh
ja-token-trim --diff CLAUDE.md
jtt --preset coding --diff AGENTS.md
ja-token-trim --check --threshold 10 CLAUDE.md AGENTS.md
```

CommonJS, ESM and TypeScript expose `compressWithDiff(text, level?, options?)` with the same arguments as `compress`. It returns `{ original, text, changes, stats }`. Each edit holds `{ before, after, index, compressedIndex }` for a changed line fragment between protected spans. If the line count changes, the edit covers the whole unprotected segment. Apply edits from last to first at original UTF-16 offsets (`index`). To restore the original from `text`, iterate last to first at `compressedIndex` and replace each `after` with `before`. Unchanged input yields an empty list. The CLI shows these segments with `-` and `+` lines.

`stats` includes UTF-16 lengths `charsBefore` and `charsAfter`, estimates `tokensBefore` and `tokensAfter`, and `ratio`, the fraction of estimated tokens saved (0 for a zero baseline).

The `chat` and `email` presets supply default `protectWords` for both functions. Explicit `protectWords`, including `[]`, replaces the list. Protected phrases take precedence over dictionary substitutions at every level. Unknown presets throw `RangeError`, even with explicit words. The CLI accepts `--preset email|chat|coding` and MCP `compress_japanese_prompt` accepts `preset`. Invalid presets give exit 2 or MCP error `-32602`.

- `chat` protects ありがとうございます and よろしくお願いします.
- `email` also protects お疲れ様です, お疲れさまです, よろしくお願いいたします, よろしくお願い申し上げます and ご確認ください.
- Use `jtt --preset coding AGENTS.md` for AGENTS.md, CLAUDE.md and technical docs. All levels use the same small set of rules for Japanese introductory phrases and simple requests on their own lines, including list items. For example, `- テストを実行してください。` becomes `- テストを実行して。`. This keeps Markdown structure and leaves code, paths, commands, identifiers, names, actors, conditions, exceptions, obligations, prohibitions, negation, dates, quantities and comparisons in the body alone. Fence literal examples and use `protectWords` for ambiguous names. Custom dictionary edits still apply outside masked spans.

Prompt compression keeps repeated instructions. No instruction deduplication is performed. Without a custom dictionary, the engine checks for stable output in at most four passes and returns the input if it reaches the cap without stabilizing. A nonempty `customDict` runs in one pass and can produce further changes on a second call.

`--check` reports estimated token savings per file or for stdin when no files are given. It never rewrites files. The threshold accepts 0–100 percent (default 0). Exit 1 if any unrounded saving strictly exceeds the threshold, 0 otherwise, or 2 for usage or I/O errors. Use `--json` for structured reports. Both review modes require UTF-8 prompt text without NUL bytes. Each level and threshold must be valid. `--diff` exits 0 on success and 2 on errors. It cannot be combined with `--check`, `--audit`, `--stats` or `--json`.

The library returns the original prompt unchanged if it contains NUL, U+FFFD or U+E000–U+E003. For the latter two cases, `--check` marks the file as skipped and exits 2 even if another file exceeds the threshold. JSON includes `"skipped": true` and a `reason` with the code point. The CLI rejects NUL at input.

## Experimental project setup

Set `JTT_EXPERIMENTAL_INIT=1` for each invocation. Review the preview before using `--write` to edit project files.

```sh
npx ja-token-trim init --client claude       # preview in the project root
jtt init --client claude --write            # confirm, with jtt on PATH
jtt init --uninstall                        # preview all tracked removals
jtt init --uninstall --write
```

Use either command prefix. Preview is the default (`--dry-run`). Only `--write` confirms changes, with no prompts even in CI.
Auto detection uses local hints such as `.codex`, `AGENTS.md`, `.claude`, `CLAUDE.md`, `.mcp.json` and `.cursor`, falling back to generic. Choose `--client all` or one target explicitly when ambiguous.

| Client | Project file | Instructions |
| --- | --- | --- |
| claude (Claude Code) | `.mcp.json` under `mcpServers` | CLAUDE.md |
| cursor | `.cursor/mcp.json` under `mcpServers` | AGENTS.md |
| codex | Manually merge `jtt-codex.toml` into the appropriate `config.toml` under `mcp_servers` | AGENTS.md |
| generic | Adapt `jtt-mcp.json` to your client manually | AGENTS.md |

These are common formats. Check your client version, instruction support and server working directory before enabling. The server command uses npx and may download the package. Setup adds guidance and tool configuration. It cannot automatically compress all AI traffic. Only explicit CLI or MCP calls process content.

Use a trusted, stable project. Keep `.jtt-init.json` for ownership tracking and keep adjacent `*.jtt-*.bak` backups private and out of version control. Existing files get backups before modification or deletion. Invalid JSON, conflicting entries or edited markers require manual review. Uninstall removes tracked entries and marked instructions, preserving unrelated content. If reformatted, remove the entry manually and retry. Undo manually copied snippets yourself.

## MCP server

```bash
npx -y --package=ja-token-trim ja-token-trim-mcp
```

Tools include `compress_japanese_prompt`, `estimate_tokens`, `crush_context` and `retrieve_original`. Zero dependencies, stdio transport.

Set the server environment to a narrow, trusted directory, for example `JTT_WORKSPACE=/absolute/project`. The default is the server working directory. The server resolves a root symlink at startup and refuses filesystem roots. Relative paths start at the resolved root. Absolute paths must stay inside it. The server checks real paths and rejects `..` components and symlinks below the root. After opening a file it checks its identity again. Linux also requires a readable `/proc/self/fd`. Use a stable tree without untrusted concurrent writers or hard links to private data. These checks are not an OS sandbox.

By default any component matching `.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa*`, `id_dsa*`, `id_ecdsa*`, `id_ed25519*`, `.npmrc`, `.aws`, `credentials*` or `.git` is denied (case insensitive). Only set `JTT_ALLOW_SENSITIVE=1` at startup for a trusted session that needs those files. This list cannot detect secrets in other files or pasted text. Originals stay in process memory only. Use the ID returned by the current MCP session. Reinitializing clears the cache. Isolate clients by process and treat file content as untrusted data.

- `read_compressed_file` takes `{path, level?, maxChars?}`. Parse the JSON text and pass its `id` to `retrieve_original`, e.g. with `range: {start: 13, end: 24}`. For JS/TS, Python, Rust and Go, prefer numbered declaration lines when they use at most half the source characters. This heuristic recognizes common functions, classes and arrow assignments on lines up to 1024 characters. It may miss multiline signatures or include false positives. Otherwise use the standard preview.
- `search_compressed` takes `{pattern, path?, glob?, maxChars?}`. It searches for a case-sensitive literal (1–512 characters) within lines, grouping numbered hits under each quoted file name. Scope defaults to the root. The basename glob supports `*` only (up to 256 characters). Search skips denied, unreadable, oversized and binary files. A truncation marker signals output or scan limits (4096 entries, 32 directory levels, 16 MiB).
- `git_diff_summary` takes `{text, maxChars?}` and returns a JSON preview with retrieval ID via the diff formatter. Supply the patch directly. No tool runs a shell or Git, which could invoke repository-configured helpers.
- `compression_stats` takes exactly one of `text` or `path`, plus optional `level` and `maxChars`. JSON fields `chars` and `estimatedTokens` report before/after values. Set server environment `JTT_TOKENIZER=o200k_base` or `cl100k_base` with optional js-tiktoken installed for `measuredTokens`. Custom module paths are disabled.

These tools accept regular UTF-8 files up to 1 MiB without NUL bytes. Preview and search text budgets default to 4000 UTF-16 units (48–65536 including markers, excluding JSON metadata). Request and cache limits below still apply.

## Agent context and retrieval

Use `compress()` for human prompts. Use `crush()` when an agent can inspect a shorter preview and fetch details later. It samples structured rows, groups paths, counts repeated log messages, elides recognizable code bodies and deduplicates prose paragraphs. Markers include the original's ID. If the preview would be as long as the input, the original is returned.

```js
const { crush, retrieve } = require("ja-token-trim/crush");
const result = crush(text, { level: "balanced" });
const original = retrieve(result.id);
const excerpt = retrieve(result.id, { start: 1, end: 20 });
```

The result contains `text`, `id`, `kind`, `originalChars`, `crushedChars` and `truncated`. Set `kind` to override detection with `csv`, `tsv`, `diff`, `stack`, `json`, `log`, `grep`, `files`, `code`, `table` or `prose`. JSON includes top-level strings, numbers, booleans and null. Binary patch markers count as diffs. Ambiguous numeric colon components in grep paths can limit grouping. The level applies to prose. MCP tool `crush_context` accepts `{text, kind?, level?, maxChars?}` and returns the result as JSON text. Call `retrieve_original` with `{id, range?: {start, end}}` in the same server. Lines are 1-based and inclusive.

The library and MCP server each keep a process-local LRU of up to 200 originals and 50 MiB of UTF-16 payload. Larger inputs are rejected. A miss returns `undefined` in the library or an MCP error. Keep a trusted server per session since anyone with access and an ID can read the original.

The cache cap covers retained text. Peak memory can be higher because parsing creates objects and splitting creates temporary arrays. `maxChars` limits only the preview length. The full input is still processed and cached. Split large logs between complete records and send batches of whole JSON elements as separate valid arrays.

Each MCP request line is limited to 4,194,304 UTF-16 code units including JSON syntax and escapes. This limit is separate from the 50 MiB cache. Split large requests or use the CLI or library directly within the cache limit.

Run `npx ja-token-trim --crush build.log` or pipe UTF-8 text to `npx ja-token-trim --crush`. Stats go to stderr. By default the CLI cache disappears on exit.

Library and MCP results include heuristic `originalTokens` and `crushedTokens`. Set `maxChars` (CLI `--max-chars`, minimum 48) to cap each preview including markers. If the structural preview is still too long, you get a sample prioritizing diagnostic lines or a prefix. CSV and TSV support one record per line. Diff previews favor changed lines and stack previews keep the first and last frames.

For a shorter `--crush` preview, add `--stats` to see the next step on stderr. Without disk caching, reopen the source file or save stdin yourself before piping it in. With `--cache-dir`, replace `DIR` with the same private directory, quoting paths with spaces. **Budget mode** shows a shortcut in the preview. Append `--cache-dir DIR` to its `jtt retrieve ID` if you set the directory explicitly. With inherited `JA_TOKEN_TRIM_CACHE_DIR`, run the shortcut in the same environment.

In the library, call `retrieve(result.id, range)` in the same process. The optional `range` uses 1-based line numbers and includes both endpoints.

For cross-process CLI retrieval, use an existing private directory dedicated to this cache. Run `ja-token-trim --crush --cache-dir DIR build.log`, then `ja-token-trim retrieve ID --cache-dir DIR`. You can also set `JA_TOKEN_TRIM_CACHE_DIR`. The cache stores full originals in plaintext, including any credentials or personal data. Avoid shared or synced directories. Setting the environment variable enables disk storage for every CLI `--crush` run that inherits it. The CLI evicts oldest writes above 200 entries or 50 MiB. Entries expire 24 hours after creation and are removed on the next access. Expired files can remain indefinitely without another access. Run `ja-token-trim --clear-cache --cache-dir DIR` to delete all cache entries in that directory. Concurrent access fails while locked. After a crash, wait a minute before retrying.

### Synthetic agent traces

Regenerate with `node benchmark/crush-generate.js` and measure with `npm run benchmark:crush`. Counts include markers and use JavaScript string lengths (UTF-16 code units). The total is weighted by input length.

| Synthetic input | Original | Preview | Reduction |
|---|---:|---:|---:|
| API JSON | 19,179 | 674 | 96.5% |
| Build log | 24,927 | 1,420 | 94.3% |
| File listing | 12,400 | 2,353 | 81.0% |
| Grep results | 19,385 | 6,756 | 65.1% |
| Japanese meeting notes | 1,988 | 1,058 | 46.8% |
| Source code | 11,067 | 3,600 | 67.5% |
| Markdown table | 1,381 | 191 | 86.2% |
| CSV | 2,304 | 266 | 88.5% |
| TSV | 2,304 | 266 | 88.5% |
| Diff | 927 | 231 | 75.1% |
| Stack | 1,083 | 719 | 33.6% |
| Mixed (log) | 1,289 | 505 | 60.8% |
| **Total** | **98,234** | **18,039** | **81.6%** |

The mixed log, JSON and stack trace is detected as a log and retains the failed request JSON.

A separate fictional tool-output corpus (`npm run benchmark:crush:realistic`, 69,526 chars, no user data) shrinks by 78.7% in characters with no retention-check misses.

These twelve seeded examples contain repetition and pretty-printed JSON. Actual savings depend on structure, tokenizer and retrieval frequency. Detection and outlier selection are heuristic. Grouping may change order, and previews can miss important details. Fetch the original before parsing JSON, executing code or relying on exact wording.

## Claude Code hook

See [examples/claude-code-hook.md](examples/claude-code-hook.md) for auditing/compressing instruction files, and the companion browser extension for in-chat compression.

## What it protects

Code fences, inline code, URLs, emails, 「…」/『…』 quotes, numbers with separators, negations and prohibitions (ではない / てはいけない …), plus your `protectWords`. If compression would not shrink the text, the original is returned unchanged.

## For contributors

To test your checkout, run `npm install -g .` from the repository root.

## License

MIT. 日本語README: [README.ja.md](README.ja.md)
