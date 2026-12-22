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
    // An absent hint would trigger automatic formatter and kind detection.
    if (!formatter) return bytes;
    const generic = formatter === "generic";
    if (generic && !text.split("\n").every(line => !line || /^(INFO|DEBUG|TRACE) /.test(line))) return bytes;
    const result = crush(text, generic ? { level, kind: "log" } : { level, formatter });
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
  // Queue writes without pausing input reads: awaiting drain inside the read
  // loop lets the child pipe fill and breaks writers using blocking writes.
  let queue = Promise.resolve(), queued = 0;
  function write(chunk) {
    queued += chunk.length;
    queue = queue.then(async () => {
      queued -= chunk.length;
      if (!output.write(chunk)) await once(output, "drain");
    });
  }
  for await (const chunk of input) {
    if (size + chunk.length <= limit) chunk.copy(buffer, size);
    else {
      if (buffer) write(buffer.subarray(0, size));
      buffer = null;
      write(chunk);
      if (queued > 4 * 1024 * 1024) await queue;
    }
    size += chunk.length;
  }
  await queue;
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
  const help = "Usage: jtt run [--budget N] [--level light|balanced|max] [--stats] [--tokenizer NAME [--token-guard]] [--capture|--raw] -- COMMAND [ARGS...]\nExperimental: --budget N";
  if (args.slice(0, split < 0 ? args.length : split).some(arg => arg === "--help" || arg === "-h")) {
    console.log(`${help}
TTY stdin defaults to passthrough. With redirected stdin, capture is automatic.
--capture closes TTY stdin and previews output. Redirected stdin stays connected.
--raw forces passthrough without a preview. --stats reports byte counts on stderr when capturing.
stdout and stderr stay separate. Each stream over 256 KiB passes through unchanged.
Previews are lossy with no retrieval. Rerun with --raw for full output.`);
    return;
  }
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
  const formatter = commandFormat(args.slice(split + 1), "generic");
  if (budget && (mode === "--raw" || guard)) usage("--budget is incompatible with --raw and --token-guard");
  const tty = require("node:tty").isatty(0);
  if (budget && !mode && tty) mode = "--capture";
  const raw = mode === "--raw" || (!mode && tty);
  if (guard && !tokenizer) usage("--token-guard requires --tokenizer");
  let measure;
  if (tokenizer) {
    try { measure = await meter(tokenizer, guard); }
    catch (error) { return usage(error.message); }
  }
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  // Keep interactive jobs in the foreground group. For captured or redirected jobs,
  // descendants can retain the pipes even after the direct child exits.
  const group = process.platform !== "win32" && !(tty && raw);
  function forward(signal) {
    if (!child?.pid) return;
    if (!group) return child.kill(signal);
    try { process.kill(-child.pid, signal); }
    catch (error) { if (error.code !== "ESRCH") throw error; }
  }
  let child;
  try {
    const command = args[split + 1];
    if (process.platform === "win32" && isBatch(command, process.platform, process.env,
      process.cwd(), file => require("node:fs").statSync(file, { throwIfNoEntry: false })?.isFile()))
      throw new Error("Windows .cmd/.bat shims require a shell. Use a native .exe or node script.js.");
    child = spawn(command, args.slice(split + 2), {
      shell: false, detached: group, stdio: raw ? "inherit" : [tty ? "ignore" : "inherit", "pipe", "pipe"]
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
    if (child?.pid && child.exitCode === null) forward("SIGTERM");
    console.error("jtt run:", error.message);
    process.exitCode = error.code === "ENOENT" ? 127 : 126;
  } finally {
    for (const signal of signals) process.off(signal, forward);
  }
};

// Never send user arguments through cmd.exe. Probe Windows search candidates
// only to diagnose batch shims, leaving native execution to shell-free spawn.
function isBatch(command, platform, env, cwd, exists) {
  if (platform !== "win32") return false;
  const path = require("node:path").win32;
  if (/\.(cmd|bat)$/i.test(command)) return true;
  if (/\.(com|exe)$/i.test(command)) return false;
  const dirs = /[\\/:]/.test(command) ? [cwd] :
    [cwd, ...(env.PATH || "").split(";").map(dir => dir.replace(/^"|"$/g, ""))];
  const extensions = (env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";");
  for (const dir of dirs) {
    const base = path.resolve(cwd, dir, command);
    for (const ext of extensions) {
      if (/^\.(com|exe|cmd|bat)$/i.test(ext) && exists(base + ext))
        return /^\.(cmd|bat)$/i.test(ext);
    }
  }
  return false;
}
module.exports.isBatch = isBatch;
