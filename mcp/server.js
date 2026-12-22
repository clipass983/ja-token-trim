#!/usr/bin/env node
// Minimal MCP stdio server (no dependencies).

"use strict";
const { once } = require("node:events");
const { compress, estimateTokens } = require("../src/compress.js");

const { createSession } = require("../src/crush");
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const workspace = require("./workspace");
const TOOLS = [
  ...workspace.tools,
  {
    name: "crush_context",
    description: "Summarize agent output. Returns JSON with text, counts and a process-local retrieval id.",
    inputSchema: {
      type: "object", required: ["text"],
      properties: {
        text: { type: "string" },
        kind: { type: "string", enum: ["csv","tsv","diff","stack","json","log","grep","files","table","code","prose"] },
        maxChars: { type: "integer", minimum: 48 },
        level: { type: "string", enum: ["light","balanced","max"] },
      },
    },
  },
  {
    name: "retrieve_original",
    description: "Read cached original by id, optionally by 1-based inclusive line range.",
    inputSchema: {
      type: "object", required: ["id"],
      properties: {
        id: { type: "string" },
        range: {
          type: "object", required: ["start","end"],
          properties: { start: {type:"integer", minimum:1}, end: {type:"integer", minimum:1} },
        },
      },
    },
  },
  {
    name: "compress_japanese_prompt",
    description: "Compress a Japanese prompt deterministically (keigo/filler/redundancy removal). Code blocks, URLs, emails and 「quotes」 are preserved. No network, no model call.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string" },
        preset: { type: "string", enum: ["email", "chat", "coding"] },
        level: { type: "string", enum: ["light", "balanced", "max"], default: "balanced" },
      },
      required: ["text"],
    },
  },
  {
    name: "estimate_tokens",
    description: "Estimate token count of Japanese/English mixed text (heuristic: ~1.4 chars/token Japanese, ~4 chars/token other).",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
];


// Bound buffering even when a client never terminates an oversized line.
const maxLine = 4 * 1024 * 1024;
async function serve(input, output) {
  let session = createSession();
  const send = obj => output.write(JSON.stringify(obj) + "\n");
  let line = "", oversized = false;
  async function finish() {
    try {
      if (oversized) send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request exceeds 4 Mi UTF-16 units" } });
      else await handle(line, send, session);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
    }
    line = "";
    oversized = false;
  }
  for await (const chunk of input.setEncoding("utf8")) {
    const parts = chunk.split(/\r|\n/);
    for (let i = 0; i < parts.length; i++) {
      if (i) {
        await finish();
        if (output.writableNeedDrain) await once(output, "drain");
      }
      if (line.length + parts[i].length > maxLine) oversized = true;
      if (!oversized) line += parts[i];
    }
  }
  await finish();
}
if (require.main === module) serve(process.stdin, process.stdout);
module.exports = serve;

async function handle(line, send, session) {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  if (!msg || typeof msg.method !== "string" ||
      (msg.jsonrpc !== undefined && msg.jsonrpc !== "2.0") ||
      (msg.id != null && typeof msg.id !== "string" && !Number.isFinite(msg.id))) {
    send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
    return;
  }
  if (msg.id === undefined) return;
  const { id, method, params } = msg;
  if ((params !== undefined && (!params || typeof params !== "object" || Array.isArray(params))) ||
      (method === "initialize" && params?.protocolVersion !== undefined && typeof params.protocolVersion !== "string")) {
    send({ jsonrpc: "2.0", id, error: { code: -32602, message: "Expected object params and string protocolVersion" } });
    return;
  }
  if (method === "initialize") {
    Object.assign(session, createSession());
    send({ jsonrpc: "2.0", id, result: {
      protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: {} },
      serverInfo: { name: "ja-token-trim", version: require("../package.json").version },
    }});
  } else if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  } else if (method === "tools/call") {
    const name = params && params.name;
    const a = params?.arguments;
    if (typeof name !== "string" || !a || typeof a !== "object" || Array.isArray(a)) {
      send({ jsonrpc: "2.0", id, error: { code: -32602, message: "Expected tool name and object arguments" } });
      return;
    }
    if (a.preset !== undefined && (name !== "compress_japanese_prompt" || !["email", "chat", "coding"].includes(a.preset))) {
      send({ jsonrpc: "2.0", id, error: { code: -32602, message: "Expected email, chat or coding preset for prompt compression only" } });
      return;
    }
    const tool = workspace.tools.find(t => t.name === name);
    if (tool) {
      try {
        const text = await workspace.run(tool, a, session.crush);
        send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
      } catch (error) {
        const message = error.code ? "File unavailable or invalid (" + error.code + (error.syscall ? " " + error.syscall : "") + ")" : error.message;
        send({ jsonrpc: "2.0", id, error: { code: -32602, message } });
      }
      return;
    }
    if (name === "crush_context" || name === "retrieve_original") {
      try {
        const text = name === "crush_context" ? JSON.stringify(session.crush(a.text, a)) : session.retrieve(a.id, a.range);
        if (text === undefined) throw new Error("Unknown or evicted id");
        send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
      } catch (error) {
        send({ jsonrpc: "2.0", id, error: { code: -32602, message: error.message } });
      }
      return;
    }
    if (typeof a.text !== "string" ||
        (name === "compress_japanese_prompt" && a.level !== undefined &&
         !["light", "balanced", "max"].includes(a.level))) {
      send({ jsonrpc: "2.0", id, error: { code: -32602, message: "Expected string text and a valid level" } });
      return;
    }
    let text;
    if (name === "compress_japanese_prompt") {
      const out = compress(a.text, a.level, { preset: a.preset });
      const before = estimateTokens(a.text), after = estimateTokens(out);
      text = `${out}\n\n[ja-token-trim] ~${before} -> ~${after} tokens (-${before ? ((1 - after / before) * 100).toFixed(1) : 0}%)`;
    } else if (name === "estimate_tokens") {
      text = String(estimateTokens(a.text));
    } else {
      send({ jsonrpc: "2.0", id, error: { code: -32602, message: `unknown tool: ${JSON.stringify(name)}` } });
      return;
    }
    send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
  } else if (method === "ping") {
    send({ jsonrpc: "2.0", id, result: {} });
  } else {
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
  }
}
