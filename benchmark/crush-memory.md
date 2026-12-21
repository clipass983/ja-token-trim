# Large-input memory check

Run `node benchmark/crush-memory.js` on Node 24. Each case starts a fresh
child with `--max-old-space-size=256` and calls `crush(text)` with automatic
detection. Peak RSS from `process.resourceUsage().maxRSS` includes fixture
generation and immediate retrieval. The old-space setting limits one part
of the heap. These measurements do not establish a process memory limit.

Measured on Node v24.22.1, Ubuntu 24.04.5 LTS, Linux 7.0.0-58-generic x64.
Input sizes count two bytes per UTF-16 code unit. Lines count complete
records for newline-terminated logs and paths. Each JSON array occupies
one line.

| Input | UTF-16 MiB | Lines | Peak RSS (KiB) | Exit | Exact retrieval |
| --- | ---: | ---: | ---: | ---: | --- |
| Repeated log | 1 | 32,768 | 77,872 | 0 | Yes |
| Repeated log | 4 | 131,072 | 95,240 | 0 | Yes |
| Distinct paths | 1 | 16,384 | 79,316 | 0 | Yes |
| Distinct paths | 4 | 65,536 | 97,736 | 0 | Yes |
| JSON objects | 1 | 1 | 94,052 | 0 | Yes |
| JSON objects | 4 | 1 | 173,544 | 0 | Yes |
