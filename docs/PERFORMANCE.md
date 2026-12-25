# Speed

Targets (PRD section 10): Lighthouse mobile 90+ for performance and 95+ for the rest on `/`, `/b/juniper-row` and `/b/stonecrop`; LCP under 2.5 s; under 120 KB of scripts on booking pages.

## Rough numbers, 24 Dec 2026

They were measured on a small, busy machine, so the performance scores come out low and move by ten points or more between runs. The other three scores don't depend on speed. **The real performance score still has to be measured on a normal computer.**

| Page | Performance (rough) | Accessibility | Best practices | SEO | LCP | Blocking time | Layout shift |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | 88 | 100 | 100 | 100 | 3.4 s | 230 ms | 0 |
| `/b/juniper-row` | 76 | 100 | 100 | 100 | 3.5 s | 590 ms | 0 |
| `/b/stonecrop` | 82 | 100 | 100 | 100 | 3.0 s | 510 ms | 0 |

Weights, which are the same everywhere (compressed, phone at 390 px):

| Page | Scripts | Styles | Fonts | Pictures | Largest element |
| --- | --- | --- | --- | --- | --- |
| `/` | 162 KB | 12 KB | 156 KB | 79 KB | the heading |
| `/b/juniper-row` | 163 KB | 12 KB | 156 KB | 43 KB | the cover photo, preloaded |
| `/b/stonecrop` | 163 KB | 12 KB | 156 KB | none | the first paragraph |
| Choose a time | 163 KB | 12 KB | 156 KB | none | text |

**The script target isn't met, and 163 KB is accepted instead of 120 KB.** The reason: about 130 KB of it is React and Next.js themselves (four files, judged by what is in them), so 120 KB can't be reached without leaving the framework. The rest, about 33 KB, is this app's own: the date and time picker, the forms and their messages. Cutting it to nothing would still miss the target. The other limits stay as they are, and new scripts on booking pages still need a reason.

The cover is 92 KB at 1440 px (limit 180 KB).

## Real runs, on a Mac

In the project folder, with Docker running and nothing else heavy open:

```bash
pnpm install --frozen-lockfile
pnpm db:up                                   # the local database and its passwords
pnpm with-owner-db pnpm db:migrate
pnpm with-owner-db pnpm seed                 # today's date
DEMO_MODE=true pnpm with-db pnpm build
DEMO_MODE=true pnpm with-db pnpm start -p 3200
```

In a second window, three runs of each page; take the middle one:

```bash
for page in / /b/juniper-row /b/stonecrop; do
  for run in 1 2 3; do
    npx --yes lighthouse@12 "http://localhost:3200$page" --quiet \
      --chrome-flags="--headless=new" --output=json --output-path=stdout |
      node -e 'const r=JSON.parse(require("fs").readFileSync(0));console.log(process.argv[1],Object.values(r.categories).map(c=>c.id+" "+Math.round(c.score*100)).join(", "),"LCP",r.audits["largest-contentful-paint"].displayValue)' "$page"
  done
done
```

Lighthouse is fetched for the run and isn't added to the project. After the deploy, run the same three pages against the live address: that is the number to quote.
