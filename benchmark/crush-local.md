# Local tool output and recovery

Node 24.22.1, one project, one agent session. For each task we kept the first
two distinct nonempty command outputs as delivered, including whitespace and
any tool clipping. The tool budget was 1,200 tokens per result. The checkout
lacked Git metadata and the initial PATH lacked tsc. Both diagnostics count.
We picked the literals before generating previews.

| Task | Command | Literal | Line | Input → balanced | Input → balanced (512) |
|---|---|---|---:|---:|---:|
| List | `git ls-files` | `not a git repository` | 1 | 143 → 143 | 143 → 143 |
| List | `find src test benchmark -type f \| sort` | `test/must-keep.test.js` | 41 | 1281 → 934 | 1281 → 494 |
| Search | `grep -nE "function \|export " src/crush.js` | `function fit` | 18 | 745 → 745 | 745 → 503 |
| Search | `grep -rn "maxChars" src` | `maxChars must be an integer` | 4 | 405 → 405 | 405 → 405 |
| Test | `npm test` | `501/501` | 44 | 2725 → 2725 | 2725 → 458 |
| Test | `npm run test:types` | `tsc: not found` | 5 | 139 → 139 | 139 → 139 |
| Benchmark | `npm run benchmark:realistic` | `6817 -> 6170` | 37 | 2508 → 1127 | 2508 → 455 |
| Benchmark | `npm run benchmark:crush` | `81.7%` | 18 | 936 → 936 | 936 → 503 |

Savings use summed UTF-16 code units against 8,882 input units. Recovery
charges one matching line per miss. Full originals and hit ranges were
retrieved for verification only. These totals exclude protocol overhead.

| Auto mode | Preview units | Weighted savings | Literal hits | Fetch units | Total | Net savings |
|---|---:|---:|---:|---:|---:|---:|
| Balanced | 7,154 | 19.46% | 8/8 | 0 | 7,154 | 19.46% |
| Balanced, maxChars=512 | 3,100 | 65.10% | 6/8 | 83 | 3,183 | 64.16% |

Both misses occurred under the cap. Zero remain unexplained.

- **Sampling** omitted 44 middle lines of the realistic benchmark, including
  the balanced total (58 units). The visible final total was for max.
- **Sampling** omitted 15 middle lines of the synthetic benchmark, including
  the overall 81.7% row (25 units). Timing rows remained visible.

All 16 previews fit their inputs and all 8 capped previews fit 512 units.
Before each subsequent call, 16/16 originals matched exactly and 16/16
one-based inclusive ranges returned the exact first line containing the literal.

To repeat with fresh data, pipe a JSON array of eight objects into
`node benchmark/crush-local.js`. Supply `cmd`, `raw` (delivered output)
and `literal` in task order. Keep captures transient under /tmp.
This sample measures neither typical savings nor model cost or task success.
