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
const history = require("./history");
if (args[0] === "init" || args[0] === "stats") {
  const flag = args[0] === "init" ? "JTT_EXPERIMENTAL_INIT" : "JTT_EXPERIMENTAL_STATS";
  if (process.env[flag] !== "1" && args[1] !== "--help")
    usage("Experimental jtt " + args[0] + " requires " + flag + "=1");
}
if (args[0] === "init") {
  try { return require("./init")(args.slice(1)); }
  catch (error) { usage("init: " + error.message); }
}
if (args[0] === "stats")
  return history.display(args.slice(1), usage).catch(() => usage("Cannot access local stats"));
if (args[0] === "run")
  return require("./run")(args.slice(1), usage);
let clearing = false, crushing = false, level = "balanced", stats = false, audit = false, json = false;
let check = false, diff = false, threshold, preset;
const { meter, summary, parseBudget, budgetPreview } = require("./measure");
let tokenizer, guard = false;
const files = [];
const diskCache = require("./cache");
let explicitCache = false;
let cacheDir = process.env.JA_TOKEN_TRIM_CACHE_DIR || undefined, maxChars, budget;
function usage(message) {
  console.error(message);
  process.exit(2);
}
const retrieving = args[0] === "retrieve";
if (retrieving) args.shift();
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--") { files.push(...args.slice(i + 1)); break; }
  if (a === "--level" || a.startsWith("--level=")) {
    level = a === "--level" ? args[++i] : a.slice(8);
    if (!["light", "balanced", "max"].includes(level)) {
      usage(`unknown level: ${level} (light|balanced|max)`);
    }
  }
  else if (a === "--preset" || a.startsWith("--preset=")) {
    preset = a === "--preset" ? args[++i] : a.slice(9);
    if (!["email", "chat", "coding"].includes(preset)) {
      usage("Unknown preset (email|chat|coding)");
    }
  }
  else if (a === "--clear-cache") clearing = true;
  else if (a === "--cache-dir") {
    explicitCache = true;
    cacheDir = args[++i];
    if (!cacheDir || cacheDir.startsWith("-")) {
      usage("Expected a cache directory");
    }
  }
  else if (a === "--max-chars") {
    maxChars = Number(args[++i]);
    if (!Number.isSafeInteger(maxChars) || maxChars < 48) {
      usage("--max-chars requires an integer >= 48");
    }
  }
  else if (a === "--budget" || a.startsWith("--budget=")) {
    budget = parseBudget(a === "--budget" ? args[++i] : a.slice(9), usage);
    crushing = true;
  }
  else if (a === "--crush") crushing = true;
  else if (a === "--tokenizer" || a.startsWith("--tokenizer=")) {
    tokenizer = a === "--tokenizer" ? args[++i] : a.slice(12);
    if (!tokenizer || tokenizer.startsWith("-")) usage("--tokenizer requires an encoding or module path");
  }
  else if (a === "--token-guard") guard = true;
  else if (a === "--stats") stats = true;
  else if (a === "--check") check = audit = true;
  else if (a === "--diff") diff = true;
  else if (a === "--threshold" || a.startsWith("--threshold=")) {
    const value = a === "--threshold" ? args[++i] : a.slice(12);
    threshold = /^(?:\d+\.?\d*|\.\d+)$/.test(value) ? Number(value) : NaN;
    if (!(threshold >= 0 && threshold <= 100)) {
      usage("--threshold requires a percentage from 0 to 100");
    }
  }
  else if (a === "--audit") audit = true;
  else if (a === "--json") json = true;
  else if (a === "--help" || a === "-h") {
    console.log("Usage: ja-token-trim [--crush] [--level light|balanced|max] [--preset email|chat|coding] [--stats] [--audit | --check [--threshold N] | --diff] [--json] [file ...]\n--tokenizer o200k_base|cl100k_base|./module.js measures tokens. --token-guard keeps originals on increases.\nReads stdin when no file is given. --audit reports savings without rewriting.\n--check exits 1 above N% token savings (default 0), 2 on errors or skipped inputs. --diff shows changed segments.\nExperimental --budget N ranks lines within N tokens (implies --crush).\n--crush summarizes agent context with stats on stderr. --max-chars N caps previews (minimum 48). CLI cache expires on exit by default.\n--cache-dir DIR or JA_TOKEN_TRIM_CACHE_DIR stores originals in an existing private directory for up to 24h of retrieval.\nUsage: jtt run [OPTIONS] -- COMMAND [ARGS...] (see jtt run --help)\nUsage: ja-token-trim retrieve ID --cache-dir DIR\nUsage: ja-token-trim --clear-cache --cache-dir DIR\nExperimental (JTT_EXPERIMENTAL_INIT=1): jtt init [--client auto|codex|claude|cursor|generic|all] [--uninstall] [--write]\nExperimental (JTT_EXPERIMENTAL_STATS=1): jtt stats [--today|--week] [--json] or jtt stats --reset (JTT_NO_STATS=1 disables recording)");
    process.exit(0);
  } else if (a.startsWith("-")) {
    usage(`Unknown option: ${a} (use -- before filenames beginning with -)`);
  } else files.push(a);
}
function originalHint(r) {
  if (!stats || budget || json || audit || r.charsAfter >= r.charsBefore) return "";
  if (!cacheDir) return files.length ? " Read the source file for the original." : " stdin was not saved.";
  const command = `jtt retrieve ${r.id}`;
  return explicitCache
    ? ` ${command} --cache-dir DIR (DIR is the same private directory)`
    : ` ${command} (in the same environment)`;
}

