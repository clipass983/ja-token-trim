# Contributing

Use Node.js 18 or newer. From a checkout, run `npm install --ignore-scripts`, `npm run test:types` and `npm test`. The core must work offline with no runtime dependencies.

## Reproduce the change

- For a meaning change, include the smallest anonymized Japanese input, level, preset and wording that must survive. Add a regression case to the must-keep suite. Preserve existing cases.
- For command previews, include the command, tool version, plain output and required diagnostics. Test both matching and unrelated input in `test/formatters.test.js`. Run `npm run benchmark:formatters` and check retention as well as size.
- For API changes, check CommonJS, ESM and TypeScript, including the entry points in `package.json`. Use `npm pack --dry-run` to inspect the distribution.

## Report results

Compare the same fixtures and options before and after. Use `node benchmark/japanese.js` for Japanese text and `npm run benchmark:expanded` for tool output and session checks. Optional measured counts require `npm install --no-save js-tiktoken@1.0.21`. Label synthetic fixtures, estimates and measured encodings separately.

Keep [English](README.md) and [Japanese](README.ja.md) examples in sync. Add user-visible changes to Unreleased in [the changelog](CHANGELOG.md). Remove private files, paths, credentials and customer data from examples and reports.
