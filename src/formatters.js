"use strict";

function commandFormat([exe, ...args], generic) {
  let name = exe.split(/[\\/]/).pop().replace(/\.(exe|cmd)$/i, "");
  if (/^(npm|pnpm|yarn)$/.test(name)) {
    const task = args[0] === "run" ? args[1] : args[0];
    if (!task && !args.length && name !== "npm") return "build";
    if (/^(i|install|ci|add|build|test|t)$/.test(task)) {
      if (args.length !== (args[0] === "run" ? 2 : 1)) return;
      return /^(test|t)$/.test(task) ? "tests" : "build";
    }
    if (name === "npm") return;
  }
  const wrapped = /^(npx|pnpm|yarn|bunx)$/.test(name);
  if (wrapped) name = args.shift();
  // Only accept known option shapes. A positional argument can itself be a
  // subcommand name, and an unknown option may select a machine format.
  const accepts = flags => args.every(a => !a.startsWith("-") || flags.includes(a));
  if (name === "git") {
    const sub = args.shift();
    if (sub === "status" && accepts(["--porcelain", "--short", "-s"])) return sub;
    if (sub === "log" && accepts(["--oneline"])) return sub;
    if ((sub === "diff" || sub === "show") && accepts([])) return sub;
    return;
  }
  if (name === "rg" && args[0] === "--files" && args.slice(1).every(a => !a.startsWith("-"))) return "files";
  if (name === "grep" || name === "rg")
    return accepts(["-n", "-H", "-nH", "-Hn", "--line-number", "-i", "-r"]) ? "search" : undefined;
  if (name === "find") return accepts([]) ? "files" : undefined;
  if (/^(webpack|vite|next)$/.test(name))
    return (!args.length || (args.length === 1 && args[0] === "build")) ? "build" : undefined;
  if (name === "node" && args[0] === "--test") args.shift();
  else if (/^(cargo|go)$/.test(name)) {
    if (!/^(test|t)$/.test(args.shift())) return;
  } else if (/^python3?$/.test(name)) {
    if (args.shift() !== "-m" || args.shift() !== "pytest") return;
  } else if (name === "tsc" || name === "eslint") return accepts(["--noEmit"]) ? name : undefined;
  else if (!/^(jest|vitest|pytest|py\.test)$/.test(name)) return wrapped ? undefined : generic;
  if (accepts(["-v"])) return "tests";
}

function add(map, key, value) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
}
function render(map, emit) {
  return Array.from(map, ([key, rows]) => emit(key, rows)).join("\n");
}

function status(lines) {
  const out = [], groups = new Map();
  function flush() {
    if (groups.size) out.push(render(groups,(key, paths) => key + "\n" + paths.join("\n")));
    groups.clear();
  }
  let section;
  for (const line of lines) {
    if (/^(Changes |Untracked files:|Unmerged paths:|Ignored files:)/.test(line)) {
      flush();
      section = line;
    }
    const short = /^([ MADRCUT?!]{2}) (.+)$/.exec(line);
    const long = section && /^\t([a-z ]+): +(.+)$/.exec(line);
    if (short && short[1].trim()) add(groups, "[" + short[1] + "]", short[2]);
    else if (long && !/^(Untracked|Ignored)/.test(section)) add(groups,long[1]+":",long[2]);
    else if (section && line.startsWith("\t")) out.push(line.slice(1));
    else out.push(line);
  }
  flush();
  return out.join("\n");
}

const detail = /[\d/\\]|\w\.\w/;
function show(lines, mark, issue, patch) {
  const start = lines.findIndex(s => /^diff --/.test(s));
  if (start < 0) return lines.join("\n");
  return [...lines.slice(0,start), patch(lines.slice(start),mark,detail)].join("\n");
}

