import type { Level } from "./index";
export type Kind = "csv" | "tsv" | "stack" | "diff" | "json" | "log" | "grep" | "files" | "code" | "table" | "prose";
export interface CrushOptions {
  /** Detected from the input when omitted. */
  kind?: Kind;
  /** UTF-16 code unit limit, a safe integer of at least 48. */
  maxChars?: number;
  /** Positive safe integer. Select original lines by importance within estimated tokens. */
  budget?: number;
  /** Prose compression level, defaults to balanced. */
  level?: Level;
}
export interface CrushResult {
  text: string;
  id: string;
  originalChars: number;
  originalTokens: number;
  crushedTokens: number;
  crushedChars: number;
  kind: Kind;
  /** True whenever the output differs from the original. */
  truncated: boolean;
}
export declare function crush(text: string, options?: CrushOptions): CrushResult;
/** One-based inclusive line numbers, both positive safe integers. */
export interface LineRange { start: number; end: number }
/** Returns undefined if the original is no longer in the process cache. */
export declare function retrieve(id: string, range?: LineRange): string | undefined;
