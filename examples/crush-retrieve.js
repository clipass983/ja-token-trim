"use strict";
const { crush, retrieve } = require("../src/crush.js");

const original = Array.from({ length: 30 }, (_, i) => `INFO step ${i + 1} complete`).join("\n") + "\n";
const preview = crush(original, { kind: "log" });
console.log("Preview:\n" + preview.text);
console.log("Original lines 10-12:\n" + retrieve(preview.id, { start: 10, end: 12 }));
