# Contributing

Use Node.js 18 or newer. From a checkout, run `npm install --ignore-scripts`, `npm run test:types` and `npm test`. The core must work offline with no runtime dependencies.

## Reproduce the change

- For a meaning change, include the smallest anonymized Japanese input, level, preset and wording that must survive. Add a regression case to the must-keep suite. Preserve existing cases.
- For command previews, include the command, tool version, plain output and required diagnostics. Test both matching and unrelated input in `test/formatters.test.js`. Run `npm run benchmark:formatters` and check retention as well as size.
- For API changes, check CommonJS, ESM and TypeScript, including the entry points in `package.json`. Use `npm pack --dry-run` to inspect the distribution.

## Report results

Compare the same fixtures and options before and after. Use `node benchmark/japanese.js` for Japanese text and `npm run benchmark:expanded` for tool output and session checks. Optional measured counts require `npm install --no-save js-tiktoken@1.0.21`. Label synthetic fixtures, estimates and measured encodings separately.

Keep [English](README.md) and [Japanese](README.ja.md) examples in sync. Add user-visible changes to Unreleased in [the changelog](CHANGELOG.md). Remove private files, paths, credentials and customer data from examples and reports.

## Fork to tests

Fork [clipass983/ja-token-trim](https://github.com/clipass983/ja-token-trim) on GitHub, then clone your fork and run the checks from its root:

```sh
git clone https://github.com/YOUR_USERNAME/ja-token-trim.git
cd ja-token-trim
npm install --ignore-scripts
npm test
npm run test:types
```

Replace `YOUR_USERNAME` with your GitHub username. Keep changes on a branch of your fork and open a pull request against `clipass983/ja-token-trim`'s `main` branch.

## Where changes belong

For a new command-output formatter, add detection/formatting in `src/formatters.js`, matching and unrelated-output cases in `test/formatters.test.js`, and a same-input retention and size comparison in `benchmark/formatters.js`. For Japanese wording that must survive compression, add the smallest anonymized regression input and expected surviving text to `test/must-keep.test.js`; do not remove existing cases.

In the PR description, explain the motivation and each change, include a minimal before/after example when behavior changes, list the checks run (including `npm test` and `npm run test:types`), and report relevant benchmark retention and size results or what remains unverified. Note any documentation, packaging, or compatibility implications and anything deliberately left out.
