"use strict";

const { createHash } = require("node:crypto");
const { compress } = require("./compress");

const cache = new Map();
const limit = 50 * 1024 * 1024;
let bytes = 0;

function remember(text) {
  const size = text.length * 2;
  if (size > limit) throw new RangeError("Original exceeds 50 MiB UTF-16 cache capacity");
  const id = createHash("sha256").update(text, "utf16le").digest("hex").slice(0, 16);
  if (cache.has(id)) {
    if (cache.get(id) !== text) throw new Error("Cache ID collision");
    cache.delete(id);
  } else {
    bytes += size;
    while (cache.size >= 200 || bytes > limit) {
      const oldest = cache.keys().next().value;
      bytes -= cache.get(oldest).length * 2;
      cache.delete(oldest);
    }
  }
  cache.set(id, text);
  return id;
}

function retrieve(id, range) {
  if (typeof id !== "string") throw new TypeError("Expected string id");
  if (range !== undefined && (!Number.isSafeInteger(range?.start) ||
      !Number.isSafeInteger(range?.end) || range.start < 1 || range.end < range.start)) {
    throw new RangeError("Expected 1-based inclusive {start, end}");
  }
  const text = cache.get(id);
  if (text === undefined) return undefined;
  cache.delete(id);
  cache.set(id, text);
  if (!range) return text;
  const lines = text.split("\n");
  return lines.slice(range.start - 1, range.end).join("\n").replace(/\r$/, "");
}

