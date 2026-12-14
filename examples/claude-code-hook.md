# Claude Code / agent instruction files

Audit how much of your Japanese `CLAUDE.md` / `AGENTS.md` / `SKILL.md` is padding:

```bash
npx ja-token-trim --audit CLAUDE.md AGENTS.md
# CLAUDE.md: ~1200 -> ~950 tokens (-20.8%, ...)
```

Compress a copy and diff before adopting:

```bash
npx ja-token-trim --level light CLAUDE.md > CLAUDE.trim.md
diff CLAUDE.md CLAUDE.trim.md
```

Use `light` for instruction files: it removes cushion phrases and polite
request forms but keeps particles and sentence structure intact. Reserve
`max` for throwaway prompts, not for instructions you re-read.
