# Changelog

## 0.7.2 (2026-12-24)

- Put direct Japanese text compression first in both quick starts, with verified stdin and file examples.
- Add runnable `compress()`, crush/retrieve and MCP setup examples.
- Expand fork and testing guidance; add a private security reporting policy and consistent editor defaults.
- Point the package homepage to the live demo and bugs link to GitHub issues.

## 0.7.1 (2026-12-22)

- Usability release with no breaking changes and no benchmark changes (realistic balanced -9.1% chars / o200k -5.5%, crush realistic 78.7%, must-keep 606/606).
- Added a copy-paste agent instruction snippet for AGENTS.md / CLAUDE.md (both READMEs and `examples/agent-instructions.md`) so coding agents route tests, diffs and searches through `jtt run --`, plus `jdiff` / `jtest` shell function samples.
- Added manual MCP setup examples for Codex (`config.toml`) and Claude Code (`.mcp.json`), verified by parsing the blocks and starting the real server. No automatic config rewriting.
- Omission previews now show the retrieval next step once per preview; marker bytes are unchanged and paths are never embedded into shell commands.
- Added `jtt run --help`, moved the global-install recommendation to the top of both READMEs, and pinned README examples to measured byte counts. The MCP server now rejects an unreplaced workspace placeholder.

## 0.7.0 (2026-12-22)

### Release scope and fixes

- Deferred general availability of `jtt init` and `jtt stats`. They require separate opt-ins via `JTT_EXPERIMENTAL_INIT=1` and `JTT_EXPERIMENTAL_STATS=1`.
- Fixed incorrect command formatting, CRLF handling, stdin and signal forwarding, and queued writes during lossless passthrough above 256 KiB. Added a Windows batch command guard.
- Hardened MCP workspace and file checks, denied links and more sensitive names, and scoped retrieval IDs to the session.
- Added Node 22 to cross-platform CI and an offline packed-install smoke test.

### CLI and project setup

- Added the `jtt` alias and `run` command with separate bounded stdout/stderr previews, terminal passthrough and optional byte statistics.
- Added preview-first `jtt init` with Claude Code and Cursor JSON merges, manual Codex and generic MCP snippets, marked agent instructions, backups and tracked uninstall.
- Added local CLI reduction history with `jtt stats`, day and week filters, JSON, reset and separate tokenizer measurements and retrieval estimates. Recording defaults off. Set `JTT_NO_STATS=1` to opt out or `JTT_STATS_DIR` to change the directory.

### Japanese compression and token counts

- Added the conservative `coding` preset for Japanese technical Markdown to the API, CLI and MCP. Updated benchmark tables and expanded meaning-preservation tests.
- Preserved indirect Japanese requests with に-marked actors and fixed repeated-pass changes such as adjacent greetings. Standard compression verifies stability within four passes and keeps repeated instructions. Custom dictionaries remain single-pass.
- Shortened comma-delimited Japanese courtesy openings such as 大変恐縮ですが、 at line and list starts, including coding mode. Added separate synthetic request and instruction document benchmarks and refreshed measured token counts.
- Added offline Node.js `countTokens()`, optional js-tiktoken encodings and custom counters, measured CLI and captured command statistics, and opt-in `--token-guard` fallback.

### Context previews and MCP

- Added command-aware Git, test, TypeScript, ESLint and numbered search previews, automatic report detection in `crush()`, and synthetic retention benchmarks (`npm run benchmark:formatters`).
- Extended Cargo, Go and Git previews, added package-manager and bundler progress summaries and directory grouping for find and rg --files. Added `npm run benchmark:expanded` with optional o200k_base measurements, retention checks and a six-step session.
- Added experimental importance-ranked token budgets to `crush()`, `jtt` and `jtt run`, with explicit overflow warnings for omitted priority lines, optional measured CLI limits and simultaneous character caps.
- Added workspace-scoped MCP file previews with numbered outlines, grouped literal search, supplied Git diff summaries and compression statistics. File access defaults to the server working directory with sensitive names and symlinks denied.

### Compatibility and contributions

- Added the coding preset to the browser demo and TypeScript declarations for the legacy `ja-token-trim/src/compress` entry point.
- Expanded CI to Linux, macOS and Windows on Node 18, 20 and 24. Added contribution guidelines, a formatter request form and a pull request template.
- Tradeoffs: realistic balanced is 9.1% chars (o200k_base 5.5%) after actor preservation, short-prompt balanced fell from 24.6% to 21.5% for idempotence, and short compression takes about 2.3x longer in absolute terms that remain sub-millisecond. Must-keep grew to 606/606; crush realistic preview is 78.7%. `jtt init`, `jtt stats` and token budgets remain experimental.

## 0.6.1 (2026-12-21)
- `crush()` now checks the 50 MiB cache limit before JSON parsing, hashing or splitting, so oversized explicit-JSON input is rejected with `RangeError` without running `JSON.parse` on it.
- Fixed a tokenizer stack overflow on a top-level JSON string at the cache limit.
- Added large-input checks (1/4 MiB logs, path lists and JSON arrays under a 256 MiB old-space limit, 6/6 exact original recovery) and a real tool-output recovery check (8 captures, 16/16 exact originals and important-line ranges).
- Documented in both READMEs that the cache cap covers retained text only, peak memory can be higher, `maxChars` limits only the preview, and large input should be split between complete records. No public API or benchmark changes (realistic balanced 9.5%, crush 81.7% synthetic / 76.9% realistic, must-keep 501/501).

