# API Discovery

## Selected API

- Endpoint: `https://www.reebok.com/search/suggest.json?q=<keyword>&resources[type]=product&resources[limit]=10`
- Method: GET
- Auth: None
- Pagination: The endpoint returns product JSON for keyword searches but caps results at about 10 products. For larger keyword runs, the actor supplements results by scanning `https://www.reebok.com/products.json?limit=250&page=<page>` and filtering products by keyword.
- Fields available: product id, title, handle, URL, vendor, product type, description, availability, prices, compare-at prices, tags, variants, SKUs, images, options, created date, published date, updated date.
- Field count: 30+ normalized output fields from product JSON and nested variant/image data.

## Supporting APIs

- Product detail: `https://www.reebok.com/products/<handle>.json`
- Store feed: `https://www.reebok.com/products.json?limit=250&page=<page>`
- Store feed fallback: `https://www.reebok.com/collections/all/products.json?limit=250&page=<page>`
- Product page fallback: `https://www.reebok.com/products/<handle>` (HTML with `application/ld+json` Product block)
- Collection feed: `https://www.reebok.com/collections/<handle>/products.json?limit=250&page=<page>`

## Request Flow

1. `search/suggest.json` — keyword product list, capped at 10 results. Single point of failure for keyword relevance: it is the only keyword source when the feeds are blocked.
2. `products/<handle>.json` — full product record for each suggested handle.
3. `products/<handle>` — used only when step 2 returns HTTP 403; parses the JSON-LD Product block (name, description, images, category, brand, offers with price, availability and SKU).
4. `products.json` — keyword fallback feed, filtered locally by title, handle, vendor, type, description and tags.
5. `collections/all/products.json` — same feed scan when step 4 returns HTTP 403.
6. `collections/<handle>/products.json` — collection URL input.

Each step is independent: a blocked step falls through to the next source, and records already pushed stay in the dataset.

## Header Profile Strategy

- Profiles, in order: `chrome`, `chrome136`, `firefox`, `okhttp`, `ios18`.
- A profile that answers HTTP 403 for a path group (`/products/*`, `/products/*.json`, `/products.json`, ...) is marked blocked for that path group only, so a profile blocked on product JSON is still used for search.
- The first profile that succeeds stays preferred for the rest of the run.
- HTTP 403 responses are counted, not logged per request; one summary line is written at the end of the run.

## Candidate Matrix

| Candidate | Header profile | Status/body | Fields | Pagination | Decision |
|---|---|---:|---:|---|---|
| Search suggest JSON | impit Chrome profile | JSON OK | 15+ product fields incl. price, image, tags, description when the `fields` option is omitted | No page cursor, capped at 10 | Selected for keyword relevance |
| Product detail JSON | impit Chrome profile | 200 locally, 403 on some run IP ranges | 30+ fields with variants and images | Single product | Selected, with JSON-LD fallback |
| Product page JSON-LD | impit Chrome profile | HTML 200 | Title, description, images, category, brand, offers (price, availability, SKU) | Single product | Fallback when detail JSON is blocked |
| Products JSON feed | impit Chrome profile | 200 locally, 403 on some run IP ranges | 30+ fields with variants and images | `page` + `limit` | Selected for large keyword fallback |
| All-products collection feed | impit Chrome profile | HTML 200 | 30+ fields | `page` + `limit` | Fallback when products feed is blocked |
| Collection products JSON | impit Chrome profile | JSON OK | 30+ fields with variants and images | `page` + `limit` | Selected for collection URLs |
| Search HTML URLs | Desktop HTTP | HTML OK | Product handles only after client-side rendering (5 in initial HTML) | HTML pagination | Rejected because it is not API-based and incomplete |
| URLScan full result API | URLScan public result | Login warning for older scan | Unknown | Unknown | Rejected because direct Reebok JSON endpoints were confirmed |

## Failure Log

| Date | Run evidence | Cause | Resolution |
|---|---|---|---|
| 2026-11-29 | Cloud run: 10x `Could not fetch product details ... HTTP 403`, 5x `Skipping keyword fallback page 1-5: HTTP 403`, run ended with 10 suggest-only products | Product JSON and products feed rejected for the run IP range; only `search/suggest.json` answered 200 | Profile rotation per path group, product page JSON-LD fallback, `collections/all` feed fallback, single summary log line instead of per-request warnings |
| 2026-11-29 | Local `impit` probe: `firefox135` returned 403 for detail/feed/HTML while `chrome`, `chrome136`, `firefox`, `okhttp` and `ios18` returned 200 | Profile-specific rejection | Confirms why the profile order starts with the profiles that passed |

## Notes

- The implementation stays HTTP-only and does not need Playwright.
- No browser DOM parsing is used except the `application/ld+json` block on a product page.
- No manual browser fingerprint headers are set; impit handles TLS and HTTP browser impersonation.
- Null, undefined, empty string, and empty collection values are removed before pushing dataset items.
- Deduplication key: `handle`, then `url`, then `product_id`, so a JSON-LD fallback record and a feed record for the same product collapse into one item.
