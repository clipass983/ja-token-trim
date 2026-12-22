"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const limit = 50 * 1024 * 1024;
const ttl = 86400000;

// A nonempty lock cannot be removed by another recovery attempt.
// Allow a grace period for empty legacy locks and interrupted setup.
function acquire(lock) {
  const owner = path.join(lock, String(process.pid));
  try {
    fs.mkdirSync(lock, {mode:0o700});
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const stat = fs.lstatSync(lock);
    if (!stat.isDirectory() || Date.now() - stat.mtimeMs < 60000) throw error;
    const names = fs.readdirSync(lock);
    if (names.length) {
      if (names.length !== 1 || !/^[1-9]\d{0,9}$/.test(names[0])) throw error;
      try {
        process.kill(Number(names[0]), 0);
        throw error;
      } catch (probe) {
        if (probe.code !== "ESRCH") throw probe;
      }
      fs.unlinkSync(path.join(lock, names[0]));
    }
    fs.rmdirSync(lock);
    fs.mkdirSync(lock, {mode:0o700});
  }
  fs.writeFileSync(owner, "", {flag:"wx", mode:0o600});
  // A competing stale-lock recovery may have replaced the empty
  // directory between mkdir and the owner write. Only proceed alone.
  if (fs.readdirSync(lock).length !== 1) {
    fs.unlinkSync(owner);
    throw new Error("Cache directory is busy");
  }
  return owner;
}

// Use an existing, dedicated directory. Never follow links or overwrite files.
function access(directory, id, original, clear) {
  if (!directory || (!clear && !/^[a-f0-9]{16}$/.test(id))) throw new Error("Expected cache directory and 16-digit hex id");
  // Canonicalize so symlinked parents (macOS /tmp, Windows short names)
  // work; entry-level link checks below still reject unsafe entries.
  const dir = fs.realpathSync(path.resolve(directory));
  const file = path.join(dir, "jtt-" + id + ".utf16");
  const lock = path.join(dir, ".jtt-lock");
  const owner = acquire(lock);
  try {
    const entries = [];
    let size = 0;
    const cutoff = Date.now() - ttl;
    for (const name of fs.readdirSync(dir)) {
      if (!/^jtt-[a-f0-9]{16}\.utf16$/.test(name)) continue;
      const target = path.join(dir,name);
      const stat = fs.lstatSync(target);
      if (!stat.isFile() || stat.nlink !== 1) throw new Error("Unsafe cache entry");
      if (clear || stat.mtimeMs <= cutoff) fs.unlinkSync(target);
      else {
        size += stat.size;
        entries.push({target, ...stat});
      }
    }
    if (clear) return;
    if (entries.some(e => e.target === file)) {
      if (fs.statSync(file).size > limit) throw new Error("Oversized cache entry");
      const data = fs.readFileSync(file, {flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW});
      const text = data.toString("utf16le");
      if (data.length % 2 || createHash("sha256").update(data).digest("hex").slice(0,16) !== id ||
          (original !== undefined && original !== text)) throw new Error("Invalid cache contents");
      return text;
    }
    if (original === undefined) throw new Error("Unknown, expired or evicted id");
    size += original.length * 2;
    if (original.length * 2 > limit) throw new Error("Oversized cache entry");
    entries.sort((a,b) => b.mtimeMs - a.mtimeMs);
    while (entries.length >= 200 || size > limit) {
      const oldest = entries.pop();
      fs.unlinkSync(oldest.target);
      size -= oldest.size;
    }
    fs.writeFileSync(file, original, {encoding:"utf16le", flag:"wx", mode:0o600});
  } finally {
    fs.unlinkSync(owner);
    fs.rmdirSync(lock);
  }
}
module.exports = (directory, id, original) => access(directory, id, original, false);
module.exports.clear = directory => access(directory, undefined, undefined, true);
