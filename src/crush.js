"use strict";

const { createHash, createHmac, randomBytes } = require("node:crypto");
const { compress, estimateTokens } = require("./compress");

const limit = 50 * 1024 * 1024;
function createCache(identify) {
  const cache = new Map();
  let bytes = 0;

  function remember(text) {
    const size = text.length * 2;
    const id = identify(text);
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

  return { remember, retrieve };
}
const { remember, retrieve } = createCache(text =>
  createHash("sha256").update(text, "utf16le").digest("hex").slice(0, 16));

const issue = /error|warn|fatal|fail|exception|panic|critical|\bnot ok\b|\b(?:err|enoent|eacces|econnrefused|timeout|aborted|killed)\b|[✕✗✖×❌]|\b(?:exit(?:ed)?(?:\s+with)?(?:[\s_-]*(?:code|status))?|return[_ -]?code)["'\s:=_(-]*[1-9]\d*|\b(?:http(?:\/[\d.]+)?|status(?:[_-]?code)?|code)["'\s:=_-]+[45]\d\d\b|エラー|警告|失敗|異常|障害/i;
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
const hasIssue = line => issue.test(line.replace(color,""));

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

const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
function patch(lines, mark, detail) {
  if (lines.some(s => /^GIT binary patch\r?$/.test(s))) {
    const compact = [];
    let binary = false;
    for (let i=0; i<lines.length; i++) {
      const line = lines[i];
      compact.push(line);
      if (/^diff --/.test(line)) binary = false;
      if (/^GIT binary patch\r?$/.test(line)) binary = true;
      if (binary && /^(literal|delta) \d+\r?$/.test(line)) {
        const start = i;
        while (i+1 < lines.length && /^[a-zA-Z][!-~]+\r?$/.test(lines[i+1])) i++;
        if (i > start) compact.push(mark((i-start)+" binary lines omitted"));
      }
    }
    lines = compact;
  }
  const headers = new Map();
  const keep = new Set();
  let file, inHunk = false, oldLeft = 0, newLeft = 0;
  for (let i=0; i<lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("diff --git ")) {
      file = undefined;
      inHunk = false;
    }
    // A removed/added pair can itself start with --- and +++.
    if ((!inHunk || (oldLeft <= 0 && newLeft <= 0)) && line.startsWith("--- ") && lines[i+1]?.startsWith("+++ ") && hunk.test(lines[i+2])) {
      file = {added:0, removed:0};
      headers.set(i+1,file);
      inHunk = false;
    }
    const match = hunk.exec(line);
    if (match) {
      inHunk = true;
      oldLeft = Number(match[1] ?? 1);
      newLeft = Number(match[2] ?? 1);
    } else if (inHunk) {
      if (/^[ -]/.test(line)) oldLeft--;
      if (/^[ +]/.test(line)) newLeft--;
    }
    if (!inHunk || !line.startsWith(" ") || hasIssue(line) || detail?.test(line)) keep.add(i);
    if (inHunk && /^[+-]/.test(line)) {
      keep.add(i-1);
      keep.add(i+1);
      if (file) file[line[0] === "+" ? "added" : "removed"]++;
    }
  }
  const annotated = lines.map((line,i) => {
    const counts = headers.get(i);
    return counts ? line + "\nchanges +" + counts.added + " -" + counts.removed : line;
  });
  // Keep short runs where an omission marker would cost more.
  let omitted = false;
  for (let i=0; i<lines.length;) {
    if (keep.has(i)) { i++; continue; }
    const start = i;
    let size = 0;
    while (i<lines.length && !keep.has(i)) size += lines[i++].length + 1;
    if (size > mark((i-start)+" lines omitted").length + 1) omitted = true;
    else for (let j=start; j<i; j++) keep.add(j);
  }
  return omitted ? select(annotated,i => keep.has(i),mark).join("\n") : lines.join("\n");
}

const locationRef = /(?<![\p{L}\p{N}_./\\-])(?:[A-Za-z]:)?[\p{L}\p{N}_./\\-]+\.\w+:\d+(?::\d+)?/gu;
const references = line => line.match(locationRef) || [];
const important = line => hasIssue(line) || references(line).length > 0;

function stack(lines, mark) {
  const frames = [];
  lines.forEach((line,i) => {
    if (frame.test(line) || pythonFrame.test(line)) frames.push(i);
  });
  const skip = new Set();
  for (const i of frames.slice(2,-2)) {
    if (hasIssue(lines[i])) continue;
    skip.add(i);
    if (pythonFrame.test(lines[i]) && /^    \S/.test(lines[i+1]) && !hasIssue(lines[i+1])) skip.add(i+1);
  }
  const refs = [...skip].flatMap(i => references(lines[i]));
  const preview = select(lines,i => !skip.has(i),mark);
  if (refs.length) preview.push(refs.join(" "));
  return preview.join("\n");
}

function detect(text, lines) {
  if (/^\s*(?:[\[{"\d-]|true|false|null)/.test(text)) {
    try { JSON.parse(text); return "json"; } catch { /* fall through */ }
  }
  if (text.includes("\0")) return "prose";
  const sample = [];
  for (const line of lines) {
    if (line.trim()) sample.push(line.replace(color,"").trimEnd());
    if (sample.length === 80) break;
  }
  const majority = re => sample.length && sample.filter(s => re.test(s)).length > sample.length / 2;
  // Check the suffix once, even when a filename contains thousands of " and "s.
  if (lines.some(s => {
    if (/^GIT binary patch\r?$/.test(s)) return true;
    if (!/^Binary files .+ differ\r?$/.test(s)) return false;
    const split = s.indexOf(" and ", "Binary files ".length + 1);
    return split >= 0 && split + 5 < s.lastIndexOf(" differ");
  })) return "diff";
  if (lines.some((s,i) => s.startsWith("--- ") && lines[i+1]?.startsWith("+++ ") && hunk.test(lines[i+2]))) return "diff";
  if (lines.some(s => s.length > 65535) || fence.test(text)) return "prose";
  if (majority(stamp) || (majority(severity) && sample.some(s => /^\s*\[?(?:[A-Z]{4,}|エラー|警告|情報)/.test(s)))) return "log";
  if (sample.filter(s => frame.test(s) || pythonFrame.test(s)).length >= 2 &&
      sample.some(s => hasIssue(s) || /^Traceback /.test(s))) return "stack";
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
function sampleRows(rows, fields, mark, summary) {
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
    if (summary && counts.size <= 6 && [...counts.keys()].every(v =>
        v === null || typeof v === "boolean" || Number.isSafeInteger(v) ||
        (typeof v === "string" && v.length <= 48))) {
      summary.push(JSON.stringify(key) + " " + [...counts].map(([v,n]) =>
        JSON.stringify(v) + "=" + n).join(" "));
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
  return select(rows, i => keep.has(i) || /\\u[\da-f]{4}/i.test(rows[i]) || hasIssue(rows[i].replace(
    /"(?:errors?|warnings?)":(?:null|false|0|""|\[\])(?=[,}])/gi, "")), mark, "rows");
}

// Scan validated JSON tokens so retained numbers, keys and escapes never round-trip
// through JS floating point or object serialization.
function jsonSummary(text, mark) {
  // A validated top-level string is one token. Avoid regex stack growth on long strings.
  const tokens = text.trimStart().startsWith('"') ? [text.trim()] : text.match(/"(?:\\.|[^"\\])*"|[{}[\],:]|[^\s{}[\],:"]+/g);
  let pos = 0;
  function render(depth, key = "") {
    const token = tokens[pos++];
    if (token !== "[" && token !== "{") {
      if (token.startsWith('"') && token.length > 240 && !hasIssue(JSON.parse(token)) &&
          !/id$|path|url|file|error|warn|status|failure|exception/i.test(key) && !/[/\\]/.test(JSON.parse(token))) {
        const prefix = token.slice(0, 121).replace(/(?:\\(?:u[0-9a-f]{0,3})?|[\uD800-\uDBFF])$/i, "");
        return prefix + mark("string shortened") + '"';
      }
      return token;
    }
    const array = token === "[", end = array ? "]" : "}";
    if (depth >= 40 || /error|failure|exception|status/i.test(key)) {
      const start = pos-1;
      let nesting = 1;
      while (nesting) {
        const t = tokens[pos++];
        if (t === "[" || t === "{") nesting++;
        if (t === "]" || t === "}") nesting--;
      }
      const raw = tokens.slice(start,pos).join("");
      if (depth < 40 || hasIssue(raw) || /"status"|\\u/i.test(raw)) return raw;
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
      const summary = objects ? ["schema " + JSON.stringify([...new Set(records.flatMap(Object.keys))])] : undefined;
      parts = sampleRows(parts, objects ? records : records.map(value => ({value})), mark, summary);
      if (summary) schema = summary.join("\n") + "\n";
    }
    return schema + token + parts.join(",") + end;
  }
  return mark("JSON reformatted") + "\n" + render(0);
}

function logs(lines, mark) {
  const clean = lines.map(s => s.replace(color,"").replace(stamp,""));
  const context = new Set();
  lines.forEach((s,i) => {
    if (hasIssue(clean[i]) || (!frame.test(clean[i]) && references(clean[i]).length)) for (let j=i-1; j<=i+1; j++) context.add(j);
  });
  const last = lines.length - (lines.at(-1) === "" ? 2 : 1);
  // Identical runs can use the same verbatim exemplar for both ends.
  if (lines.some((line,i) => i < last && line !== lines[last])) context.add(last);
  if (frame.test(lines[0])) context.add(0);
  const output = [], seen = new Map(), counters = new Map();
  for (let i=0; i<lines.length; i++) {
    const line = lines[i];
    if (context.has(i)) { output.push({line}); continue; }
    const msg = clean[i];
    const numericCode = /\b(?:status|code|exit|http)\b/i.test(msg);
    const counter = msg.length < 1024 && !numericCode && /^\s*\[?(?:INFO|DEBUG|TRACE)\b/.test(msg) && /\d+$/.exec(msg.trimEnd());
    const base = counter && Number.isSafeInteger(Number(counter[0])) ? msg.slice(0,counter.index) : msg;
    const key = (stamp.test(line) || severity.test(msg)) && !numericCode
      ? base.replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi,"<uuid>")
        .replace(/\b[\da-f]{12,}\b/gi,"<id>").replace(/\d+(?:\.\d+)?/g,"#")
      : base;
    if (/^\s*at\s+/.test(key)) {
      const start = i;
      while (i+1 < lines.length && !context.has(i+1) && /^\s*at\s+/.test(lines[i+1].replace(stamp,""))) i++;
      output.push({line});
      if (i > start) {
        output.push({line: mark((i-start) + " stack frames omitted")});
        const refs = lines.slice(start+1,i+1).flatMap(references);
        if (refs.length) output.push({line: refs.join(" ")});
      }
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
  return output.map(({line,count,min,max}) => count > 1 ? line + "\n" +
    mark((count-1) + " repeats omitted" + (min < max ? ", range " + min + ".." + max : "")) : line).join("\n");
}

function grouped(lines, kind, mark) {
  const groups = new Map();
  for (const line of lines) {
    let key;
    if (kind === "grep") {
      const match = line.match(grep);
      // A numeric colon component may belong to the path. Avoid merging distinct files.
      key = match && /:\d+[:-]/.test(line.slice(match[0].length)) ? line : match?.[1];
    } else {
      key = line.slice(0, Math.max(line.lastIndexOf("/"), line.lastIndexOf("\\"))+1);
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  if (kind === "grep") {
    const output = [];
    for (const group of groups.values()) {
      const refs = [];
      group.forEach((line,i) => {
        const match = line.match(grep);
        if (i < (groups.size === 1 ? 2 : 1) || i === group.length-1 || !match || hasIssue(line) ||
            references(line.slice(match[0].length)).length) output.push(line);
        else {
          const column = line.slice(match[0].length).match(/^([0-9]+):/);
          refs.push(match[0].slice(0,-1) + (column ? ":"+column[1] : ""));
        }
      });
      if (refs.length) output.push(refs.join(" "));
    }
    return [mark("grouped by file, matching lines omitted where only locations shown"), ...output].join("\n");
  }
  return [mark("grouped by directory"),
    ...Array.from(groups.values(), group => select(group,
      i => i < (group.length >= 16 ? 2 : 4) || i === group.length-1 || hasIssue(group[i]), mark).join("\n"))].join("\n");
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
  const kept = lines.filter(s => {
    const indent = s.search(/\S/);
    if (indent >= 0 && indent <= bodyIndent) bodyIndent = -1;
    if (signature.test(s) && /[{:]\s*$/.test(s)) {
      bodyIndent = indent;
      return true;
    }
    return bodyIndent < 0 || imports.test(s) || important(s) || /^\s*throw\b/.test(s);
  });
  return [mark((lines.length-kept.length)+" body lines omitted"), ...kept].join("\n");
}

function prose(text, level, mark) {
  if (fence.test(text) || text.includes("\0") || text.split("\n").some(line => line.length > 65535)) return text;
  const lines = text.split("\n");
  if (lines.length >= 100) {
    return select(lines,i => i < 12 || i >= lines.length-12 || important(lines[i]),mark).join("\n");
  }
  const seen = new Set();
  let changed = false, duplicates = 0;
  const parts = text.split(/((?:\r?\n){2,})/);
  const output = [];
  for (let i=0; i<parts.length; i++) {
    const part = parts[i];
    if (!part || important(part) || /[/\\]/.test(part)) {
      output.push(part);
    } else if (seen.has(part)) {
      duplicates++;
      i++; // skip the separator following this duplicate
      continue;
    } else {
      seen.add(part);
      const out = compress(part, level);
      if (out !== part) changed = true;
      output.push(out);
    }
    output.push(parts[++i] || "");
  }
  const result = output.join("");
  const details = [];
  if (changed) details.push("prose shortened");
  if (duplicates) details.push(duplicates+" duplicate paragraphs omitted");
  return details.length ? mark(details.join(", ")) + "\n" + result : result;
}

// Budget from the original so that line counts and diagnostics survive even
// when the structured preview already contains omission markers.
function fit(text, max, mark) {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const diagnostics = lines.filter(line => hasIssue(line));
  const short = mark("omitted");
  if (diagnostics.length && diagnostics.reduce((n,line) => n+line.length+1,short.length) <= max) {
    return [...diagnostics,short].join("\n");
  }
  const marker = mark("diagnostics omitted");
  const selected = [];
  let room = max - marker.length;
  // Prefer failures over warnings when only some diagnostics fit.
  const warning = /warn|警告/i;
  diagnostics.sort((a,b) => Number(warning.test(a)) - Number(warning.test(b)));
  for (const line of diagnostics) {
    if (line.length + 1 > room) continue;
    selected.push(line);
    room -= line.length + 1;
  }
  if (diagnostics.length) {
    if (selected.length) return [...selected,marker].join("\n");
    const line = diagnostics[0];
    // A shorter marker can leave room for a complete failure at the minimum budget.
    const compact = mark("more");
    if (line.length + 1 + compact.length <= max) return line + "\n" + compact;
    const plain = line.replace(color,"");
    const start = Math.max(0,plain.search(issue));
    return plain.slice(start,start + max-marker.length).replace(/[\uD800-\uDBFF]$/, "") + marker;
  }
  let head = 0, tail = lines.length;
  room = max - mark(lines.length + " lines omitted").length;
  while (head < tail) {
    const front = head <= lines.length-tail;
    const cost = lines[front ? head : tail-1].length + 1;
    if (cost > room) break;
    room -= cost;
    if (front) head++;
    else tail--;
  }
  if (head || tail < lines.length) {
    return [...lines.slice(0,head),mark((tail-head)+" lines omitted"),...lines.slice(tail)].join("\n");
  }
  const n = Math.floor((max-short.length)/2);
  return text.slice(0,n).replace(/[\uD800-\uDBFF]$/, "") + short +
    text.slice(-n).replace(/^[\uDC00-\uDFFF]/, "");
}

const kinds = ["csv","tsv","diff","stack","json","log","grep","files","code","table","prose"];
const { format } = require("./formatters");
function* preview(text, {kind, formatter, maxChars, budget, level = "balanced"} = {}, retrieval, store = remember) {
  if (budget !== undefined && (!Number.isSafeInteger(budget) || budget < 1))
    throw new RangeError("budget must be a positive safe integer");
  if (typeof text !== "string") throw new TypeError("Expected string text");
  if (!["light","balanced","max"].includes(level)) throw new RangeError("Unknown level");
  if (kind !== undefined && !kinds.includes(kind)) throw new RangeError("Unknown kind");
  if (maxChars !== undefined && (!Number.isSafeInteger(maxChars) || maxChars < 48))
    throw new RangeError("maxChars must be an integer >= 48");
  if (text.length * 2 > limit) throw new RangeError("Original exceeds 50 MiB UTF-16 cache capacity");
  if (kind === "json") JSON.parse(text);
  const id = store(text);
  const mark = detail => "[... " + detail + ", id=" + id + "]";
  const lines = text.split("\n");
  let out;
  if (budget !== undefined) {
    kind ??= detect(text, lines);
    out = yield* require("./budget")(text, lines, hasIssue, budget, maxChars,
      retrieval ? retrieval(id) : "retrieve("+id+")");
  } else if (kind === undefined) {
    kind = detect(text, lines);
    if (formatter || (kind !== "json" && kind !== "diff" && !text.includes("\0") && !fence.test(text))) {
      // Match whole lines without CR, then restore the original separator.
      // Leave mixed endings and terminal control returns alone.
      if (text.includes("\r\n") && !/\r(?!\n)|(?<!\r)\n/.test(text)) {
        out = format(text.split("\r\n"), formatter, mark, hasIssue, patch)?.replaceAll("\n", "\r\n");
      } else {
        out = format(lines, formatter, mark, hasIssue, patch);
      }
    }
  }
  if (out === undefined) switch (kind) {
    case "csv": case "tsv": out = delimited(lines,kind,mark); break;
    case "diff": out = patch(lines,mark); break;
    case "stack": out = stack(lines,mark); break;
    case "json":
      out = jsonSummary(text, mark);
      break;
    case "log": out = logs(lines, mark); break;
    case "grep": case "files": out = grouped(lines, kind, mark); break;
    case "table": out = tables(lines, mark); break;
    case "code": out = code(lines, mark); break;
    case "prose": out = prose(text, level, mark); break;
  }
  if (budget === undefined && out.length >= text.length) out = text;
  if (maxChars !== undefined && out.length > maxChars) out = fit(text,maxChars,mark);
  const originalTokens = estimateTokens(text);
  const crushedTokens = out === text ? originalTokens : estimateTokens(out);
  return {text: out, id, originalTokens, crushedTokens, originalChars: text.length, crushedChars: out.length, kind, truncated: out !== text};
}

function crush(text, options) {
  return finish(preview(text, options));
}

function finish(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next(estimateTokens(step.value));
  return step.value;
}

module.exports = { crush, retrieve };
// Internal iterator for the asynchronous CLI counter.
Object.defineProperty(module.exports, "preview", { value: preview });

// Session-local identifiers must also appear in inline omission markers.
Object.defineProperty(module.exports, "createSession", { value() {
  const key = randomBytes(32);
  const cache = createCache(text =>
    createHmac("sha256", key).update(text, "utf16le").digest("base64url").slice(0, 16));
  return {
    crush: (text, options) => finish(preview(text, options, undefined, cache.remember)),
    retrieve: cache.retrieve,
  };
} });
