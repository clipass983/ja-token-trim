#!/usr/bin/env node
// ja-token-trim CLI: compress Japanese prompts / instruction files.
// Usage:
//   ja-token-trim [--level light|balanced|max] [--stats] [file ...]
//   cat CLAUDE.md | ja-token-trim --level balanced --stats
//   ja-token-trim --audit CLAUDE.md AGENTS.md   (report only, no rewrite)
//   ja-token-trim --json --level max prompt.txt
"use strict";
const fs = require("fs");
const { compress, compressWithDiff, estimateTokens } = require("../src/compress.js");

const { crush } = require("../src/crush");
const args = process.argv.slice(2);
let clearing = false, crushing = false, level = "balanced", stats = false, audit = false, json = false;
let check = false, diff = false, threshold, preset;
const files = [];
const diskCache = require("./cache");
let cacheDir = process.env.JA_TOKEN_TRIM_CACHE_DIR || undefined, maxChars;
const retrieving = args[0] === "retrieve";
if (retrieving) args.shift();
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--") { files.push(...args.slice(i + 1)); break; }
  if (a === "--level" || a.startsWith("--level=")) {
    level = a === "--level" ? args[++i] : a.slice(8);
    if (!["light", "balanced", "max"].includes(level)) {
      console.error(`unknown level: ${level} (light|balanced|max)`);
      process.exit(2);
    }
  }
  else if (a === "--preset" || a.startsWith("--preset=")) {
    preset = a === "--preset" ? args[++i] : a.slice(9);
    if (!["email", "chat"].includes(preset)) {
      console.error("Unknown preset (email|chat)");
      process.exit(2);
    }
  }
  else if (a === "--clear-cache") clearing = true;
  else if (a === "--cache-dir") {
    cacheDir = args[++i];
    if (!cacheDir || cacheDir.startsWith("-")) {
      console.error("Expected a cache directory");
      process.exit(2);
    }
  }
  else if (a === "--max-chars") {
    maxChars = Number(args[++i]);
    if (!Number.isSafeInteger(maxChars) || maxChars < 48) {
      console.error("--max-chars requires an integer >= 48");
      process.exit(2);
    }
  }
  else if (a === "--crush") crushing = true;
  else if (a === "--stats") stats = true;
  else if (a === "--check") check = audit = true;
  else if (a === "--diff") diff = true;
  else if (a === "--threshold" || a.startsWith("--threshold=")) {
    const value = a === "--threshold" ? args[++i] : a.slice(12);
    threshold = /^(?:\d+\.?\d*|\.\d+)$/.test(value) ? Number(value) : NaN;
    if (!(threshold >= 0 && threshold <= 100)) {
      console.error("--threshold requires a percentage from 0 to 100");
      process.exit(2);
    }
  }
  else if (a === "--audit") audit = true;
  else if (a === "--json") json = true;
  else if (a === "--help" || a === "-h") {
    console.log("Usage: ja-token-trim [--crush] [--level light|balanced|max] [--preset email|chat] [--stats] [--audit | --check [--threshold N] | --diff] [--json] [file ...]\nReads stdin when no file is given. --audit reports savings without rewriting.\n--check exits 1 above N% estimated token savings (default 0), 2 on errors. --diff shows changed segments.\n--crush summarizes agent context with stats on stderr. --max-chars N caps previews (minimum 48). CLI cache expires on exit by default.\n--cache-dir DIR or JA_TOKEN_TRIM_CACHE_DIR stores originals in an existing private directory for up to 24h of retrieval.\nUsage: ja-token-trim retrieve ID --cache-dir DIR\nUsage: ja-token-trim --clear-cache --cache-dir DIR");
    process.exit(0);
  } else if (a.startsWith("-")) {
    console.error(`Unknown option: ${a} (use -- before filenames beginning with -)`);
    process.exit(2);
  } else files.push(a);
}
function report(name, text) {
  const result = crushing && crush(text, {level,maxChars});
  if (crushing && cacheDir) diskCache(cacheDir,result.id,text);
  const out = crushing ? result.text : compress(text, level, { preset });
  if (crushing) console.error(`[ja-token-trim] ${name} ${result.kind} ${text.length} -> ${out.length} chars (id=${result.id})`);
  const before = result.originalTokens ?? estimateTokens(text), after = result.crushedTokens ?? estimateTokens(out);
  const pct = before ? ((1 - after / before) * 100).toFixed(1) : "0.0";
  return { ...(crushing ? {id:result.id,kind:result.kind} : {}), name, out, before, after, pct, charsBefore: text.length, charsAfter: out.length };
}

function main(inputs) {
  if (diff) {
    for (const [name, text] of inputs) {
      const { changes } = compressWithDiff(text, level, { preset });
      if (changes.length) console.log(`--- ${name}\n+++ ${name} (compressed)`);
      for (const { before, after, index } of changes) {
        console.log(`@@ offset ${index} @@\n-${before}\n+${after}`);
      }
    }
    return;
  }
  const results = inputs.map(([name, text]) => report(name, text));
  if (check && results.some(({ before, after }) =>
    before && 100 * (before - after) / before > (threshold ?? 0))) process.exitCode = 1;
  if (json) {
    console.log(JSON.stringify(results.map(({ out, ...r }) => ({ ...r, level, output: audit ? undefined : out })), null, 2));
    return;
  }
  for (const r of results) {
    if (audit) {
      console.log(`${r.name}: ~${r.before} -> ~${r.after} tokens (-${r.pct}%, ${r.charsBefore} -> ${r.charsAfter} chars, level=${level})`);
    } else {
      process.stdout.write(r.out + (maxChars !== undefined || !r.out || r.out.endsWith("\n") ? "" : "\n"));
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
  if (clearing) {
    if (!cacheDir || files.length || retrieving || crushing || check || diff || audit ||
        stats || json || preset || maxChars !== undefined || threshold !== undefined ||
        args.some(arg => arg.startsWith("--level")))
      throw new Error("Usage: ja-token-trim --clear-cache --cache-dir DIR");
    diskCache.clear(cacheDir);
    return;
  }
  if (preset && (retrieving || crushing)) {
    console.error("--preset requires prompt compression");
    process.exitCode = 2;
    return;
  }
  if (threshold !== undefined && !check)
    throw new Error("--threshold requires --check and a percentage from 0 to 100");
  if ((check || diff) && (crushing || retrieving) || diff && (json || audit || stats))
    throw new Error("--check and --diff require prompt compression, and --diff is standalone");
  if (retrieving) {
    if (files.length !== 1 || !cacheDir) throw new Error("Usage: ja-token-trim retrieve ID --cache-dir DIR");
    process.stdout.write(diskCache(cacheDir,files[0]));
  } else if (maxChars !== undefined && !crushing) throw new Error("--max-chars requires --crush");
  else main((files.length ? files : [0]).map(readInput));
} catch (error) {
  console.error(`ja-token-trim: ${error.message}`);
  process.exitCode = check || diff || threshold !== undefined ? 2 : 1;
}
