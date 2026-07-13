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
- Collection feed: `https://www.reebok.com/collections/<handle>/products.json?limit=250&page=<page>`

## Candidate Matrix

| Candidate | Header profile | Status/body | Fields | Pagination | Decision |
|---|---|---:|---:|---|---|
| Search suggest JSON | impit Chrome profile | JSON OK | 15+ product fields | No page cursor, capped around 10 | Selected for keyword relevance |
| Product detail JSON | impit Chrome profile | JSON OK | 30+ fields with variants and images | Single product | Selected for product URL enrichment |
| Products JSON feed | impit Chrome profile | JSON OK | 30+ fields with variants and images | `page` + `limit` | Selected for large keyword fallback |
| Collection products JSON | impit Chrome profile | JSON OK | 30+ fields with variants and images | `page` + `limit` | Selected for collection URLs |
| Search HTML URLs | Desktop HTTP | HTML OK | Not used | HTML pagination | Rejected because extraction should be API-based |
| URLScan full result API | URLScan public result | Login warning for older scan | Unknown | Unknown | Rejected because direct Reebok JSON endpoints were confirmed |

## Notes

- The implementation stays HTTP-only and does not need Playwright.
- No browser DOM parsing is used.
- No manual browser fingerprint headers are set; impit handles TLS and HTTP browser impersonation.
- Null, undefined, empty string, and empty collection values are removed before pushing dataset items.