## 0.6.0 (2026-12-21)
- Bounded MCP requests to 4,194,304 UTF-16 units per line and tightened request validation. Oversized lines return -32600 and the server continues.
- Fixed quadratic binary diff detection. Malformed protection lists and dictionary pairs preserve the input. Unknown CLI options and invalid cache or budget arguments exit 2. Use `--` before filenames beginning with a dash.

- Updated the bilingual demo with email and chat presets and API-based change highlighting. Open `demo/index.html` directly from the checkout for local preview.

- Protected straight and curly double quotes and full-width model suffixes. Narrowed Japanese rewrites that lost placement, conditions, request direction or grammatical particles.

- Consolidated crush omission markers for code and repeated paragraphs. Retained ✕ test failures and source locations in default tool previews. Added a fictional tool-output benchmark with retention checks.
- Added compressed UTF-16 offsets for reverse undo while preserving original diff offsets.
- Added CLI and MCP prompt presets. Unknown presets and invalid repeated CLI levels or thresholds now fail explicitly.
- Fixed scalar JSON and binary diff detection, cache eviction on invalid JSON, ambiguous grep path grouping and diagnostic visibility with ANSI colors or small budgets.

- Added `compressWithDiff` and CLI `--diff` for reviewing segment edits, plus `chat` and `email` protection presets.
- Added read-only CI checks with `--check --threshold N` for per-file estimated token savings.
- Added named ES module imports and explicit type mappings for the root and `/crush`. CommonJS and `/src/compress` remain available. Removing the wildcard blocks other deep imports.
- Excluded benchmark scripts and datasets from the npm package.

- Improved crush previews for unified diffs, variable log records, JSON arrays and long output. The 12 synthetic traces now shrink by 81.7% overall, up from 79.2%.

- Realistic-corpus compression improved: balanced 8.2% -> 9.5%, max 10.2% -> 11.4% chars (light unchanged 5.9%). New meaning-safe rewrites for greetings, polite requests, reported speech and aspect forms. Must-keep suite grew to 167 cases x 3 levels = 501/501. Analysis: ~13% is the destructive ceiling for rule families on this corpus; -15% would require contextual rewriting.

## 0.5.0 (2026-12-19)

- Added `npm run benchmark:realistic` for 10 hand-written Japanese samples (6,817 characters, no real user data). Character reductions were 5.9% at light, 8.2% at balanced and 10.2% at max. Estimated token reductions were 7.1%, 9.9% and 11.3%, respectively.
- Fixed rewrites that dropped verbs in placement requests, prohibitions and negations, or abbreviated スマートフォン inside names.
- Added 100 must-keep cases across three levels. The same cases passed 279/300 times (93.0%) on v0.4.0 and 300/300 (100%) after the fixes. The existing compression suite and all 17 crush tests pass.
- Short-prompt reductions remain 15.8%, 24.5% and 30.2%. The 12 seeded synthetic `crush()` previews still reduce characters by 79.2%.

## 0.4.0 (2026-12-14)

- Added CSV, TSV, unified diff and stack previews. Log previews group trailing counters with ranges and recognize ANSI colors.
- Added token estimates and an optional `maxChars` budget to the library and MCP. CLI supports `--max-chars` and opt-in persistent retrieval via `--cache-dir` or `JA_TOKEN_TRIM_CACHE_DIR`.
- The original seven synthetic traces fell from 22,807 to 18,973 preview characters (74.8% to 79.0% reduction). Across twelve seeded samples, 98,234 characters became 20,463 (79.2% reduction). The mixed trace was detected as a log.
- Added per-sample timing runs and reduced temporary allocations in dense row sampling.

## 0.3.0 (2026-12-14)

- Added `ja-token-trim/crush` with deterministic previews for JSON, logs, grep results, file listings, code, prose and Markdown tables.
- Added process-local original retrieval by ID and inclusive line range, with LRU eviction at 200 entries or 50 MiB.
- Added MCP tools `crush_context` and `retrieve_original`, plus CLI `--crush` with statistics. CLI cache expires on exit.
- Added seven seeded synthetic traces and `npm run benchmark:crush`. Their combined character count fell by 74.8% including markers.

## 0.2.0 (2026-12-14)

Correctness-first rewrite of the rule engine, reviewed against adversarial cases.

- Fixed meaning-breaking compressions (e.g. ももは果物 → も果物, あまり高くない → 高くない,
  走ることができる → 走るできる, repeated instructions being deduplicated).
- Better protection: tilde/longer fences, nested inline delimiters, overlapping
  protectWords, hyphenated email domains, Markdown indentation and table spacing.
- New safe compression rules (について→を, する予定の→予定の, ことがないように→ないように,
  polite request chains, and more), each with positive and non-firing tests.
- CLI: clear errors on invalid UTF-8 / NUL input. MCP: malformed requests no longer
  terminate the server.
- ~3.5x faster on large repeated Japanese input.
- Benchmark (original 12 samples): light -15.8%, balanced -24.5%, max -30.2% chars.

## 0.1.0 (2026-12-14)

Initial release: library, CLI, MCP server, benchmark.
