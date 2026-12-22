import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { compress, compressWithDiff, estimateTokens, countTokens } from "ja-token-trim";
import { crush, retrieve } from "ja-token-trim/crush";

const require = createRequire(import.meta.url);
const pkg = require("../package.json");
const mcpBin = pkg.name + "-mcp";
assert.equal(pkg.bin[mcpBin], "mcp/server.js");
assert.equal(pkg.bin.jtt, "bin/cli.js");
assert.equal(pkg.bin[pkg.name], pkg.bin.jtt);
const preview = String.raw`jtt run --capture --stats -- node -e "require('fs').writeSync(1,'INFO ready\n'.repeat(10)+'\n')"`;
const demo = require("./run-script")("../bin/cli", "", "run", "--capture", "--stats", "--",
  process.execPath, "-e", preview.split('"')[1]);
assert.equal(demo.status, 0);
assert.equal(demo.stdout, "INFO ready\n[... 9 repeats omitted]\n\n");
assert.match(demo.stderr, /bytes stdout 111 -> 36 stderr 0 -> 0/);
for (const file of ["README.md", "README.ja.md"]) {
  const doc = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  for (const example of [`npm install -g ${pkg.name}`, `npx -y --package=${pkg.name} jtt --help`,
    "jtt --audit AGENTS.md", "jtt --preset coding --diff AGENTS.md", preview, "111 → 36"])
    assert(doc.includes(example), file + ": " + example);
  assert(doc.includes(`npx -y --package=${pkg.name} ${mcpBin}`), file);
  assert(!doc.includes(`npx -y ${mcpBin}`), file);
}
for (const [path, named] of [
  [".", { compress, compressWithDiff, estimateTokens, countTokens }],
  ["./crush", { crush, retrieve }],
]) {
  const specifier = pkg.name + path.slice(1);
  const api = require(specifier);
  const esm = await import(specifier);
  assert.equal(esm.default, api);
  assert.deepEqual(named, api);
  const declarations = readFileSync(new URL("../" + pkg.exports[path].types, import.meta.url), "utf8");
  const functions = Array.from(declarations.matchAll(/export declare function (\w+)/g), m => m[1]);
  assert.deepEqual(functions.sort(), Object.keys(api).sort());
  for (const fn of Object.values(api)) assert.equal(typeof fn, "function");
}
assert.equal(require("ja-token-trim/src/compress").compress, compress);
assert.throws(() => require("ja-token-trim/bin/cache.js"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
const original = "one\ntwo";
const { id } = crush(original);
assert.equal(require("ja-token-trim/crush").retrieve(id, { start: 2, end: 2 }), "two");
console.log("Package exports, shared cache and declaration names passed");
await import("./adversarial.mjs");
