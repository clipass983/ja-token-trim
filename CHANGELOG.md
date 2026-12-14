# Changelog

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
