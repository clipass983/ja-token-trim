"use strict";
const path = require("node:path");
const encodings = new Map();

async function loadCounter(tokenizer) {
  let count = tokenizer;
  if (["o200k_base", "cl100k_base"].includes(tokenizer)) {
    if (!encodings.has(tokenizer)) {
      let entry;
      try {
        entry = require.resolve("js-tiktoken");
      } catch {
        throw new Error("Optional tokenizer missing. Install with npm install js-tiktoken alongside ja-token-trim");
      }
      encodings.set(tokenizer, require(entry).getEncoding(tokenizer));
    }
    const encoding = encodings.get(tokenizer);
    // Special-token spellings in prompts are ordinary text.
    count = text => encoding.encode(text, [], []).length;
  } else if (typeof tokenizer === "string" && (path.isAbsolute(tokenizer) || /^\.\.?[\\/]/.test(tokenizer))) {
    const mod = await import(require("node:url").pathToFileURL(path.resolve(tokenizer)).href);
    count = mod.countTokens ?? mod.default;
  }
  if (typeof count !== "function")
    throw new TypeError("Expected tokenizer o200k_base, cl100k_base, a counting function or ./module.js");
  return async text => {
    const n = await count(text);
    if (!Number.isSafeInteger(n) || n < 0) throw new TypeError("Tokenizer must return a nonnegative safe integer");
    return n;
  };
}

async function countTokens(text, { tokenizer } = {}) {
  return (await loadCounter(tokenizer))(text);
}

module.exports = { countTokens, loadCounter };
