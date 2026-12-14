export type Level = "light" | "balanced" | "max";
export interface CompressOptions {
  /** Words/phrases that must never be rewritten. */
  protectWords?: string[];
  /** [from, to] replacement pairs applied outside protected spans. */
  customDict?: Array<[string, string]>;
}
export declare function compress(text: string, level?: Level, options?: CompressOptions): string;
export declare function estimateTokens(text: string): number;
