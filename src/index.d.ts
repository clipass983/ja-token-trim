export type Level = "light" | "balanced" | "max";
export interface CompressOptions {
  /** Explicit protectWords replaces preset defaults. */
  preset?: "email" | "chat" | "coding";
  /** Words/phrases that must never be rewritten. */
  protectWords?: readonly string[];
  /** [from, to] replacement pairs applied outside protected spans. */
  customDict?: ReadonlyArray<readonly [from: string, to: string]>;
}
/** Defaults to balanced. Pass options as the third argument. */
export declare function compress(text: string, level?: Level, options?: CompressOptions): string;
/** Approximate token count, independent of any model tokenizer. */
export declare function estimateTokens(text: string): number;
/** Segment edits in original UTF-16 offsets. Apply last to first. Undo last to first at compressedIndex. */
export declare function compressWithDiff(text: string, level?: Level, options?: CompressOptions): {
  original: string;
  text: string;
  changes: Array<{ before: string; after: string; index: number; compressedIndex: number }>;
  stats: {
    charsBefore: number;
    charsAfter: number;
    tokensBefore: number;
    tokensAfter: number;
    /** Fraction of estimated tokens saved, zero for a zero baseline. */
    ratio: number;
  };
};
/** Encoding name, trusted local module path or custom counter. */
export declare function countTokens(text: string, options: {
  tokenizer: string | ((text: string) => number | Promise<number>);
}): Promise<number>;
