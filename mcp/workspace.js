"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { estimateTokens } = require("../src/compress");
const { loadCounter } = require("../src/tokenizer");

// Fail closed even if the example path exists or resolves through a symlink.
if (process.env.JTT_WORKSPACE === "/REPLACE/with/project")
  throw Error("Replace the JTT_WORKSPACE placeholder with a project directory");
const root = fs.realpathSync.native(process.env.JTT_WORKSPACE ?? process.cwd());
const rootStat = fs.statSync(root, { bigint: true });
if (root === path.parse(root).root || !rootStat.isDirectory()) throw Error("Expected workspace directory");
const sensitive = /^(?:\.env(?:\..*)?|.*\.(?:pem|key)|id_(?:rsa|dsa|ecdsa|ed25519).*|credentials.*|\.npmrc|\.aws|\.git)$/is;
const fileLimit = 1024 * 1024;
const string = { type: "string" };
const budget = { maxChars: { type: "integer", minimum: 48, maximum: 65536, default: 4000 } };
const preview = { ...budget, level: { enum: ["light", "balanced", "max"], type: "string" } };
function tool(name, description, properties, required) {
  return { name, description, inputSchema: { type: "object", properties, required, additionalProperties: false } };
}
const retrieval = " In the same session, call retrieve_original with the returned id and optional 1-based inclusive range {start, end}.";
const tools = [
  tool("read_compressed_file", "Preview workspace UTF-8 file with retrieval id and optional numbered outline." + retrieval, { path: string, ...preview }, ["path"]),
  tool("search_compressed", "Find literal matches grouped by file. Optional basename glob supports *. Narrow the query or use read_compressed_file on a matching file.", { pattern: string, path: string, glob: string, ...budget }, ["pattern"]),
  tool("git_diff_summary", "Summarize supplied Git diff text without invoking Git." + retrieval, { text: string, ...budget }, ["text"]),
  tool("compression_stats", "Compare preview sizes for exactly one of text or workspace path.", { text: string, path: string, ...preview }, []),
];

function check(ok, message = "Invalid arguments") {
  if (!ok) throw Error(message);
}
function resolve(input) {
  check(typeof input === "string" && input && !/[\0]|%(?:00|2e|2f|5c|25)/i.test(input) &&
    (path.sep === "\\" || !input.includes("\\")) &&
    !input.split(/[\\/]/).includes(".."), "Invalid path");
  let target = path.resolve(root, input);
  let rel = path.relative(root, target);
  // Absolute inputs through a symlinked workspace prefix (macOS
  // /var -> /private/var) look outside lexically; canonicalize only
  // then, so in-workspace symlinks still hit the denial below.
  if (path.isAbsolute(input) && (path.isAbsolute(rel) || rel.split(path.sep)[0] === "..")) {
    try {
      const canonical = fs.realpathSync.native(target);
      const canonicalRel = path.relative(root, canonical);
      if (!path.isAbsolute(canonicalRel) && canonicalRel.split(path.sep)[0] !== "..") {
        target = canonical;
        rel = canonicalRel;
      }
    } catch { /* keep lexical */ }
  }
  check(!path.isAbsolute(rel) && rel.split(path.sep)[0] !== "..", "Outside workspace");
  check(same(rootStat, fs.lstatSync(root, { bigint: true })), "Workspace changed");
  let current = root;
  for (const part of rel ? rel.split(path.sep) : []) {
    check(process.platform !== "win32" || !/:|[. ]$/.test(part), "Invalid path");
    check(process.env.JTT_ALLOW_SENSITIVE === "1" || !sensitive.test(part), "Sensitive path denied");
    current = path.join(current, part);
    check(!fs.lstatSync(current).isSymbolicLink(), "Symlink denied");
  }
  check(fs.realpathSync.native(current) === current, "Noncanonical path denied");
  return current;
}

function same(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}

function read(file) {
  const before = fs.lstatSync(file, { bigint: true });
  check(before.isFile(), "Expected regular file");
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd, { bigint: true });
    check(same(before, opened), "File changed");
    if (process.platform === "linux") {
      check(fs.readlinkSync("/proc/self/fd/" + fd) === file, "File changed");
    }
    check(same(opened, fs.lstatSync(resolve(file), { bigint: true })), "File changed");
    const stat = fs.fstatSync(fd);
    check(stat.isFile() && stat.size <= fileLimit, "Invalid or oversized file");
    const buf = Buffer.alloc(stat.size + 1);
    let n = 0;
    while (n < buf.length) {
      const count = fs.readSync(fd, buf, n, buf.length - n, null);
      if (!count) break;
      n += count;
    }
    check(n === stat.size && !buf.subarray(0,n).includes(0), "Changed or binary file");
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf.subarray(0,n));
  } finally { fs.closeSync(fd); }
}

