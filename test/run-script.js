"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
// Use file descriptors for stdio so the tests also run without socket pairs.
function execute(encoding, script, input, ...args) {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "ja-token-trim-"));
  const files = ["stdin", "stdout", "stderr"].map(name => path.join(dir, name));
  const stdio = [];
  try {
    fs.writeFileSync(files[0], input);
    for (const file of files) stdio.push(fs.openSync(file, stdio.length ? "w" : "r"));
    const result = spawnSync(process.execPath, [require.resolve(script), ...args], { stdio, timeout:10000 });
    assert.ifError(result.error);
    return { status:result.status, signal:result.signal, stdout:fs.readFileSync(files[1], encoding), stderr:fs.readFileSync(files[2], encoding) };
  } finally {
    stdio.forEach(fd => fs.closeSync(fd));
    fs.rmSync(dir, { recursive:true });
  }
}
module.exports = (...args) => {
  const { status, stdout, stderr } = execute("utf8", ...args);
  return { status, stdout, stderr };
};
module.exports.bytes = execute.bind(null, null);
