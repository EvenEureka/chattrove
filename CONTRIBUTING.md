# Contributing to ChatTrove

Thanks for helping. The most useful contributions, in order:

1. **A site broke.** These sites change their internals without notice. If the toolbar icon shows a red mark,
   open an issue with the site, the reason shown in Library → Sources, and the date. A fix is usually a few lines
   in one adapter.
2. **A new site.** [docs/ADDING_A_SITE.md](docs/ADDING_A_SITE.md) is the step-by-step guide; a site is about a
   hundred lines. Wanted: Yuanbao, MiniMax, Doubao, Qwen, Zhipu, Grok, Perplexity, Mistral, Copilot.
3. **Anything on the roadmap** in the README.

## Setup

Node 22.18 or newer.

```bash
npm install
```

```bash
npm test
```

```bash
npm run e2e
```

`npm run e2e` loads the built extension in headless Chromium (Playwright's Chromium, or set `CHROME_PATH`).

## Ground rules

- **Privacy is the product.** No network request to anywhere except the chat sites themselves, the user's own
  `127.0.0.1`, and the one-time model download. No analytics. A pull request that adds a third-party request
  will not be merged.
- **Never commit real conversations**, tokens or cookies: not in tests, not in screenshots, not in issues.
  Write small made-up samples.
- **Say what you verified.** "Listed 212, read 212, jump worked on 5 of 5" is a good pull-request description.
- **Parsers are pure functions with tests.** Site adapters stay thin: two functions, `list()` and `fetch(id)`.
- Code style: TypeScript that Node runs directly (no enums, no parameter properties), comments that say why.

## Releasing (maintainers)

Bump `version` in `package.json`, add the changelog entry, commit, then tag `vX.Y.Z` and push the tag. The
release workflow builds the extension zip and the command-line file and publishes them as a GitHub Release.