const commit = /^commit ([0-9a-f]{7,64})(?: .*)?$/;
function log(lines, mark, issue, patch) {
  const out = [];
  for (let i = 0; i < lines.length;) {
    if (/^diff --/.test(lines[i])) return [...out, patch(lines.slice(i),mark)].join("\n");
    if (!commit.test(lines[i])) { out.push(lines[i++]); continue; }
    const start = i++;
    while (i < lines.length && !commit.test(lines[i]) && !/^diff --/.test(lines[i])) i++;
    const block = lines.slice(start,i);
    const subject = block.findIndex(s => /^    \S/.test(s));
    if (subject < 1 || block.some(s => issue(s) || /^(Merge:|    Merge\b)|BREAKING|IMPORTANT|SECURITY|CVE-|fixes?\s+#/i.test(s))) {
      out.push(block.join("\n"));
    } else {
      const kept = block.filter((s,j) => j && j !== subject &&
        (/^Author: /.test(s) ? /[\d/\\]/ : detail).test(s));
      const omitted = block.length-2-kept.length;
      out.push(block[0].slice(7) + " " + block[subject].trim(), ...kept);
      if (omitted) out.push(mark(omitted+" metadata/body lines omitted"));
    }
  }
  return out.join("\n");
}

function tests(lines, mark, diagnostic) {
  const out = [], suites = [];
  const issue = s => diagnostic(s) || /\b(?:expected|actual|cause|assertion|denied|mismatch|segfault|timed out|ENOTFOUND|ECONNRESET|ETIMEDOUT|EPIPE)\b/i.test(s);
  let passed = 0, omitted = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const tap = /^\s*ok \d+ - /.test(line);
    const timing = tap && /^\s+---\s*$/.test(lines[i+1]);
    if (timing && (!/^\s+duration_ms: \d+(?:\.\d+)?\s*$/.test(lines[i+2]) ||
        !/^\s+\.\.\.\s*$/.test(lines[i+3]))) { out.push(line); continue; }
    const run = /^=== RUN\s+(\S+)\s*$/.exec(line);
    const pass = /^--- PASS: (\S+) \(([\d.]+s)\)\s*$/.exec(run ? lines[i+1] : line);
    if (pass && (!run || pass[1] === run[1]) && !issue(line)) {
      passed++;
      if (run) { omitted++; i++; }
      // The timing and any path or numeric test identifier remain visible.
      out.push((detail.test(pass[1]) ? pass[1]+" " : "") + pass[2]);
      continue;
    }
    if (/^test .* \.\.\. ok\s*$/.test(line) && detail.test(line)) {
      if (!issue(line)) passed++;
      out.push(line);
      continue;
    }
    const suite = /^\s*✓\s+(\S.*) \((\d+) tests?\)(?: \d+ms)?\s*$/.exec(line);
    if (issue(line) || /test result:|Test Suites:|Tests:|\d+ (?:passed|skipped|failed)\b|# (?:SKIP|TODO)|\.\w+:\d+/.test(line)) { out.push(line); continue; }
    const dots = /^((?:.*\.py )?)(\.{3,})((?:\s*\[ *\d+%\])?\s*)$/.exec(line);
    if (dots) {
      passed += dots[2].length;
      omitted++;
      if (dots[1] || dots[3].trim()) out.push(dots[1] + "PASS " + dots[2].length + dots[3]);
    } else if (suite) { passed += Number(suite[2]); out.push(suite[1] + " (" + suite[2] + ")"); }
    else if (/^ok\s+\S+\s+(?:[\d.]+s|\(cached\))\s*$/.test(line)) suites.push(line.slice(2).trim());
    else if (/^\s*PASS\s+/.test(line)) suites.push(line.trim().slice(5).trim());
    else if (/^\s*(?:[✓✔√]\s+|ok \d+ - |test .* \.\.\. ok\s*$)|^.*\.py::\S+ PASSED(?:\s+\[ *\d+%\])?\s*$/.test(line)) {
      passed++;
      omitted++;
      // TAP describes a passing case with a subtest header and timing block.
      if (tap) {
        if (/^\s*# Subtest: /.test(out.at(-1)) && !issue(out.at(-1))) { out.pop(); omitted++; }
        if (timing) { i += 3; omitted += 3; }
      }
    } else out.push(line);
  }
  if (suites.length) out.unshift("PASS "+suites.length+" suites\n"+suites.join("\n"));
  if (passed) out.unshift(mark("PASS " + passed + ", " + omitted + " lines omitted"));
  return out.join("\n");
}

const ts = /^(.+?)(?:\((\d+),(\d+)\):|:(\d+):(\d+) -) ((?:error|warning) TS\d+: .+)$/;
function tsc(lines, mark) {
  const files = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = ts.exec(lines[i]);
    if (!m) { add(files,"",lines[i]); continue; }
    let entry = m[1] + ":" + (m[2] || m[4]) + ":" + (m[3] || m[5]) + " " + m[6];
    while (/^\s+\S/.test(lines[i+1]) && !ts.test(lines[i+1])) entry += "\n" + lines[++i];
    add(files,m[1],entry);
  }
  return render(files,(file, rows) => {
    if (!file) return rows.join("\n");
    const counts = new Map();
    for (const row of rows) counts.set(row,(counts.get(row)||0)+1);
    return Array.from(counts, ([row,n]) => row + (n > 1 ? " "+mark("x"+n+", "+(n-1)+" duplicates omitted") : "")).join("\n");
  });
}

function eslint(lines) {
  const files = new Map(), rest = [];
  let file, errors = 0, warnings = 0;
  for (const line of lines) {
    const location = /^(.+?):(\d+:\d+): (.*)$/.exec(line);
    const detail = location && /^(.+) \[(Error|Warning)(?:\/([^\]]+))?\]$/.exec(location[3]);
    const unix = detail && [null,location[1],location[2],detail[1],detail[2],detail[3]];
    const stylish = /^\s+(\d+:\d+)\s+(error|warning)\s+(\S.*)$/.exec(line);
    if (stylish) {
      const message = stylish[3].trimEnd();
      const split = message.lastIndexOf("  ");
      stylish[3] = split < 0 ? message : message.slice(0,split).trimEnd();
      stylish[4] = split < 0 ? "" : message.slice(split+2);
    }
    if (!unix && !(file && stylish)) {
      if (/^\S/.test(line) && !/^(✖|\d+ problems?)/.test(line)) file = line;
      rest.push(line);
      continue;
    }
    const [,path,pos,msg,sev,rule] = unix || [null,file,stylish[1],stylish[3],stylish[2],stylish[4]];
    if (sev.toLowerCase() === "error") errors++; else warnings++;
    if (!files.has(path)) files.set(path,new Map());
    add(files.get(path),sev.toLowerCase()+" "+(rule || ""),pos+" "+msg);
  }
  if (!files.size) return lines.join("\n");
  return [render(files,(path,rules) => path+"\n"+render(rules,(key,rows) => key+"\n"+rows.join("\n"))),
    ...rest.filter(s => !files.has(s)), errors+" errors, "+warnings+" warnings"].join("\n");
}

