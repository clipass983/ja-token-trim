"use strict";
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const server = path.resolve(__dirname, "../mcp/server.js");
const workspace = path.resolve(process.argv[2] || process.cwd());
const config = {
  mcpServers: {
    jtt: {
      type: "stdio",
      command: process.execPath,
      args: [server],
      env: { JTT_WORKSPACE: workspace },
    },
  },
};
const request = JSON.stringify({
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "example", version: "1" } },
}) + "\n";
const result = spawnSync(config.mcpServers.jtt.command, config.mcpServers.jtt.args, {
  input: request, encoding: "utf8", env: { ...process.env, ...config.mcpServers.jtt.env },
});
if (result.error || result.status !== 0) throw result.error || new Error(result.stderr);
const reply = JSON.parse(result.stdout.trim());
if (reply.error || reply.result?.serverInfo?.name !== "ja-token-trim") throw new Error("MCP initialization failed");
console.log("MCP server initialized:", reply.result.serverInfo.name);
console.log("Workspace:", workspace, "(run from your project or pass its directory as an argument)");
console.log("Claude Code project .mcp.json example (merge the jtt entry with existing servers):");
console.log(JSON.stringify(config, null, 2));
