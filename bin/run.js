"use strict";
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { crush } = require("../src/crush");
const { commandFormat } = require("../src/formatters");
const { meter, summary, parseBudget, budgetPreview } = require("./measure");
const limit = 256 * 1024;

function preview(bytes, level, formatter) {
  try {
    const text = new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(bytes);
    // Keep control sequences (including ANSI escapes) completely intact.
    if (/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f]/.test(text)) return bytes;
    const result = crush(text, { level, formatter });
    if (!result.truncated || text.includes(result.id)) return bytes;
    const out = Buffer.from(result.text.replaceAll(", id=" + result.id + "]", "]"));
    if (out.length < bytes.length) return out;
  } catch {
    // Invalid UTF-8 or compression failure. The original buffer is untouched.
  }
  return bytes;
}

async function capture(input, output, level, formatter, measure, budget) {
  let buffer = Buffer.allocUnsafe(limit), size = 0;
  async function write(chunk) {
    if (!output.write(chunk)) await once(output, "drain");
  }
  for await (const chunk of input) {
    if (size + chunk.length <= limit) chunk.copy(buffer, size);
    else {
      if (buffer) await write(buffer.subarray(0, size));
      buffer = null;
      await write(chunk);
    }
    size += chunk.length;
  }
  if (!buffer || !size) return [size, size];
  const start = performance.now();
  const original = buffer.subarray(0, size);
  let out;
  const text = original.toString();
  if (budget && !/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f-\x9f]/.test(text) && Buffer.from(text).equals(original)) {
    try {
      out = Buffer.from((await budgetPreview(text, { budget, level }, measure, () => "rerun --raw")).text);
    } catch (error) {
      if (error.code !== "BUDGET_TOO_SMALL") throw error;
      console.error("[jtt]", error.message);
      out = Buffer.alloc(0);
    }
  } else out = preview(original, level, formatter);
  let tokens;
  const readable = !original.includes(0) && Buffer.from(text).equals(original);
  if (measure && readable) {
    try {
      tokens = await measure(original.toString(), out.toString(), start);
      if (tokens.guarded) out = original;
    } catch (error) {
      if (!budget) await write(original);
      throw error;
    }
  }
  const ms = performance.now() - start;
  await write(out);
  if (readable) require("./history").record("run", text, out.toString(), ms, tokens);
  return [size, out.length, tokens];
}

module.exports = async function run(args, usage) {
  const split = args.indexOf("--");
  const help = "Usage: jtt run [--budget N] [--level light|balanced|max] [--stats] [--tokenizer NAME [--token-guard]] [--capture|--raw] -- COMMAND [ARGS...]";
  if (split < 0 || !args[split + 1]) usage(help);
  let level = "balanced", stats = false, mode, budget, tokenizer, guard = false;
  for (let i = 0; i < split; i++) {
    const flag = args[i];
    if (flag === "--stats") stats = true;
    else if (flag === "--budget" || flag.startsWith("--budget="))
      budget = parseBudget(flag === "--budget" ? args[++i] : flag.slice(9), usage);
    else if (flag === "--token-guard") guard = true;
    else if (flag === "--tokenizer" || flag.startsWith("--tokenizer=")) {
      tokenizer = flag === "--tokenizer" ? args[++i] : flag.slice(12);
      if (!tokenizer || tokenizer.startsWith("-")) usage(help);
    }
    else if (flag === "--level" || flag.startsWith("--level=")) {
      level = flag === "--level" ? args[++i] : flag.slice(8);
      if (!["light", "balanced", "max"].includes(level)) usage(help);
    } else if (!mode && ["--raw", "--capture"].includes(flag)) mode = flag;
    else usage(help);
  }
  const formatter = commandFormat(args.slice(split + 1));
  if (budget && (mode === "--raw" || guard)) usage("--budget is incompatible with --raw and --token-guard");
  if (budget && !mode && process.stdin.isTTY) mode = "--capture";
  const raw = mode === "--raw" || (!mode && process.stdin.isTTY);
  if (guard && !tokenizer) usage("--token-guard requires --tokenizer");
  let measure;
  if (tokenizer) {
    try { measure = await meter(tokenizer, guard); }
    catch (error) { return usage(error.message); }
  }
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  const forward = signal => child.kill(signal);
  let child;
  try {
    child = spawn(args[split + 1], args.slice(split + 2), {
      shell: false, stdio: raw ? "inherit" : [mode ? "ignore" : "inherit", "pipe", "pipe"]
    });
    for (const signal of signals) process.on(signal, forward);
    const [[code, signal], stdout, stderr] = await Promise.all([
      once(child, "close"),
      !raw && capture(child.stdout, process.stdout, level, formatter, measure, budget),
      !raw && capture(child.stderr, process.stderr, level, formatter, measure, budget)
    ]);
    if (stats) console.error(raw ? "[jtt] passthrough" :
      `[jtt] bytes stdout ${stdout.slice(0, 2).join(" -> ")} stderr ${stderr.slice(0, 2).join(" -> ")}`);
    if (measure && !raw) {
      for (const [name, [size, , tokens]] of Object.entries({ stdout, stderr })) {
        if (size && (stats || tokens?.increased))
          console.error(`[jtt] ${name} ${tokens ? summary(tokens) : "tokens unavailable (passthrough)"}`);
      }
    }
    process.exitCode = code ?? 128 + require("node:os").constants.signals[signal];
    if (signal && process.platform !== "win32") {
      for (const stream of [process.stdout, process.stderr])
        if (stream.writableLength) await new Promise(resolve => stream.write("", resolve));
      for (const name of signals) process.off(name, forward);
      process.kill(process.pid, signal);
    }
  } catch (error) {
    if (child?.pid && child.exitCode === null) child.kill();
    console.error("jtt run:", error.message);
    process.exitCode = error.code === "ENOENT" ? 127 : 126;
  } finally {
    for (const signal of signals) process.off(signal, forward);
  }
};
