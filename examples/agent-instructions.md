Paste this into `AGENTS.md` or `CLAUDE.md` if you want the agent to preview large outputs.

```markdown
Use jtt for noninteractive previews of tests, diffs and searches when installed.
For large command outputs use `jtt run --capture -- git diff` (substitute the command).
If jtt is absent, use ordinary commands.
Keep exact output for patches, pipelines, interactive tools and decisions requiring all hits.
Check the original lines before editing. For costly or stateful runs, save the original output first.
```
