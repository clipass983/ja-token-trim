import type { Level } from "./index";
export type Kind = "csv" | "tsv" | "stack" | "diff" | "json" | "log" | "grep" | "files" | "code" | "table" | "prose";
export interface CrushOptions {
  kind?: Kind;
  maxChars?: number;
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
  truncated: boolean;
}
export declare function crush(text: string, options?: CrushOptions): CrushResult;
export declare function retrieve(id: string, range?: {start: number; end: number}): string | undefined;
