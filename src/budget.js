"use strict";

const must = /\b(?:must|required|shall|never|cannot|cause[d]?|expected|received|assertion|denied|forbidden|do not)\b|必須|必ず|禁止|厳守|不可|原因|必要|しないこと|してはいけ|なければなら/i;
const noise = /^\s*(?:[✓✔]|ok\b|pass(?:ed)?\b)|\b(?:progress|success(?:ful(?:ly)?)?|passing|passed|waiting|completed|done)\b|\d%|成功|進捗|完了/i;
const file = /^(?:diff --git |@@|[+-]|\s*(?:modified|deleted|renamed):)|\bline\s+\d+|\d+行目|(?:^|[\s("'/:])[\w.-]+\.[a-z]\w{0,10}(?=$|[\s:(),"'#])/i;

function rank(lines, issue) {
  const seen = new Set(), groups = [[], [], [], [], [], []];
  const ranks = lines.map(line => {
    const key = line.trim();
    const duplicate = seen.has(key);
    seen.add(key);
    const critical = issue(line.replace(/warn(?:ing)?|警告/gi, "")) || must.test(line);
    if (duplicate) return critical ? 5 : 4;
    if (critical) return 0;
    if (!key || (noise.test(line) && !issue(line))) return 4;
    if (file.test(line)) return 1;
    return issue(line) ? 2 : 3;
  });
  ranks.forEach((r, i) => {
    if (r === 3 && (ranks[i-1] <= 1 || ranks[i+1] <= 1)) r = 2;
    groups[r].push(i);
  });
  return groups;
}

// Yield strings to the synchronous estimator or asynchronous CLI tokenizer.
module.exports = function* select(text, lines, issue, budget, max, hint) {
  const cap = Math.min(text.length, max ?? Infinity);
  if (text.length <= cap && (yield text) <= budget) return text;
  const groups = rank(lines, issue);
  const omitted = groups.map(g => g.length);
  const labels = ["error/must", "file/change", "warning/context", "text", "noise", "duplicate error/must"];
  function marker(short, final = false) {
    const counts = omitted.map((n,i) => !n ? "" : short ? "EFWTDR"[i]+n : n+" "+labels[i]).filter(Boolean);
    const important = omitted[0] || omitted[1] || omitted[2] || omitted[5];
    const label = final && important ? "overflow: omitted" : "omitted";
    return "["+label+" "+counts.join(" ")+ " "+hint+"]";
  }
  let short = false, mark = marker(false);
  if (mark.length > cap * 0.6 || (yield mark) > budget * 0.6) {
    short = true;
    mark = marker(true);
  }
  function tooSmall() {
    const message = "budget or character limit too small for " + marker(short, true);
    return Object.assign(new RangeError(message), {code:"BUDGET_TOO_SMALL"});
  }
  let remaining = budget, chars = cap;
  const kept = [];
  for (const [r, group] of groups.entries()) {
    // Dropping a category or digit can pay for the last row itself.
    let reserve, tokens;
    for (const i of group) {
      const row = lines[i] + "\n";
      if (row.length > chars) continue;
      if (reserve === undefined) {
        omitted[r]--;
        reserve = marker(short);
        omitted[r]++;
        tokens = yield reserve;
      }
      if (row.length + reserve.length > chars) continue;
      const cost = yield row;
      if (cost + tokens > remaining) continue;
      kept.push([i,r]);
      omitted[r]--;
      reserve = undefined;
      chars -= row.length;
      remaining -= cost;
    }
  }
  // Token boundaries and rounding can change at joins. Recount the whole
  // preview and remove lower priorities in batches if necessary.
  for (;;) {
    const rows = kept.map(([i]) => i).sort((a,b) => a-b).map(i => lines[i]);
    const out = [...rows, marker(short, true)].join("\n");
    if (out.length <= cap && (yield out) <= budget) return out;
    if (!kept.length && !short) {
      short = true;
      continue;
    }
    if (!kept.length) throw tooSmall();
    for (const [,r] of kept.splice(Math.floor(kept.length * 0.95))) omitted[r]++;
  }
};
