# Adding a chat site

A site is two small files and five one-line registrations. Sync scheduling, incremental updates, rate-limit
back-off, failure reporting, jump-to-sentence, "continue here" and the UI are shared; a new site gets them
without writing any of it.

## 1. Find the two requests

Sign in to the site, open DevTools → Network → Fetch/XHR.

- Scroll the chat list in the sidebar: the request that returns ids, titles and update times is your `list()`.
- Open a chat: the request that returns its messages is your `fetch(id)`.

Note how the page authenticates them (a cookie is sent automatically; a bearer token usually sits in
`localStorage`) and how the list pages (offset, cursor, page token).

## 2. Write the parser

Copy [`templates/siteParser.ts`](../templates/siteParser.ts) to `src/core/parsers/<site>.ts`.

- Keep only what the user typed and what the assistant answered.
- If an edited message leaves several branches, follow the current one (`deepseek.ts` and `chatgpt.ts` show how).
- `url` must contain the conversation id.

Add a test to `test/parsers.test.ts` with a small hand-written sample. Do not paste real conversations.

## 3. Write the adapter

Copy [`templates/siteAdapter.ts`](../templates/siteAdapter.ts) to `src/extension/content/<site>Adapter.ts`,
and add the entry file `src/extension/content/<site>.ts`:

```ts
import { installHandoff } from "./handoff.ts";
import { installJump } from "./jump.ts";
import { exampleAdapter } from "./exampleAdapter.ts";
import { install } from "./sync.ts";

if (install(exampleAdapter)) {
  installJump("example");
  installHandoff("example");
}
```

## 4. Register it

| File | What to add |
|---|---|
| `src/core/types.ts` | the name in `Source`, `SOURCES` and `SOURCE_LABEL` |
| `src/extension/messages.ts` | a row in `SITE` (match pattern and home page) |
| `src/extension/manifest.json` | the host permission and a `content_scripts` entry |
| `build.mjs` | the entry file in the content-script build |
| `src/extension/ui/search.css` | a colour: `--<site>` (light and dark) and the `[data-source="<site>"]` rule |

For "continue here", add a row to `HANDOFF_TARGETS` in `src/core/handoff.ts`. If the site's message box is not
found by the selectors in `src/extension/content/handoff.ts`, add its selector there.

## 5. Check it on your own account

```bash
npm test
```

```bash
npm run build
```

Load `dist/extension`, open the site, and look at Library → Sources: the row shows the last sync or the reason
it failed. In the pull request, say what you checked, as counts: how many conversations were listed, how many
read, whether jump and "continue here" worked. No conversation text.

## Things that bite

- **List and detail disagree on the update time.** The runner keeps the later one; you do not need to handle it.
- **A page token that never ends.** Stop when a page brings no new ids.
- **Virtualised pages.** If the page only keeps visible messages in the document, jump-to-sentence walks the
  conversation by itself; nothing to do.
- **Two addresses for one product** (Kimi). Put both in `SITE.match`; the runner remembers which one was synced.
