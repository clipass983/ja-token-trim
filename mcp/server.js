#!/usr/bin/env node
// Minimal MCP stdio server (no dependencies).
// Tools: compress_japanese_prompt, estimate_tokens
"use strict";
const readline = require("readline");
const { compress, estimateTokens } = require("../src/compress.js");

const TOOLS = [
  {
    name: "compress_japanese_prompt",
    description: "Compress a Japanese prompt deterministically (keigo/filler/redundancy removal). Code blocks, URLs, emails and 「quotes」 are preserved. No network, no model call.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string" },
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

function send(obj) { process.stdout.write(JSON.stringify(obj) + "\n"); }

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  if (!msg || typeof msg.method !== "string") {
    send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
    return;
  }
  if (msg.id === undefined) return;
  const { id, method, params } = msg;
  if (method === "initialize") {
    send({ jsonrpc: "2.0", id, result: {
      protocolVersion: (params && params.protocolVersion) || "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "ja-token-trim", version: "0.1.0" },
    }});
  } else if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  } else if (method === "tools/call") {
    const name = params && params.name;
    const a = (params && params.arguments) || {};
    if (typeof a.text !== "string" ||
        (name === "compress_japanese_prompt" && a.level !== undefined &&
         !["light", "balanced", "max"].includes(a.level))) {
      send({ jsonrpc: "2.0", id, error: { code: -32602, message: "Expected string text and a valid level" } });
      return;
    }
    let text;
    if (name === "compress_japanese_prompt") {
      const out = compress(a.text, a.level || "balanced");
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
  } else if (id !== undefined && !String(method).startsWith("notifications/")) {
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
  }
});
