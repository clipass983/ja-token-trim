const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const init = require("../bin/init");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "jtt-init-"));
const file = name => path.join(root, name);
const read = name => fs.readFileSync(file(name), "utf8");
const put = (name, value) => fs.writeFileSync(file(name), value);
const list = () => fs.readdirSync(root);
function run(args, status = 0) {
  const cwd = process.cwd(), log = console.log, lines = [];
  try {
    process.chdir(root);
    console.log = (...parts) => lines.push(parts.join(" "));
    const invoke = () => init(args.split(" ").filter(Boolean));
    if (status) assert.throws(invoke);
    else invoke();
    return lines.join("\n");
  } finally {
    console.log = log;
    process.chdir(cwd);
  }
}
try {
  assert.match(run(""), /jtt-mcp.json/);
  assert.match(run("--client all"), /mcp_servers.ja-token-trim/);
  assert.deepEqual(list(), []);
  run("--client all --write");
  assert.match(read("CLAUDE.md"), /retrieve_original/);
  assert.match(read("AGENTS.md"), /jtt run/);
  assert.equal(JSON.parse(read(".cursor/mcp.json")).mcpServers["ja-token-trim"].command, "npx");
  assert.match(run("--client all --write"), /No changes/);
  run("--uninstall");
  assert.ok(fs.existsSync(file(".mcp.json")));
  run("--uninstall --write");
  for (const f of ["AGENTS.md", "CLAUDE.md", ".mcp.json", ".cursor/mcp.json", "jtt-codex.toml", "jtt-mcp.json", ".jtt-init.json"])
    assert.ok(!fs.existsSync(file(f)));

  for (const original of ['{"x":9007199254740993}', '{"a":["mcpServers",{}],"mcpServers": { "other": {} }}\n']) {
    put(".mcp.json", original);
    put("CLAUDE.md", "existing\r\ntext");
    run("--write");
    assert.ok(list().some(f => f.startsWith(".mcp.json.jtt-") && read(f) === original));
    assert.ok(JSON.parse(read(".mcp.json")).mcpServers["ja-token-trim"]);
    assert.match(run("--write"), /No changes/);
    run("--uninstall --write");
    assert.equal(read(".mcp.json"), original);
    assert.equal(read("CLAUDE.md"), "existing\r\ntext");
  }
  for (const bad of ["{", "[]", '{"mcpServers":null}', '{"mcpServers":{"ja-token-trim":{}}}', '{"a":1,"a":2}']) {
    put(".mcp.json", bad);
    const before = list();
    run("--client all --write", 2);
    assert.deepEqual(list(), before);
    assert.equal(read(".mcp.json"), bad);
  }
  const existing = read(".cursor/" + fs.readdirSync(file(".cursor")).find(f => f.endsWith(".bak")));
  put(".mcp.json", existing);
  run("--client claude --write");
  run("--uninstall --write");
  assert.equal(read(".mcp.json"), existing);
  console.log("init tests passed");
} finally { fs.rmSync(root, {recursive:true, force:true}); }