function summarize(text, file, options, crush) {
  const result = crush(text, options);
  if (!file || !/\.(?:[cm]?[jt]sx?|py|rs|go)$/i.test(file)) return result;
  const signatures = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.length <= 1024 && /^(?:(?:export|default|async|abstract|pub|declare) )*(?:(?:class|function\*?|def|fn|func)\s+\S|(?:const|let|var)\s+\S+\s*=.*=>)/.test(line)) {
      const signature = line.replace(/(=>|\)(?:\s*:\s*[^{}]+)?|class\s+[^{}]+)\s*\{.*$/, "$1").trimEnd();
      signatures.push((i+1) + ": " + signature);
    }
  }
  if (!signatures.length) return result;
  let outline = signatures.join("\n");
  if (outline.length * 2 > text.length) return result;
  const marker = "\n[... truncated]";
  if (outline.length > options.maxChars) {
    outline = outline.slice(0, options.maxChars-marker.length).replace(/[\uD800-\uDBFF]$/, "") + marker;
  }
  return { ...result, kind: "outline", text: outline, truncated: true,
    crushedChars: outline.length, crushedTokens: estimateTokens(outline) };
}

function search({ pattern, path: scope = ".", glob = "*" }, max) {
  check(typeof pattern === "string" && pattern.length && pattern.length <= 512 &&
    !/[\r\n]/.test(pattern) && typeof glob === "string" && glob.length <= 256 && !/[\\/]/.test(glob));
  const parts = glob.split("*");
  function matches(name) {
    if (parts.length === 1) return name === glob;
    if (!name.startsWith(parts[0]) || !name.endsWith(parts.at(-1))) return false;
    let pos = parts[0].length;
    for (let i = 1; i < parts.length-1; i++) {
      pos = name.indexOf(parts[i], pos);
      if (pos < 0) return false;
      pos += parts[i].length;
    }
    return pos <= name.length - parts.at(-1).length;
  }
  let entries = 4096, bytes = 16 * fileLimit, out = "", stopped = false;
  const marker = "[... truncated]";
  function visit(file, depth) {
    const stat = fs.statSync(file);
    if (stat.isDirectory()) {
      if (depth >= 32) { stopped = true; return; }
      const dir = fs.opendirSync(file);
      try {
        resolve(file);
        while (!stopped) {
          const entry = dir.readSync();
          if (!entry) break;
          if (--entries < 0) { stopped = true; break; }
          try { visit(resolve(path.join(file, entry.name)), depth+1); }
          catch { /* Skip inaccessible entries. */ }
        }
      } finally { dir.closeSync(); }
      return;
    }
    if (!stat.isFile() || !matches(path.basename(file)) || stat.size > fileLimit) return;
    bytes -= stat.size;
    if (bytes < 0) { stopped = true; return; }
    let text;
    try { text = read(file); } catch { return; }
    let header = JSON.stringify(path.relative(root,file)) + "\n", number = 0;
    for (const line of text.split(/\r?\n/)) {
      number++;
      const index = line.indexOf(pattern);
      if (index < 0) continue;
      const prefix = header + number + ": ";
      const room = max - out.length - prefix.length - marker.length - 1;
      if (line.length > room) {
        if (room > 0) out += prefix + line.slice(index,index+room).replace(/[\uD800-\uDBFF]$/, "") + "\n";
        stopped = true;
        return;
      }
      out += prefix + line + "\n";
      header = "";
    }
  }
  visit(resolve(scope), 0);
  return out + (stopped ? marker : "");
}

async function run(tool, a, crush) {
  check(Object.keys(a).every(k => Object.hasOwn(tool.inputSchema.properties,k)));
  const maxChars = a.maxChars === undefined ? 4000 : a.maxChars;
  check(Number.isInteger(maxChars) && maxChars >= 48 && maxChars <= 65536);
  if (tool.name === "search_compressed") return search(a, maxChars);
  check((a.path === undefined) !== (a.text === undefined));
  const file = a.path === undefined ? undefined : resolve(a.path);
  const text = file ? read(file) : a.text;
  const result = summarize(text, file, { maxChars, level: a.level,
    formatter: tool.name === "git_diff_summary" ? "diff" : undefined }, crush);
  if (tool.name !== "compression_stats") return JSON.stringify(result);
  const stats = {
    chars: { before: text.length, after: result.text.length },
    estimatedTokens: { before: result.originalTokens, after: result.crushedTokens },
  };
  const tokenizer = process.env.JTT_TOKENIZER;
  if (tokenizer) {
    check(["o200k_base","cl100k_base"].includes(tokenizer), "Invalid server tokenizer");
    const count = await loadCounter(tokenizer);
    stats.measuredTokens = { tokenizer, before: await count(text), after: await count(result.text) };
  }
  return JSON.stringify(stats);
}
module.exports = { tools, run, retrieval };
