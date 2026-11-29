# Reebok Products Scraper

Extract product data from Reebok.com search pages, product pages, and collection pages. Collect prices, availability, descriptions, variants, images, tags, and product URLs for catalog research, price monitoring, and ecommerce analysis.

## Features

- **Search products by URL or keyword** - Use a Reebok search URL such as `q=shirt`, a direct product URL, a collection URL, or a plain keyword.
- **Collect product details** - Gather names, product types, descriptions, prices, images, tags, variants, SKUs, and availability.
- **Handle pagination** - Scan product feed pages for larger collection and keyword runs.
- **Clean dataset output** - Empty and always-null values are removed from saved records.
- **Ready for exports** - Use the dataset in JSON, CSV, Excel, XML, or connected Apify integrations.

---

## Use Cases

### Product Research
Build product lists for Reebok footwear, apparel, and accessories. Compare product types, tags, colors, sizes, and availability before planning assortments.

### Price Monitoring
Track current prices and compare-at prices across search terms or collections. Use repeated runs to watch sale changes and product availability.

### Ecommerce Analysis
Collect structured catalog data for dashboards, reports, and merchandising reviews. Variant and image data help teams inspect product coverage in detail.

### Competitor Tracking
Monitor Reebok.com product pages and collections to understand launches, markdowns, and category movement.

---

## Input Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `startUrl` | String | No | Reebok search URL with `q=shirt` | Reebok search, product, or collection URL. |
| `keyword` | String | No | - | Keyword search. When supplied, it takes precedence and `startUrl` is ignored. |
| `results_wanted` | Integer | No | `20` | Maximum number of products to collect. |
| `max_pages` | Integer | No | `5` | Maximum product feed pages to scan. |
| `proxyConfiguration` | Object | No | Apify Proxy off | Proxy settings for the run. |

---

## Output Data

Each dataset item can contain:

| Field | Type | Description |
|-------|------|-------------|
| `product_id` | Integer | Reebok product identifier. |
| `title` | String | Product title. |
| `handle` | String | Product URL handle. |
| `url` | String | Product page URL. |
| `vendor` | String | Product vendor. |
| `product_type` | String | Product category or type. |
| `description_text` | String | Plain text product description. |
| `available` | Boolean | Product availability status. |
| `price` | Number | Lowest current price. |
| `compare_at_price_min` | Number | Lowest compare-at price when available. |
| `image_url` | String | Primary product image. |
| `tags` | Array | Product tags. |
| `variants` | Array | Variant details including SKUs, sizes, colors, and prices. |
| `images` | Array | Product image records. |
| `published_at` | String | Product publish date when available. |

---

## Usage Examples

### Search URL

```json
{
  "startUrl": "https://www.reebok.com/pages/search-results?q=shirt&current=3",
  "results_wanted": 20,
  "max_pages": 5
}
```

### Keyword Search

```json
{
  "keyword": "running shoes",
  "results_wanted": 30,
  "max_pages": 6
}
```

### Collection URL

```json
{
  "startUrl": "https://www.reebok.com/collections/shoes",
  "results_wanted": 100,
  "max_pages": 4
}
```

---

## Sample Output

```json
{
  "product_id": 9959857455408,
  "title": "Men's Identity Small Logo T-Shirt",
  "handle": "reebok-mens-qt-identity-small-logo-t-shirt-white-166149",
  "url": "https://www.reebok.com/products/reebok-mens-qt-identity-small-logo-t-shirt-white-166149",
  "vendor": "Reebok",
  "product_type": "T-Shirts",
  "available": true,
  "price": 19.97,
  "compare_at_price_min": 25,
  "currency": "USD",
  "image_url": "https://cdn.shopify.com/s/files/1/0862/7834/0912/files/100268202_F_Model_eCom.jpg",
  "variant_count": 6,
  "skus": ["100268202-S", "100268202-M"]
}
```

---

## Tips for Best Results

### Use Specific Inputs
- Use direct product URLs for one item.
- Use collection URLs for broad category collection.
- Use concise keywords such as `shirt`, `running shoes`, or `club c`.

### Set Practical Limits
- Start with `20` results for testing.
- Increase `results_wanted` for larger exports.
- Raise `max_pages` when a keyword needs broader matching.

### Proxy Configuration

```json
{
  "proxyConfiguration": {
    "useApifyProxy": true,
    "apifyProxyGroups": ["RESIDENTIAL"]
  }
}
```

### Blocked Requests

Reebok sometimes rejects product JSON and product feed requests with `HTTP 403`, depending on the run IP range. The actor then:

- retries the request with other browser fingerprints (Chrome, Firefox, OkHttp, iOS) and keeps using the fingerprint that works;
- reads the product page instead, which still carries structured product data (title, description, images, price, availability, variants);
- falls back to search result data for products whose details stay blocked;
- logs one summary line per run instead of an error per product.

If most of a run is blocked, enable Apify Proxy with the `RESIDENTIAL` group for a different IP range.

---

## Integrations

Connect your data with:

- **Google Sheets** - Review products in spreadsheets.
- **Airtable** - Build a searchable product catalog.
- **Slack** - Send run notifications.
- **Webhooks** - Push results to your own systems.
- **Make** - Automate ecommerce workflows.
- **Zapier** - Trigger actions from new datasets.

### Export Formats

- **JSON** - For apps and data pipelines.
- **CSV** - For spreadsheet analysis.
- **Excel** - For business reporting.
- **XML** - For system imports.

---

## Frequently Asked Questions

### Can I scrape a Reebok search URL?
Yes. Paste a Reebok search URL with a `q` parameter, and the actor will collect products for that search.

### Can I use only a keyword?
Yes. When `keyword` is supplied it takes precedence over `startUrl`.

### Can I scrape collection pages?
Yes. Collection URLs such as `/collections/shoes` are supported and can return many products through pagination.

### Why do some fields not appear in every item?
Only values provided by Reebok.com are saved, and empty fields are removed from each record.

### How many products can I collect?
You can set `results_wanted` to the number you need. Larger runs should use a reasonable `max_pages` value.

---

## Support

For issues or feature requests, contact support through the Apify Console.

### Resources

- [Apify Documentation](https://docs.apify.com/)
- [API Reference](https://docs.apify.com/api/v2)
- [Scheduling Runs](https://docs.apify.com/schedules)

---

## Legal Notice

This actor is designed for legitimate data collection purposes. Users are responsible for ensuring compliance with website terms of service and applicable laws. Use data responsibly and respect rate limits.
