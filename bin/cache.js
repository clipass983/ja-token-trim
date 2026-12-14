"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const limit = 50 * 1024 * 1024;
const ttl = 86400000;

// Use an existing, dedicated directory. Never follow links or overwrite files.
function diskCache(directory, id, original) {
  if (!directory || !/^[a-f0-9]{16}$/.test(id)) throw new Error("Expected cache directory and 16-digit hex id");
  const dir = path.resolve(directory);
  if (fs.realpathSync(dir) !== dir) throw new Error("Cache directory must not contain symbolic links");
  const file = path.join(dir, "jtt-" + id + ".utf16");
  const lock = path.join(dir, ".jtt-lock");
  fs.mkdirSync(lock, {mode:0o700});
  try {
    const entries = [];
    let size = 0;
    const cutoff = Date.now() - ttl;
    for (const name of fs.readdirSync(dir)) {
      if (!/^jtt-[a-f0-9]{16}\.utf16$/.test(name)) continue;
      const target = path.join(dir,name);
      const stat = fs.lstatSync(target);
      if (!stat.isFile() || stat.nlink !== 1) throw new Error("Unsafe cache entry");
      if (stat.mtimeMs <= cutoff) fs.unlinkSync(target);
      else {
        size += stat.size;
        entries.push({target, ...stat});
      }
    }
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
    fs.rmdirSync(lock);
  }
}
module.exports = diskCache;
