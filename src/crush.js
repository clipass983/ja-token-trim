"use strict";

const { createHash } = require("node:crypto");
const { compress, estimateTokens } = require("./compress");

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

const fence = /^ {0,3}(?:```|~~~)/m;
const frame = /^\s+at\s+\S+/;
const pythonFrame = /^\s+File ".+", line \d+/;
const color = /\x1b\[[0-9;]*m/g;

// One physical line per record. Decline malformed or multiline quoting.
function fields(line, sep) {
  const values = [];
  let start = 0, quoted = false;
  for (let i=0; i<=line.length; i++) {
    if (line[i] === '"') {
      if (!quoted && i !== start) return;
      if (quoted && line[i+1] === '"') { i++; continue; }
      if (quoted && i+1 < line.length && line[i+1] !== sep) return;
      quoted = !quoted;
    } else if (!quoted && (line[i] === sep || i === line.length)) {
      values.push(line[start] === '"' ? line.slice(start+1,i-1).replace(/""/g,'"') : line.slice(start,i));
      start = i+1;
    }
  }
  if (!quoted) return values;
}

function delimited(lines, kind, mark) {
  const sep = kind === "csv" ? "," : "\t";
  const rows = lines.slice(1, lines.at(-1) === "" ? -1 : undefined);
  const width = fields(lines[0].replace(/\r$/, ""),sep)?.length;
  const data = rows.map(row => fields(row.replace(/\r$/, ""),sep));
  if (!width || width < 2 || data.some(row => row?.length !== width)) return lines.join("\n");
  return [lines[0], ...sampleRows(rows,data,mark), ...(lines.at(-1) === "" ? [""] : [])].join("\n");
}

function patch(lines, mark) {
  const context = new Set();
  lines.forEach((line,i) => {
    if (!line.startsWith(" ") || issue.test(line)) {
      for (let j=i-2; j<=i+2; j++) context.add(j);
    }
  });
  return select(lines, i => context.has(i) || !i || i === lines.length-1, mark).join("\n");
}

function stack(lines, mark) {
  const frames = [];
  lines.forEach((line,i) => {
    if (frame.test(line) || pythonFrame.test(line)) frames.push(i);
  });
  const skip = new Set();
  for (const i of frames.slice(2,-2)) {
    if (issue.test(lines[i])) continue;
    skip.add(i);
    if (pythonFrame.test(lines[i]) && /^    \S/.test(lines[i+1]) && !issue.test(lines[i+1])) skip.add(i+1);
  }
  return select(lines,i => !skip.has(i),mark).join("\n");
}

function detect(text, lines) {
  if (/^\s*[\[{]/.test(text)) {
    try { JSON.parse(text); return "json"; } catch { /* fall through */ }
  }
  if (lines.some(s => s.length > 65535) || fence.test(text) || text.includes("\0")) return "prose";
  const sample = [];
  for (const line of lines) {
    if (line.trim()) sample.push(line.replace(color,"").trimEnd());
    if (sample.length === 80) break;
  }
  const majority = re => sample.length && sample.filter(s => re.test(s)).length > sample.length / 2;
  if (sample.some(s => /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(s)) &&
      sample.some((s,i) => s.startsWith("--- ") && sample[i+1]?.startsWith("+++ "))) return "diff";
  if (majority(stamp) || (majority(severity) && sample.some(s => /^\s*\[?(?:[A-Z]{4,}|エラー|警告|情報)/.test(s)))) return "log";
  if (sample.filter(s => frame.test(s) || pythonFrame.test(s)).length >= 2 &&
      sample.some(s => issue.test(s) || /^Traceback /.test(s))) return "stack";
  if (sample.length >= 3) {
    for (const sep of ["\t",","]) {
      if (!sample[0].includes(sep)) continue;
      const header = fields(sample[0],sep);
      if (header?.length >= 2 && header.every(v => v && !/\s/.test(v)) &&
          sample.slice(1).every(s => fields(s,sep)?.length === header.length)) return sep === "," ? "csv" : "tsv";
    }
  }
  if (lines.some((s, i) => i && lines[i-1].includes("|") && divider.test(s))) return "table";
  if (majority(grep)) return "grep";
  if (sample.some(s => signature.test(s) || imports.test(s))) return "code";
  if (majority(path)) return "files";
  if (sample.some(s => stamp.test(s) && severity.test(s.replace(stamp,"")))) return "log";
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
  // Dense delimited rows can be scanned directly, one column at a time.
  const dense = Array.isArray(fields[0]) && fields.every(row => row.length === fields[0].length);
  const columns = new Map();
  if (dense) {
    for (let k=0; k<fields[0].length; k++) columns.set(k,fields);
  } else {
    fields.forEach((record,i) => {
      for (const key of Object.keys(record)) {
        if (!columns.has(key)) columns.set(key,[]);
        columns.get(key).push(i);
      }
    });
  }
  for (const [key,column] of columns) {
    const counts = new Map();
    const numbers = [];
    for (let j=0; j<column.length; j++) {
      const v = fields[dense ? j : column[j]][key];
      counts.set(v, (counts.get(v) || 0) + 1);
      if (typeof v === "number" || (typeof v === "string" && /^-?\d+(?:\.\d+)?$/.test(v))) numbers.push(+v);
    }
    numbers.sort((a,b) => a-b);
    const q1 = numbers[Math.floor(numbers.length / 4)];
    const q3 = numbers[Math.floor(numbers.length * 0.75)];
    const fence = (q3 - q1) * 1.5;
    for (let j=0; j<column.length; j++) {
      const i = dense ? j : column[j];
      const v = fields[i][key];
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
  const clean = lines.map(s => s.replace(color,"").replace(stamp,""));
  const context = new Set();
  lines.forEach((s,i) => {
    if (issue.test(s)) for (let j=i-1; j<=i+1; j++) context.add(j);
  });
  const output = [], seen = new Map(), counters = new Map();
  for (let i=0; i<lines.length; i++) {
    const line = lines[i];
    if (context.has(i)) { output.push({line}); continue; }
    const msg = clean[i];
    const counter = msg.length < 1024 && /^\s*\[?(?:INFO|DEBUG|TRACE)\b/.test(msg) && /\d+$/.exec(msg.trimEnd());
    const key = counter && Number.isSafeInteger(Number(counter[0])) ? msg.slice(0,counter.index) : msg;
    if (/^\s*at\s+/.test(key)) {
      const start = i;
      while (i+1 < lines.length && !context.has(i+1) && /^\s*at\s+/.test(lines[i+1].replace(stamp,""))) i++;
      output.push({line});
      if (i > start) output.push({line: mark((i-start) + " stack frames omitted")});
    } else if (counter && Number.isSafeInteger(Number(counter[0]))) {
      const number = Number(counter[0]);
      const entry = counters.get(key);
      if (entry) {
        entry.count++;
        entry.min = Math.min(entry.min,number);
        entry.max = Math.max(entry.max,number);
      } else {
        const first = {line, count:1, min:number, max:number};
        counters.set(key,first);
        output.push(first);
      }
    } else if (seen.has(key)) {
      seen.get(key).count++;
    } else {
      const entry = {line, count: 1};
      seen.set(key, entry);
      output.push(entry);
    }
  }
  return output.map(({line,count,min,max}) => count > 1 ? line + " " +
    mark((count-1) + " repeats omitted" + (min < max ? ", range " + min + ".." + max : "")) : line).join("\n");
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
  if (fence.test(text) || text.includes("\0") || text.split("\n").some(line => line.length > 65535)) return text;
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

function fit(text, max, mark) {
  if (text.length <= max) return text;
  const omitted = mark("budget omitted");
  const room = max - omitted.length;
  const lines = text.split("\n");
  const selected = new Set();
  let remaining = room;
  // Reserve room for diagnostic lines before filling with surrounding context.
  function take(i) {
    const line = lines[i];
    if (!line || selected.has(i) || line.includes("[... ") || line.length >= remaining) return;
    selected.add(i);
    remaining -= line.length+1;
  }
  lines.forEach((line,i) => { if (issue.test(line)) take(i); });
  if (selected.size) {
    for (const i of [...selected]) {
      take(i-1);
      take(i+1);
    }
    lines.forEach((_,i) => take(i));
    return [omitted,...lines.filter((_,i) => selected.has(i))].join("\n");
  }
  // Avoid splitting existing markers or surrogate pairs.
  const content = text.replace(/^\[\.\.\. [^\n]*?, id=[a-f0-9]{16}\]\n/, "");
  const prefix = content.split("[... ",1)[0].slice(0,room).replace(/[\uD800-\uDBFF]$/, "");
  return prefix + omitted;
}

const kinds = ["csv","tsv","diff","stack","json","log","grep","files","code","table","prose"];
function crush(text, {kind, maxChars, level = "balanced"} = {}) {
  if (typeof text !== "string") throw new TypeError("Expected string text");
  if (!["light","balanced","max"].includes(level)) throw new RangeError("Unknown level");
  if (kind !== undefined && !kinds.includes(kind)) throw new RangeError("Unknown kind");
  if (maxChars !== undefined && (!Number.isSafeInteger(maxChars) || maxChars < 48))
    throw new RangeError("maxChars must be an integer >= 48");
  const id = remember(text);
  const mark = detail => "[... " + detail + ", id=" + id + "]";
  const lines = text.split("\n");
  const forced = kind !== undefined;
  if (!forced) kind = detect(text, lines);
  let out;
  switch (kind) {
    case "csv": case "tsv": out = delimited(lines,kind,mark); break;
    case "diff": out = patch(lines,mark); break;
    case "stack": out = stack(lines,mark); break;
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
  if (maxChars !== undefined) out = fit(out,maxChars,mark);
  const originalTokens = estimateTokens(text);
  const crushedTokens = out === text ? originalTokens : estimateTokens(out);
  return {text: out, id, originalTokens, crushedTokens, originalChars: text.length, crushedChars: out.length, kind, truncated: out !== text};
}

module.exports = { crush, retrieve };
