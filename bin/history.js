"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { estimateTokens } = require("../src/compress");
const categories = ["compress", "crush", "run", "retrieve"];
const notice = "Tool-observed output reductions only (estimated unless measured), not API billing or total AI consumption savings.";

function location() {
  const root = process.env.JTT_STATS_DIR || path.join(process.env.XDG_CACHE_HOME ||
    path.join(require("node:os").homedir(), ".cache"), "ja-token-trim");
  // Canonicalize the existing ancestor so symlinked parents (macOS
  // /var, /tmp) work; the stats file itself is still link-checked.
  let dir = path.resolve(root);
  const rest = [];
  while (!fs.existsSync(dir)) {
    rest.unshift(path.basename(dir));
    dir = path.dirname(dir);
  }
  // The specified directory itself (or its nearest existing part)
  // must not be a link; symlinked parents above it are environment.
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error("Linked stats directory");
  const file = path.join(fs.realpathSync(dir), ...rest, "stats.jsonl");
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error("Invalid stats file");
  return file;
}

function counts(before, after) {
  return { before, after, saved: before - after };
}

function record(category, input, output, ms, measurement) {
  if (process.env.JTT_EXPERIMENTAL_STATS !== "1" || process.env.JTT_NO_STATS === "1" || !categories.includes(category) ||
      !Number.isFinite(ms) || ms < 0 || ms > Number.MAX_SAFE_INTEGER) return;
  try {
    const retrieve = category === "retrieve";
    const event = { timestamp: Date.now(), category, ms,
      estimated: retrieve ? counts(0, 0) : counts(estimateTokens(input), estimateTokens(output)),
      retrievalAdditional: retrieve ? estimateTokens(output) : 0 };
    if (measurement?.measured) event.measured = counts(measurement.before, measurement.after);
    if (event.measured && !valid(event.measured)) return;
    const file = location();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const c = fs.constants;
    // Concurrent appends can hit sharing violations on Windows; retry
    // briefly instead of silently dropping the event.
    for (let attempt = 0; ; attempt++) {
      let fd;
      try {
        fd = fs.openSync(file, c.O_CREAT | c.O_APPEND | c.O_WRONLY | c.O_NOFOLLOW | c.O_NONBLOCK, 0o600);
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1) return;
        if (process.platform !== "win32" && (stat.mode & 0o077)) fs.fchmodSync(fd, 0o600);
        // One append per event. A leading delimiter isolates an interrupted last write.
        fs.writeSync(fd, "\n" + JSON.stringify(event) + "\n");
        return;
      } catch (error) {
        if (attempt >= 50 || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5 + attempt * 2);
      } finally { if (fd !== undefined) fs.closeSync(fd); }
    }
  } catch { /* Local history must never interrupt output. */ }
}

function totals() {
  return { count: 0, ms: 0, retrievalAdditional: 0,
    estimated: { ...counts(0, 0), ratePct: 0 },
    measured: { ...counts(0, 0), ratePct: 0, count: 0 } };
}

function valid(pair) {
  return pair && Number.isSafeInteger(pair.before) && pair.before >= 0 &&
    Number.isSafeInteger(pair.after) && pair.after >= 0 && pair.saved === pair.before - pair.after;
}

function add(row, event) {
  row.count++;
  row.ms += event.ms;
  row.retrievalAdditional += event.retrievalAdditional;
  if (event.measured) row.measured.count++;
  for (const key of ["estimated", "measured"]) {
    if (!event[key]) continue;
    const pair = row[key];
    for (const field of ["before", "after", "saved"]) pair[field] += event[key][field];
    pair.ratePct = pair.before ? 100 * pair.saved / pair.before : 0;
  }
}

async function aggregate(period, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "week") start.setDate(start.getDate() - 6);
  const result = { period, notice, total: totals(), categories: {} };
  try {
    const file = location();
    const lines = require("node:readline").createInterface({ input: fs.createReadStream(file) });
    for await (const line of lines) {
      if (!line) continue;
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      if (!categories.includes(e?.category) || !Number.isSafeInteger(e.timestamp) ||
          e.timestamp < 0 || e.timestamp > now || (period !== "all" && e.timestamp < start) ||
          !Number.isFinite(e.ms) || e.ms < 0 || e.ms > Number.MAX_SAFE_INTEGER || !Number.isSafeInteger(e.retrievalAdditional) ||
          e.retrievalAdditional < 0 || !valid(e.estimated) ||
          (e.measured !== undefined && !valid(e.measured))) continue;
      add(result.total, e);
      add(result.categories[e.category] ??= totals(), e);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return result;
}

function format(pair) {
  return pair.before + " -> " + pair.after + " tokens, saved " + pair.saved + " (" + pair.ratePct.toFixed(1) + "%)";
}

async function display(args, usage) {
  const flags = new Set(args);
  if (flags.size !== args.length || args.some(a => !["--today","--week","--json","--reset"].includes(a)) ||
      (flags.has("--today") && flags.has("--week")) || (flags.has("--reset") && args.length !== 1))
    usage("Experimental (JTT_EXPERIMENTAL_STATS=1): jtt stats [--today|--week] [--json] or jtt stats --reset");
  if (flags.has("--reset")) {
    try { fs.unlinkSync(location()); } catch (error) { if (error.code !== "ENOENT") throw error; }
    return console.log("Local stats reset.");
  }
  const report = await aggregate(flags.has("--today") ? "today" : flags.has("--week") ? "week" : "all");
  if (flags.has("--json")) return console.log(JSON.stringify(report));
  console.log(notice);
  for (const [name, row] of Object.entries({ total: report.total, ...report.categories })) {
    console.log(`${name} (${report.period}) count ${row.count}, estimated ${format(row.estimated)}, retrieval additional ${row.retrievalAdditional} estimated tokens, ${row.ms.toFixed(2)} ms`);
    if (row.measured.count) console.log(`  measured subset (${row.measured.count}) ${format(row.measured)}`);
  }
}

module.exports = { record, display, aggregate };
