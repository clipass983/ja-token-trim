import trim, {
  countTokens, compress, compressWithDiff, estimateTokens, type CompressOptions, type Level,
} from "ja-token-trim";
import context, {
  crush, retrieve, type CrushOptions, type CrushResult, type Kind, type LineRange,
} from "ja-token-trim/crush";

const options = {
  preset: "email",
  protectWords: ["確認"],
  customDict: [["スマートフォン", "スマホ"]],
} as const satisfies CompressOptions;
const measured: Promise<number> = countTokens(trim.compress("確認", "balanced", { preset: "coding" }), { tokenizer: "o200k_base" });
const levels: Level[] = ["light", "balanced", "max"];
const input = trim.compress("確認してください。");
for (const level of levels) {
  const output: string = compress(input, level, options);
  const count: number = estimateTokens(output);
  const diff = compressWithDiff(input, level, options);
  const strings: string[] = [diff.original, diff.text];
  const { charsBefore, charsAfter, tokensBefore, tokensAfter, ratio } = diff.stats;
  const stats: number[] = [charsBefore, charsAfter, tokensBefore, tokensAfter, ratio];
  for (const change of diff.changes) {
    strings.push(change.before, change.after);
    const offsets: number[] = [change.index, change.compressedIndex];
  }
}

const kinds: Kind[] = [
  "csv", "tsv", "stack", "diff", "json", "log", "grep", "files", "code", "table", "prose",
];
for (const kind of kinds) {
  const config: CrushOptions = { kind, budget: 32, maxChars: 128, level: "max" };
  const result = crush("{}", config) satisfies CrushResult;
  const detected: Kind = result.kind;
  const changed: boolean = result.truncated;
  const sizes: number[] = [
    result.originalChars, result.crushedChars, result.originalTokens, result.crushedTokens,
  ];
  const range: LineRange = { start: 1, end: 2 };
  const line: string | undefined = retrieve(result.id, range);
  const text: string = context.crush(result.text).text;
}

// @ts-expect-error Unknown level
compress(input, "high");
// @ts-expect-error Unknown preset
compressWithDiff(input, undefined, { preset: "mail" });
// @ts-expect-error Protected words must be strings
compress(input, "max", { protectWords: [1] });
// @ts-expect-error A replacement needs both strings
compress(input, "max", { customDict: [["from"]] });
// @ts-expect-error Text must be a string
estimateTokens(42);
// @ts-expect-error Unknown kind
crush(input, { kind: "xml" });
// @ts-expect-error Unknown prose level
crush(input, { level: "high" });
// @ts-expect-error Limit must be numeric
crush(input, { maxChars: "48" });
// @ts-expect-error Both endpoints are required
retrieve("id", { start: 1 });
// @ts-expect-error Cache IDs are strings
retrieve(1);

const rootApi: { compress: typeof compress, compressWithDiff: typeof compressWithDiff,
  estimateTokens: typeof estimateTokens, countTokens: typeof countTokens } = trim;
const crushApi: { crush: typeof crush, retrieve: typeof retrieve } = context;
// @ts-expect-error The default is the API itself
trim.default.compress(input);
// @ts-expect-error The default is the API itself
context.default.retrieve("id");
