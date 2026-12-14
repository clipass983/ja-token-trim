import type { Level } from "./index";
export type Kind = "json" | "log" | "grep" | "files" | "code" | "table" | "prose";
export interface CrushOptions {
  kind?: Kind;
  level?: Level;
}
export interface CrushResult {
  text: string;
  id: string;
  originalChars: number;
  crushedChars: number;
  kind: Kind;
  truncated: boolean;
}
export declare function crush(text: string, options?: CrushOptions): CrushResult;
export declare function retrieve(id: string, range?: {start: number; end: number}): string | undefined;