const issue = /error|warn|fatal|fail|exception|panic|critical|エラー|警告|失敗|異常|障害/i;
const stamp = /^\[?(?:\d{4}[-/]\d\d[-/]\d\d[T ])?\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\]?\s*/;
const severity = /^\s*\[?(?:trace|debug|info|warn(?:ing)?|error|fatal|critical|エラー|警告|情報)(?:\]|\s|:|：)/i;
const grep = /^(.+?):\d+[:-]/;
const path = /^(?:[A-Za-z]:)?(?:[^\s/\\]*[/\\])+[^/\\]*$|^[\w.-]+\.\w+$/;
const signature = /^\s*(?:(?:export|default|public|private|static|async)\s+)*(?:function\b|class\b|def\b|func\b|fn\b|interface\b|(?:const|let|var)\s+\w+\s*=.*=>|[\w$]+\([^)]*\)\s*\{)/;
const imports = /^(?:\s*(?:import\b|from\s+\S+\s+import|#include)|.*\brequire\s*\()/;
const divider = /^\s*(?:\|\s*)?:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/;

function detect(text, lines) {
  if (/^\s*[\[{]/.test(text)) {
    try { JSON.parse(text); return "json"; } catch { /* fall through */ }
  }
  if (lines.some((s, i) => i && divider.test(s) && lines[i-1].includes("|"))) return "table";
  const sample = lines.filter(Boolean).slice(0, 80).map(s => s.trimEnd());
  const majority = re => sample.length && sample.filter(s => re.test(s)).length > sample.length / 2;
  if (majority(stamp) || majority(severity)) return "log";
  if (majority(grep)) return "grep";
  if (sample.some(s => signature.test(s) || imports.test(s))) return "code";
  if (majority(path)) return "files";
  if (sample.some(s => stamp.test(s) || (sample.length < 5 && severity.test(s)) || /^\s+at /.test(s))) return "log";
  return "prose";
}

// Coalesce adjacent omissions, including gaps between selected outliers.
function select(rows, keep, mark, unit = "lines") {
  const output = [];
  let skipped = 0;
  function flush() {
    if (skipped) output.push(mark(skipped + " " + unit + " omitted"));
    skipped = 0;
  }
  rows.forEach((row, i) => {
    if (!keep(i)) { skipped++; return; }
    flush();
    output.push(row);
  });
  flush();
  return output;
}

// Retain rare values in otherwise repetitive columns and Tukey outliers.
function sampleRows(rows, fields, mark) {
  const keep = new Set([0, 1, rows.length - 1]);
  const columns = new Map();
  fields.forEach((record, i) => {
    for (const [key, value] of Object.entries(record)) {
      if (!columns.has(key)) columns.set(key, []);
      columns.get(key).push([i, value]);
    }
  });
  for (const column of columns.values()) {
    const counts = new Map();
    const numbers = [];
    for (const [, v] of column) {
      counts.set(v, (counts.get(v) || 0) + 1);
      if (typeof v === "number" || (typeof v === "string" && /^-?\d+(?:\.\d+)?$/.test(v))) numbers.push(+v);
    }
    numbers.sort((a,b) => a-b);
    const q1 = numbers[Math.floor(numbers.length / 4)];
    const q3 = numbers[Math.floor(numbers.length * 0.75)];
    const fence = (q3 - q1) * 1.5;
    for (const [i, v] of column) {
      if (column.length <= Math.max(1, rows.length / 10) ||
          (counts.size <= column.length / 2 && counts.get(v) <= Math.max(1, column.length / 10)) ||
          (numbers.length >= 4 && typeof v !== "object" && (+v < q1-fence || +v > q3+fence))) keep.add(i);
    }
  }
  return select(rows, i => keep.has(i) || issue.test(rows[i].replace(
    /"(?:errors?|warnings?)":(?:null|false|0|""|\[\])(?=[,}])/gi, "")), mark, "rows");
}

// Scan validated JSON tokens so retained numbers, keys and escapes never round-trip
// through JS floating point or object serialization.
function jsonSummary(text, mark) {
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}[\],:]|[^\s{}[\],:"]+/g);
  let pos = 0;
  function render(depth, key = "") {
    const token = tokens[pos++];
    if (token !== "[" && token !== "{") {
      if (token.startsWith('"') && token.length > 240 && !issue.test(JSON.parse(token)) &&
          !/id$|path|url|file|error|warn/i.test(key) && !/[/\\]/.test(JSON.parse(token))) {
        const prefix = token.slice(0, 121).replace(/(?:\\(?:u[0-9a-f]{0,3})?|[\uD800-\uDBFF])$/i, "");
        return prefix + mark("string shortened") + '"';
      }
      return token;
    }
    const array = token === "[", end = array ? "]" : "}";
    if (depth >= 40) {
      let nesting = 1;
      while (nesting) {
        const t = tokens[pos++];
        if (t === "[" || t === "{") nesting++;
        if (t === "]" || t === "}") nesting--;
      }
      return mark("deep subtree omitted");
    }
    let parts = [];
    const records = [];
    while (tokens[pos] !== end) {
      const start = pos;
      if (array) {
        parts.push(render(depth+1, key));
        if (depth < 8) records.push(JSON.parse(tokens.slice(start,pos).join("")));
      } else {
        const name = tokens[pos++];
        pos++; // colon
        parts.push(name + ":" + render(depth+1, JSON.parse(name)));
      }
      if (tokens[pos] === ",") pos++;
    }
    pos++;
    let schema = "";
    if (array && parts.length > 6) {
      const objects = records.length && records.every(r => r && typeof r === "object" && !Array.isArray(r));
      if (objects) schema = "schema " + JSON.stringify([...new Set(records.flatMap(Object.keys))]) + "\n";
      parts = sampleRows(parts, objects ? records : records.map(value => ({value})), mark);
    }
    return schema + token + parts.join(",") + end;
  }
  return mark("JSON reformatted") + "\n" + render(0);
}

function logs(lines, mark) {
  const context = new Set();
  lines.forEach((s,i) => {
    if (issue.test(s)) for (let j=i-1; j<=i+1; j++) context.add(j);
  });
  const output = [], seen = new Map();
  for (let i=0; i<lines.length; i++) {
    const line = lines[i];
    if (context.has(i)) { output.push({line}); continue; }
    const key = line.replace(stamp, "");
    if (/^\s*at\s+/.test(key)) {
      const start = i;
      while (i+1 < lines.length && !context.has(i+1) && /^\s*at\s+/.test(lines[i+1].replace(stamp,""))) i++;
      output.push({line});
      if (i > start) output.push({line: mark((i-start) + " stack frames omitted")});
    } else if (seen.has(key)) {
      seen.get(key).count++;
    } else {
      const entry = {line, count: 1};
      seen.set(key, entry);
      output.push(entry);
    }
  }
  return output.map(({line,count}) => count > 1 ? line + " " + mark((count-1) + " repeats omitted") : line).join("\n");
}

function grouped(lines, kind, mark) {
  const groups = new Map();
  for (const line of lines) {
    const key = kind === "grep" ? line.match(grep)?.[1] : line.slice(0, Math.max(line.lastIndexOf("/"), line.lastIndexOf("\\"))+1);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  return [mark("grouped by " + (kind === "grep" ? "file" : "directory")),
    ...Array.from(groups.values(), group => select(group,
      i => i < 4 || i === group.length-1 || issue.test(group[i]), mark).join("\n"))].join("\n");
}

function tables(lines, mark) {
  const output = [];
  for (let i=0; i<lines.length; i++) {
    output.push(lines[i]);
    if (!i || !divider.test(lines[i]) || !lines[i-1].includes("|")) continue;
    const rows = [];
    while (lines[i+1]?.includes("|")) rows.push(lines[++i]);
    if (rows.length) output.push(sampleRows(rows, rows.map(s => s.split("|").map(v => v.trim())), mark).join("\n"));
  }
  return output.join("\n");
}

function code(lines, mark) {
  let bodyIndent = -1;
  return select(lines, i => {
    const s = lines[i];
    const indent = s.search(/\S/);
    if (indent >= 0 && indent <= bodyIndent) bodyIndent = -1;
    if (signature.test(s) && /[{:]\s*$/.test(s)) {
      bodyIndent = indent;
      return true;
    }
    return bodyIndent < 0 || imports.test(s) || issue.test(s) || /^\s*throw\b/.test(s);
  }, mark).join("\n");
}

function prose(text, level, mark) {
  if (/^(?: {0,3})(?:```|~~~)/m.test(text)) return text;
  const seen = new Set();
  let changed = false;
  const parts = text.split(/((?:\r?\n){2,})/);
  const output = [];
  for (let i=0; i<parts.length; i++) {
    const part = parts[i];
    if (!part || issue.test(part) || /[/\\]/.test(part)) {
      output.push(part);
    } else if (seen.has(part)) {
      let count = 1;
      while (parts[i+2] === part) {
        i += 2;
        count++;
      }
      output.push(mark(count + " duplicate paragraphs omitted"));
    } else {
      seen.add(part);
      const out = compress(part, level);
      if (out !== part) changed = true;
      output.push(out);
    }
    output.push(parts[++i] || "");
  }
  const result = output.join("");
  return changed ? mark("prose shortened") + "\n" + result : result;
}

const kinds = ["json","log","grep","files","code","table","prose"];
function crush(text, {kind, level = "balanced"} = {}) {
  if (typeof text !== "string") throw new TypeError("Expected string text");
  if (!["light","balanced","max"].includes(level)) throw new RangeError("Unknown level");
  if (kind !== undefined && !kinds.includes(kind)) throw new RangeError("Unknown kind");
  const id = remember(text);
  const mark = detail => "[... " + detail + ", id=" + id + "]";
  const lines = text.split("\n");
  const forced = kind !== undefined;
  if (!forced) kind = detect(text, lines);
  let out;
  switch (kind) {
    case "json":
      if (!/^\s*[\[{]/.test(text)) throw new TypeError("Expected JSON object or array");
      if (forced) JSON.parse(text);
      out = jsonSummary(text, mark);
      break;
    case "log": out = logs(lines, mark); break;
    case "grep": case "files": out = grouped(lines, kind, mark); break;
    case "table": out = tables(lines, mark); break;
    case "code": out = code(lines, mark); break;
    case "prose": out = prose(text, level, mark); break;
  }
  if (out.length >= text.length) out = text;
  return {text: out, id, originalChars: text.length, crushedChars: out.length, kind, truncated: out !== text};
}

module.exports = { crush, retrieve };
