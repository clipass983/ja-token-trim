import trim = require("ja-token-trim");
import context = require("ja-token-trim/crush");

import legacy = require("ja-token-trim/src/compress");
const measured: Promise<number> = legacy.countTokens("確認", { tokenizer: async text => text.length });
const options: trim.CompressOptions = { preset: "chat" };
const text: string = trim.compress("確認してください。", "light", options);
const tokens: number = trim.estimateTokens(trim.compressWithDiff(text).text);
const result: context.CrushResult = context.crush(text);
const original: string | undefined = context.retrieve(result.id);

// @ts-expect-error CommonJS exports the API object directly
trim.default.compress(text);
// @ts-expect-error A cache miss returns undefined
const guaranteed: string = context.retrieve(result.id);
// @ts-expect-error CommonJS exposes crush and retrieve directly
context.default.retrieve(result.id);
