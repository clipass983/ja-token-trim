#!/usr/bin/env node
// ja-token-trim CLI: compress Japanese prompts / instruction files.
// Usage:
//   ja-token-trim [--level light|balanced|max] [--stats] [file ...]
//   cat CLAUDE.md | ja-token-trim --level balanced --stats
//   ja-token-trim --audit CLAUDE.md AGENTS.md   (report only, no rewrite)
//   ja-token-trim --json --level max prompt.txt
"use strict";
const fs = require("fs");
const { compress, estimateTokens } = require("../src/compress.js");

const { crush } = require("../src/crush");
const args = process.argv.slice(2);
let crushing = false, level = "balanced", stats = false, audit = false, json = false;
const files = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--") { files.push(...args.slice(i + 1)); break; }
  if (a === "--level") level = args[++i];
  else if (a.startsWith("--level=")) level = a.slice(8);
  else if (a === "--crush") crushing = true;
  else if (a === "--stats") stats = true;
  else if (a === "--audit") audit = true;
  else if (a === "--json") json = true;
  else if (a === "--help" || a === "-h") {
    console.log("Usage: ja-token-trim [--crush] [--level light|balanced|max] [--stats] [--audit] [--json] [file ...]\nReads stdin when no file is given. --audit reports savings without rewriting.\n--crush summarizes agent context with stats on stderr. CLI cache expires on exit. Retrieve originals in MCP/library mode only.");
    process.exit(0);
  } else files.push(a);
}
if (!["light", "balanced", "max"].includes(level)) {
  console.error(`unknown level: ${level} (light|balanced|max)`);
  process.exit(2);
}

function report(name, text) {
  const result = crushing && crush(text, {level});
  const out = crushing ? result.text : compress(text, level);
  if (crushing) console.error(`[ja-token-trim] ${name} ${result.kind} ${text.length} -> ${out.length} chars (id=${result.id})`);
  const before = estimateTokens(text), after = estimateTokens(out);
  const pct = before ? ((1 - after / before) * 100).toFixed(1) : "0.0";
  return { name, out, before, after, pct, charsBefore: text.length, charsAfter: out.length };
}

function main(inputs) {
  const results = inputs.map(([name, text]) => report(name, text));
  if (json) {
    console.log(JSON.stringify(results.map(({ out, ...r }) => ({ ...r, level, output: audit ? undefined : out })), null, 2));
    return;
  }
  for (const r of results) {
    if (audit) {
      console.log(`${r.name}: ~${r.before} -> ~${r.after} tokens (-${r.pct}%, ${r.charsBefore} -> ${r.charsAfter} chars, level=${level})`);
    } else {
      process.stdout.write(r.out + (!r.out || r.out.endsWith("\n") ? "" : "\n"));
      if (stats) console.error(`[ja-token-trim] ~${r.before} -> ~${r.after} tokens (-${r.pct}%)`);
    }
  }
}

function readInput(file) {
  const bytes = fs.readFileSync(file);
  const text = bytes.toString("utf8");
  if (bytes.includes(0) || !Buffer.from(text).equals(bytes)) {
    throw new Error("expected UTF-8 text without NUL bytes");
  }
  return [file === 0 ? "stdin" : file, text];
}

try {
  main((files.length ? files : [0]).map(readInput));
} catch (error) {
  console.error(`ja-token-trim: ${error.message}`);
  process.exitCode = 1;
}
