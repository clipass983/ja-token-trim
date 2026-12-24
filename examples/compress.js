"use strict";
const { compress } = require("../src/compress.js");

const input = "ご確認ください。";
console.log("Input:", input);
console.log("Balanced:", compress(input));
console.log("Light:", compress(input, "light"));