async function report(name, text, measure) {
  const start = performance.now();
  const reserved = check && /[\uFFFD\uE000-\uE003]/.exec(text);
  if (reserved) return { name, skipped: true, reason: "U+" + reserved[0].charCodeAt(0).toString(16).toUpperCase() };
  const result = budget ? await budgetPreview(text, {level,maxChars,budget}, measure,
    id => cacheDir ? "jtt retrieve "+id : "see original") : crushing && crush(text, {level,maxChars});
  if (crushing && cacheDir) diskCache(cacheDir,result.id,text);
  let out = crushing ? result.text : compress(text, level, { preset });
  const measurement = measure && await measure(text, out, start);
  if (measurement?.guarded) out = text;
  const before = measurement?.before ?? result.originalTokens ?? estimateTokens(text);
  const after = measurement?.after ?? result.crushedTokens ?? estimateTokens(out);
  const pct = before ? ((1 - after / before) * 100).toFixed(1) : "0.0";
  return { ms: performance.now() - start, ...measurement, ...(crushing ? {id:result.id,kind:result.kind} : {}), name, out, before, after, pct, charsBefore: text.length, charsAfter: out.length };
}

async function main(inputs, measure) {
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
  const results = [];
  for (const [name, text] of inputs) results.push(await report(name, text, measure));
  if (crushing) for (const r of results) {
    console.error(`[ja-token-trim] ${r.name} ${r.kind} ${r.charsBefore} -> ${r.charsAfter} chars (id=${r.id})${originalHint(r)}`);
  }
  if (!audit) results.forEach((r, i) =>
    history.record(crushing ? "crush" : "compress", inputs[i][1], r.out, r.ms, r));
  if (results.some(r => r.skipped)) process.exitCode = 2;
  else if (check && results.some(({ before, after }) =>
    before && 100 * (before - after) / before > (threshold ?? 0))) process.exitCode = 1;
  if (json) {
    console.log(JSON.stringify(results.map(({ out, ms, ...r }) => ({ ...r, ...(r.measured ? { ms, saved: r.before - r.after } : {}), level, output: audit ? undefined : out })), null, 2));
    return;
  }
  for (const r of results) {
    if (r.skipped) console.log(`${r.name}: skipped (${r.reason})`);
    else if (audit) {
      console.log(`${r.name}: ${summary(r)} (${r.charsBefore} -> ${r.charsAfter} chars, level=${level})`);
    } else {
      process.stdout.write(r.out + (((budget || maxChars !== undefined) && r === results[results.length - 1]) || (r.measured && results.length === 1) || !r.out || r.out.endsWith("\n") ? "" : "\n"));
      if (stats || r.increased) console.error(`[ja-token-trim] ${summary(r)}`);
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

async function execute() {
  if (budget && (retrieving || guard)) usage("--budget is incompatible with retrieve and --token-guard");
  if (guard && !tokenizer) usage("--token-guard requires --tokenizer");
  if (tokenizer && (clearing || retrieving || diff)) usage("--tokenizer requires compression");
  if (clearing) {
    if (!cacheDir || files.length || retrieving || crushing || check || diff || audit ||
        stats || json || preset || maxChars !== undefined || threshold !== undefined ||
        args.some(arg => arg.startsWith("--level")))
      usage("Usage: ja-token-trim --clear-cache --cache-dir DIR");
    diskCache.clear(cacheDir);
    return;
  }
  if (preset && (retrieving || crushing)) {
    usage("--preset requires prompt compression");
  }
  if (threshold !== undefined && !check)
    usage("--threshold requires --check and a percentage from 0 to 100");
  if ((check || diff) && (crushing || retrieving) || diff && (json || audit || stats))
    usage("--check and --diff require prompt compression, and --diff is standalone");
  if (retrieving) {
    if (files.length !== 1 || !cacheDir) usage("Usage: ja-token-trim retrieve ID --cache-dir DIR");
    const start = performance.now();
    const original = diskCache(cacheDir,files[0]);
    process.stdout.write(original);
    history.record("retrieve", "", original, performance.now() - start);
  } else if (maxChars !== undefined && !crushing) usage("--max-chars requires --crush");
  else {
    const measure = tokenizer && await meter(tokenizer, guard);
    await main((files.length ? files : [0]).map(readInput), measure);
  }
}
execute().catch(error => {
  console.error(`ja-token-trim: ${error.message}`);
  process.exitCode = check || diff || budget ? 2 : 1;
});
