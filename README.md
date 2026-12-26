# OpinionLabeler

A labeling service for Bluesky that marks posts linking to an op-ed or other opinion article from a news organization, so nobody mistakes it for news reporting.

**This version runs in test mode.** It reads the live feed and records which posts it would label and why. It cannot publish labels and needs no Bluesky account.

## Run it

Needs Node.js 22.18 or newer.

```
npm ci
npm start                          # read the feed until stopped with Ctrl-C
npm run report                     # links and results per outlet
npm run -s sample -- opinion 200 > review.csv   # random articles to check by hand
npm run -s check -- https://www.wsj.com/opinion/example "Optional headline"
```

`report` and `sample` can run while the labeler is running. Settings are environment variables: `DATABASE_PATH` (default `data/labeler.db`), `JETSTREAM_URL` and `USER_AGENT` (sent to link shorteners).

## How it decides

1. Take the links from the post's card and text, and remove tracking codes.
2. Match the address, then the card's headline, against [rules/opinion-rules.json](rules/opinion-rules.json).
3. If it is a short link such as nyti.ms, ask the shortener where it leads and match that address. Article pages are never opened.

| Result | Meaning |
| --- | --- |
| `opinion` | Would be labeled. |
| `analysis` | Marked as analysis or a column by the outlet. Kept separate and not labeled. |
| `unclear` | From an outlet listed under `grey_area` in the rules. Not labeled. |
| `near_miss` | No rule matched, but the address or headline says "opinion", "editorial" or similar. Not labeled; useful for finding missing rules. |

Links to Time and the Financial Times are counted but never matched, because their addresses do not show the section.

When a post is deleted, its result is deleted too. Post text is never stored.

## Keep it running

[deploy/opinion-labeler.service](deploy/opinion-labeler.service) is a systemd unit that starts the app at boot and restarts it after a crash. It expects the code in `/opt/opinion-labeler` and Node.js at `/usr/bin/node`. After a restart the app continues from its saved position. If it was off for longer than the feed's history, it logs that and starts from the present.

## Develop

`npm test` and `npm run typecheck`. Node.js runs the TypeScript directly, so there is no build step.