function search(lines, mark, issue) {
  const files = new Map();
  const single = lines.every(s => !s || /^\d+:/.test(s));
  for (const line of lines) {
    if (single && line) { add(files,null,line); continue; }
    const match = /^(.+?):(\d+:.*)$/.exec(line);
    if (match) add(files,match[1],match[2]);
    else add(files,"",line);
  }
  return render(files,(path,rows) => {
    if (path === "") return rows.join("\n");
    const kept = rows.filter((s,i) => i < 19 || i === rows.length-1 || issue(s) || /\.\w+:\d+/.test(s));
    if (kept.length < rows.length) kept.push(mark((rows.length-kept.length)+" matches omitted"));
    return (path ? path+"\n" : "")+kept.join("\n");
  });
}

function files(lines, mark, issue) {
  if (lines.some(s => s.includes("\0"))) return lines.join("\n");
  const groups = new Map();
  for (const line of lines) {
    const end = Math.max(line.lastIndexOf("/"),line.lastIndexOf("\\"))+1;
    if (!end || /^find:/.test(line) || issue(line) || end === line.length) add(groups,"",line);
    else add(groups,line.slice(0,end),line.slice(end));
  }
  return render(groups,(dir,names) => !dir ? names.join("\n") :
    names.length === 1 ? dir+names[0] : dir+"\n  "+names.join("\n  "));
}

const progress = /^(?:npm (?:http|timing|verbose|info)|Progress:|Resolving|Fetching|Linking|Building|transforming|rendering chunks|computing gzip size|Compiling|Generating static pages|<s> \[webpack\.Progress\]|\[\d+\/\d+\])(?:\s|\.|$)/i;
function build(lines, mark, diagnostic) {
  const issue = s => diagnostic(s) || /^npm http fetch GET [45]\d\d\b/.test(s);
  const out = [];
  for (let i=0; i<lines.length;) {
    const line = lines[i++];
    if (!progress.test(line) || issue(line)) { out.push(line); continue; }
    const prefix = /^(?:Progress: resolved |<s> \[webpack\.Progress\] |Generating static pages |npm http fetch GET )/.exec(line)?.[0];
    if (prefix && lines[i]?.startsWith(prefix) && lines[i] !== line) {
      out.push(prefix.trimEnd());
      i--;
      while (lines[i]?.startsWith(prefix) && !issue(lines[i])) out.push("  "+lines[i++].slice(prefix.length));
      continue;
    }
    const start = i;
    while (lines[i] === line) i++;
    out.push(line);
    if (i > start) out.push(mark((i-start)+" repeated progress lines omitted"));
  }
  return out.join("\n");
}

const registry = new Map(Object.entries({status,log,show,build,files,tests,tsc,eslint,search}));
function format(lines, hint, mark, issue, patch) {
  if (lines.some(s => s.length > 65535)) return lines.join("\n");
  if (hint === "diff") return patch(lines,mark);
  if (!hint) {
    if (ts.test(lines[0])) hint = "tsc";
    else if (commit.test(lines[0]) && /^Author: /.test(lines[1])) hint = "log";
    else if (lines.some(s => /^(?:test result: (?:ok|FAILED)\.|--- (?:PASS|FAIL): \S+ \([\d.]+s\)|ok\s+\S+\s+(?:[\d.]+s|\(cached\))\s*$)/.test(s))) hint = "tests";
    else if (lines.some(s => /^(?:Progress: resolved |npm (?:http|timing|verbose) |vite v\d|<s> \[webpack\.Progress\]|yarn install v)/.test(s))) hint = "build";
    else if (lines[0] === "TAP version 13" || lines.some(s => /^(Tests: +\d|Test Suites: | *Test Files +\d|=+ .* passed in )/.test(s))) hint = "tests";
    else if (/^\S.*:\d+:\d+: /.test(lines[0]) && / \[(Error|Warning)\//.test(lines[0])) hint = "eslint";
    else if (/^\s+\d+:\d+\s+(error|warning)\s+/.test(lines[1])) hint = "eslint";
    else if (/^On branch /.test(lines[0])) hint = "status";
  }
  return registry.get(hint)?.(lines,mark,issue,patch);
}
module.exports = { commandFormat, format };
