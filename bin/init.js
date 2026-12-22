const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const name = "ja-token-trim";
const server = { command: "npx", args: ["-y", "--package=ja-token-trim", "ja-token-trim-mcp"] };
const toml = `[mcp_servers.ja-token-trim]
command = "npx"
args = ${JSON.stringify(server.args)}
`;
const block = `<!-- jtt:start -->
## ja-token-trim
For large command outputs use \`jtt run --capture -- git diff\` (substitute the command).
Use MCP read_compressed_file or search_compressed for files, crush_context for logs,
and compress_japanese_prompt for Japanese prompts. Check omitted details before acting:
call retrieve_original with the preview id and range {start: 1, end: 20} in the same server.
For CLI retrieval use jtt --crush --cache-dir DIR then jtt retrieve ID --cache-dir DIR
with the same existing private directory.
<!-- jtt:end -->
`;
const clients = {
  codex: ["jtt-codex.toml", "AGENTS.md"],
  claude: [".mcp.json", "CLAUDE.md"],
  cursor: [".cursor/mcp.json", "AGENTS.md"],
  generic: ["jtt-mcp.json", "AGENTS.md"]
};
const manifest = ".jtt-init.json";
const object = x => x !== null && typeof x === "object" && !Array.isArray(x);
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

function read(file) {
  const dir = path.dirname(file);
  if (stat(dir) && !stat(dir).isDirectory()) throw Error(`Expected a real directory: ${dir}`);
  const info = stat(file);
  if (!info) return null;
  if (!info.isFile() || info.nlink !== 1) throw Error(`Expected a regular unlinked file: ${file}`);
  if (info.size > 16 * 1024 * 1024) throw Error(`Review oversized file manually: ${file}`);
  const c = fs.constants;
  const fd = fs.openSync(file, c.O_RDONLY | c.O_NOFOLLOW | c.O_NONBLOCK);
  let bytes;
  try {
    const current = fs.fstatSync(fd);
    if (current.dev !== info.dev || current.ino !== info.ino || current.nlink !== 1 || current.size !== info.size)
      throw Error(`File changed: ${file}`);
    bytes = fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
  const text = bytes.toString();
  if (!bytes.equals(Buffer.from(text))) throw Error(`Expected UTF-8: ${file}`);
  return text;
}

function parse(file, text) {
  // Count members before and after parsing so duplicate keys cannot disappear silently.
  let count = 0;
  let data;
  try {
    data = JSON.parse(text, function (key, value) {
      if (object(value)) count += Object.keys(value).length;
      return value;
    });
  } catch { throw Error(`Invalid JSON in ${file}. Fix it or use --client generic for a snippet.`); }
  if (!object(data) || count !== [...text.matchAll(/"(?:[^"\\]|\\.)*"\s*:/g)].length)
    throw Error(`Expected a JSON object with unique keys in ${file}`);
  return data;
}

function jsonConfig(file, old, owned, remove, record) {
  const data = parse(file, old ?? "{}");
  const wrapped = !Object.hasOwn(data, "mcpServers");
  const servers = wrapped ? {} : data.mcpServers;
  if (!object(servers)) throw Error(`Expected an mcpServers object in ${file}`);
  const exists = Object.hasOwn(servers, name);
  if (exists && JSON.stringify(servers[name]) !== JSON.stringify(server))
    throw Error(`Conflicting ${name} entry in ${file}. Review it manually or use --client generic.`);
  if (exists === !remove) return old;

  // Insert immediately after the opening brace. Preserve whitespace and numeric literals.
  const raw = old ?? "{}\n";
  const pair = JSON.stringify(name) + ": " + JSON.stringify(server);
  const wrapper = '"mcpServers": {' + pair + '}';
  if (!remove) {
    record.wrapper = wrapped;
    const at = wrapped ? raw.indexOf("{") + 1 : serversStart(raw);
    const comma = Object.keys(wrapped ? data : servers).length ? "," : "";
    return raw.slice(0, at) + (wrapped ? wrapper : pair) + comma + raw.slice(at);
  }
  const whole = owned.wrapper && Object.keys(servers).length === 1;
  const at = whole ? raw.indexOf("{") + 1 : serversStart(raw);
  const entry = whole ? wrapper : pair;
  if (!raw.startsWith(entry, at))
    throw Error(`Formatting changed in ${file}. Remove the ${name} entry manually and retry.`);
  const result = raw.slice(0, at) + raw.slice(at + entry.length).replace(/^,/, "");
  const remaining = parse(file, result);
  return owned.created && !Object.keys(remaining).length ? null : result;
}

function serversStart(raw) {
  let depth = 0, found = false;
  for (const match of raw.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    const token = match[0];
    if (token === "{") {
      if (found) return match.index + 1;
      depth++;
    } else if (token === "}") depth--;
    else if (depth === 1) found = JSON.parse(token) === "mcpServers" && /^\s*:/.test(raw.slice(match.index + token.length));
  }
  throw Error("Cannot locate mcpServers. Merge the generic snippet manually.");
}

module.exports = function init(args) {
  let client = "auto", write = false, remove = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--write") write = true;
    else if (arg === "--uninstall") remove = true;
    else if (arg === "--client") client = args[++i];
    else if (arg === "--dry-run") continue;
    else if (arg === "--help") return console.log("Experimental (JTT_EXPERIMENTAL_INIT=1): jtt init [--client auto|codex|claude|cursor|generic|all] [--uninstall] [--write | --dry-run]\nPreview by default. --write confirms changes.");
    else throw Error(`Unknown option: ${arg}`);
  }
  if (write && args.includes("--dry-run")) throw Error("Choose --write or --dry-run");
  const all = Object.keys(clients);
  if (![...all, "auto", "all"].includes(client)) throw Error("Invalid --client");
  if (!write) return apply(client, all, remove, write);
  const lock = manifest + ".lock";
  fs.mkdirSync(lock, {mode:0o700});
  try { return apply(client, all, remove, write); }
  finally { fs.rmdirSync(lock); }
};

function apply(client, all, remove, write) {
  const previous = read(manifest);
  const metadata = previous === null ? {managed:{}} : parse(manifest, previous);
  const state = metadata.managed;
  if (!object(state) || Object.keys(metadata).length !== 1 || (previous !== null && !Object.keys(state).length)) throw Error(`Review invalid ${manifest}`);
  const allowed = new Set(Object.values(clients).flat());
  for (const [file, record] of Object.entries(state))
    if (!allowed.has(file) || !object(record) || typeof record.created !== "boolean" ||
        Object.keys(record).some(k => k !== "created" && (k !== "wrapper" || typeof record.wrapper !== "boolean")))
      throw Error(`Review invalid ${manifest}`);

  let selected = client === "all" ? all : [client];
  if (client === "auto") {
    selected = [];
    if (stat(".codex") || stat("AGENTS.md") && !stat(".cursor") && !state["jtt-mcp.json"]) selected.push("codex");
    if (stat(".claude") || stat("CLAUDE.md") || stat(".mcp.json")) selected.push("claude");
    if (stat(".cursor")) selected.push("cursor");
    if (!selected.length) selected.push("generic");
  }
  const files = new Set(selected.flatMap(c => clients[c]));
  if (remove && client === "auto") {
    files.clear();
    for (const file of Object.keys(state)) files.add(file);
  }
  if (remove &&
      ["jtt-codex.toml", ".cursor/mcp.json", "jtt-mcp.json"].some(f => state[f] && !files.has(f)))
    files.delete("AGENTS.md");

  console.log(write ? "Applying confirmed plan" : "Preview only. Add --write to confirm.");
  console.log("Only explicit CLI or MCP calls compress content.");
  const changes = [];
  for (const file of files) {
    const owned = state[file];
    if (remove && !owned) continue;
    const old = read(file);
    const record = { created: old === null };
    let next = old;
    if (file.endsWith(".json")) {
      next = jsonConfig(file, old, owned, remove, record);
    } else {
      const md = file.endsWith(".md");
      const content = md ? block : toml;
      const rest = old?.startsWith(content) ? old.slice(content.length) : old ?? "";
      if (md ? /<!-- jtt:(start|end) -->/.test(rest) : rest.length)
        throw Error(`Review conflicting content in ${file} manually.`);
      if (remove && old?.includes(content)) next = rest || (owned.created ? null : "");
      if (!remove && !old?.includes(content)) next = content + (old ?? "");
    }
    if (remove) delete state[file];
    if (next === old) continue;
    if (!remove) state[file] = record;
    changes.push({file, old, next});
    console.log(old === null ? "Create" : next === null ? "Delete" : "Modify (backup)", file);
    if (!remove) console.log(file.endsWith(".md") ? block : file.endsWith(".toml") ? toml : JSON.stringify({mcpServers:{[name]:server}}, null, 2));
  }
  if (!remove && files.has("jtt-codex.toml")) console.log("Manually merge jtt-codex.toml into Codex config.toml.");
  if (!remove && files.has("jtt-mcp.json")) console.log("Manually adapt jtt-mcp.json to your MCP client.");
  const saved = Object.keys(state).length ? JSON.stringify({managed: state}, null, 2) + "\n" : null;
  if (saved !== previous && (changes.length || remove)) {
    changes.push({file:manifest, old:previous, next:saved});
    console.log("Update ownership record", manifest);
  }
  if (!changes.length) console.log("No changes.");
  if (!write) return;
  for (const {file} of changes) {
    const dir = path.dirname(file);
    if (stat(dir)) fs.accessSync(dir, fs.constants.W_OK | fs.constants.X_OK);
  }
  for (const {file, old, next} of changes) {
    if (read(file) !== old) throw Error(`${file} changed. Review and retry.`);
    if (old !== null) {
      const backup = file + ".jtt-" + randomUUID() + ".bak";
      fs.writeFileSync(backup, old, {flag:"wx", mode:0o600});
      console.log("Backup", backup);
      if (next === null && read(file) !== old) throw Error(`${file} changed. Review and retry.`);
    }
    if (next === null) fs.unlinkSync(file);
    else if (old === null) {
      fs.mkdirSync(path.dirname(file), {recursive:true});
      fs.writeFileSync(file, next, {flag:"wx", mode:0o600});
    } else {
      const tmp = file + "." + randomUUID();
      fs.writeFileSync(tmp, next, {flag:"wx", mode:stat(file).mode & 0o777});
      try {
        if (read(file) !== old) throw Error(`${file} changed. Review and retry.`);
        fs.renameSync(tmp, file);
      } catch (error) { fs.unlinkSync(tmp); throw error; }
    }
  }
}
