"use strict";
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { crush } = require("../src/crush");
const { commandFormat } = require("../src/formatters");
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

async function capture(input, output, level, formatter) {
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
  const out = preview(buffer.subarray(0, size), level, formatter);
  await write(out);
  return [size, out.length];
}

module.exports = async function run(args, usage) {
  const split = args.indexOf("--");
  const help = "Usage: jtt run [--level light|balanced|max] [--stats] [--capture|--raw] -- COMMAND [ARGS...]";
  if (split < 0 || !args[split + 1]) usage(help);
  let level = "balanced", stats = false, mode;
  for (let i = 0; i < split; i++) {
    const flag = args[i];
    if (flag === "--stats") stats = true;
    else if (flag === "--level" || flag.startsWith("--level=")) {
      level = flag === "--level" ? args[++i] : flag.slice(8);
      if (!["light", "balanced", "max"].includes(level)) usage(help);
    } else if (!mode && ["--raw", "--capture"].includes(flag)) mode = flag;
    else usage(help);
  }
  const formatter = commandFormat(args.slice(split + 1));
  const raw = mode === "--raw" || (!mode && process.stdin.isTTY);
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
      !raw && capture(child.stdout, process.stdout, level, formatter),
      !raw && capture(child.stderr, process.stderr, level, formatter)
    ]);
    if (stats) console.error(raw ? "[jtt] passthrough" :
      `[jtt] bytes stdout ${stdout.join(" -> ")} stderr ${stderr.join(" -> ")}`);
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
