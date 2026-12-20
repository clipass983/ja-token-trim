export type Level = "light" | "balanced" | "max";
export interface CompressOptions {
  /** Words/phrases that must never be rewritten. */
  protectWords?: readonly string[];
  /** [from, to] replacement pairs applied outside protected spans. */
  customDict?: ReadonlyArray<readonly [from: string, to: string]>;
}
/** Defaults to balanced. Pass options as the third argument. */
export declare function compress(text: string, level?: Level, options?: CompressOptions): string;
/** Approximate token count, independent of any model tokenizer. */
export declare function estimateTokens(text: string): number;
