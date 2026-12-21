"use strict";
const { loadCounter } = require("../src/tokenizer");

async function meter(tokenizer, guard) {
  const count = await loadCounter(tokenizer);
  const measure = async (text, out, start) => {
    const before = await count(text);
    const candidate = text === out ? before : await count(out);
    const increased = candidate > before;
    const guarded = guard && increased;
    return { tokenizer, measured: true, before, after: guarded ? before : candidate,
      increased, guarded, candidate, ms: performance.now() - start };
  };
  return Object.assign(measure, { count });
}

function parseBudget(value, usage) {
  if (!/^[0-9]+$/.test(value) || !Number.isSafeInteger(+value) || +value < 1)
    usage("--budget requires a positive safe integer");
  return +value;
}

async function budgetPreview(text, options, measure, hint) {
  const count = measure?.count ?? require("../src/compress").estimateTokens;
  const steps = require("../src/crush").preview(text, options, hint);
  let step = steps.next();
  while (!step.done) step = steps.next(await count(step.value));
  return step.value;
}

function summary(r) {
  const saved = r.before - r.after;
  const pct = r.before ? (100 * saved / r.before).toFixed(1) + "%" : "n/a";
  const label = r.measured ? "measured " + r.tokenizer : "estimated";
  const warning = r.guarded ? " (guard kept original, candidate " + r.candidate + ")" :
    r.increased ? " (token increase)" : "";
  return `${label}: ${r.before} -> ${r.after} tokens, saved ${saved} (${pct}), ${r.ms.toFixed(2)} ms${warning}`;
}
module.exports = { meter, summary, parseBudget, budgetPreview };
