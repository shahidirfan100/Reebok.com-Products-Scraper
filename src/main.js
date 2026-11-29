import { Actor, log } from 'apify';
import { Impit } from 'impit';

const BASE_URL = 'https://www.reebok.com';
const PAGE_SIZE = 250;
const REQUEST_TIMEOUT_MS = 30000;
const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);
// Tried in order on HTTP 403. The first profile that works stays preferred for the rest of the run.
const BROWSER_PROFILES = ['chrome', 'chrome136', 'firefox', 'okhttp', 'ios18'];

await Actor.init();

function toPositiveInteger(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
}

function normalizeUrl(value) {
    if (!value) return null;
    let normalized = String(value)
        .trim()
        .replace(/^<|>$/g, '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '');

    if (!normalized) return null;
    if (/^www\.reebok\.com\//i.test(normalized) || /^reebok\.com\//i.test(normalized)) {
        normalized = `https://${normalized}`;
    }

    try {
        const url = new URL(normalized, BASE_URL);
        if (!/(\.|^)reebok\.com$/i.test(url.hostname)) {
            log.warning('Skipping non-Reebok URL input.');
            return null;
        }
        url.hash = '';
        return url.href;
    } catch {
        log.warning('Skipping malformed URL input.');
        return null;
    }
}

function stripHtml(value) {
    return String(value || '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function parseMoney(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function cleanObject(value) {
    if (Array.isArray(value)) {
        const cleaned = value
            .map((item) => cleanObject(item))
            .filter((item) => {
                if (item === null || item === undefined || item === '') return false;
                if (Array.isArray(item)) return item.length > 0;
                if (typeof item === 'object') return Object.keys(item).length > 0;
                return true;
            });
        return cleaned.length ? cleaned : undefined;
    }

    if (value && typeof value === 'object') {
        const cleaned = {};
        for (const [key, item] of Object.entries(value)) {
            const nested = cleanObject(item);
            if (nested !== null && nested !== undefined && nested !== '') {
                cleaned[key] = nested;
            }
        }
        return Object.keys(cleaned).length ? cleaned : undefined;
    }

    return value === null || value === undefined || value === '' ? undefined : value;
}

function getStartUrls(input) {
    const urls = [];
    if (Array.isArray(input.startUrls)) {
        for (const item of input.startUrls) {
            const url = normalizeUrl(typeof item === 'string' ? item : item?.url);
            if (url) urls.push(url);
        }
    }

    for (const key of ['startUrl', 'url']) {
        const values = String(input[key] || '')
            .split(/[\n,]+/)
            .map((item) => item.trim())
            .filter(Boolean);
        for (const value of values) {
            const url = normalizeUrl(value);
            if (url) urls.push(url);
        }
    }

    return [...new Set(urls)];
}

function getSearchParamCaseInsensitive(url, names) {
    try {
        const parsed = new URL(url);
        const wanted = new Set(names.map((name) => name.toLowerCase()));
        for (const [key, value] of parsed.searchParams.entries()) {
            if (wanted.has(key.toLowerCase()) && value) return value;
        }
    } catch {
        return null;
    }
    return null;
}

function getKeywordFromUrl(url) {
    return getSearchParamCaseInsensitive(url, ['q', 'query', 'search']);
}

function getPageFromUrl(url) {
    return toPositiveInteger(getSearchParamCaseInsensitive(url, ['current', 'page']), 1);
}

function getProductHandle(url) {
    try {
        const parsed = new URL(url);
        const match = parsed.pathname.match(/\/products\/([^/?#]+)/i);
        return match ? decodeURIComponent(match[1]) : null;
    } catch {
        return null;
    }
}

function getCollectionHandle(url) {
    try {
        const parsed = new URL(url);
        const match = parsed.pathname.match(/\/collections\/([^/?#]+)/i);
        return match ? decodeURIComponent(match[1]) : null;
    } catch {
        return null;
    }
}

function getField(object, names) {
    if (!object || typeof object !== 'object') return undefined;
    for (const name of names) {
        if (Object.hasOwn(object, name)) return object[name];
    }
    const entries = Object.entries(object);
    for (const name of names) {
        const found = entries.find(([key]) => key.toLowerCase() === name.toLowerCase());
        if (found) return found[1];
    }
    return undefined;
}

function getArrayField(object, names) {
    const value = getField(object, names);
    return Array.isArray(value) ? value : [];
}

function buildProductUrl(handle) {
    return `${BASE_URL}/products/${encodeURIComponent(handle)}`;
}

function buildProductJsonUrl(handle) {
    return `${buildProductUrl(handle)}.json`;
}

function buildProductsFeedUrl(page) {
    return `${BASE_URL}/products.json?limit=${PAGE_SIZE}&page=${page}`;
}

function buildCollectionFeedUrl(handle, page) {
    return `${BASE_URL}/collections/${encodeURIComponent(handle)}/products.json?limit=${PAGE_SIZE}&page=${page}`;
}

function buildSuggestUrl(keyword) {
    const params = new URLSearchParams({
        q: keyword,
        'resources[type]': 'product',
        'resources[limit]': '10',
        'resources[options][unavailable_products]': 'last',
    });
    return `${BASE_URL}/search/suggest.json?${params.toString()}`;
}

function productMatchesKeyword(product, keyword) {
    if (!keyword) return true;
    const needle = keyword.toLowerCase();
    const haystack = [
        getField(product, ['title']),
        getField(product, ['handle']),
        getField(product, ['vendor']),
        getField(product, ['product_type', 'type']),
        stripHtml(getField(product, ['body_html', 'body', 'description'])),
        ...getArrayField(product, ['tags']),
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

    return needle
        .split(/\s+/)
        .filter(Boolean)
        .every((part) => haystack.includes(part));
}

function normalizeVariant(variant) {
    if (!variant || typeof variant !== 'object') return undefined;
    return cleanObject({
        id: getField(variant, ['id']),
        title: getField(variant, ['title']),
        sku: getField(variant, ['sku']),
        price: parseMoney(getField(variant, ['price'])),
        compare_at_price: parseMoney(getField(variant, ['compare_at_price'])),
        available: getField(variant, ['available']),
        inventory_quantity: getField(variant, ['inventory_quantity']),
        option1: getField(variant, ['option1']),
        option2: getField(variant, ['option2']),
        option3: getField(variant, ['option3']),
        barcode: getField(variant, ['barcode']),
        weight: getField(variant, ['weight']),
        weight_unit: getField(variant, ['weight_unit']),
        taxable: getField(variant, ['taxable']),
        requires_shipping: getField(variant, ['requires_shipping']),
    });
}

function normalizeImage(image) {
    if (typeof image === 'string') return { src: image };
    if (!image || typeof image !== 'object') return undefined;
    return cleanObject({
        id: getField(image, ['id']),
        src: getField(image, ['src', 'url']),
        alt: getField(image, ['alt']),
        width: getField(image, ['width']),
        height: getField(image, ['height']),
        position: getField(image, ['position']),
    });
}

function normalizeProduct(rawProduct, source) {
    const product = getField(rawProduct, ['product']) || rawProduct;
    if (!product || typeof product !== 'object') return undefined;

    const handle = getField(product, ['handle']);
    const variants = getArrayField(product, ['variants']).map(normalizeVariant).filter(Boolean);
    const productImages = getArrayField(product, ['images']);
    const images = productImages.length
        ? productImages.map(normalizeImage).filter(Boolean)
        : [getField(product, ['featured_image', 'image'])].filter(Boolean).map(normalizeImage).filter(Boolean);
    const rawTags = getField(product, ['tags']);
    const tags = Array.isArray(rawTags)
        ? rawTags
        : String(rawTags || '')
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean);
    const prices = [
        parseMoney(getField(product, ['price'])),
        parseMoney(getField(product, ['price_min'])),
        parseMoney(getField(product, ['price_max'])),
        ...variants.map((variant) => variant.price),
    ].filter((price) => Number.isFinite(price));
    const compareAtPrices = [
        parseMoney(getField(product, ['compare_at_price'])),
        parseMoney(getField(product, ['compare_at_price_min'])),
        parseMoney(getField(product, ['compare_at_price_max'])),
        ...variants.map((variant) => variant.compare_at_price),
    ].filter((price) => Number.isFinite(price));
    const optionValues = {};

    for (const option of getArrayField(product, ['options'])) {
        const { name, values = [] } = typeof option === 'object' ? option : { name: option };
        if (name && values.length) optionValues[name.toLowerCase().replace(/\s+/g, '_')] = values;
    }

    return cleanObject({
        product_id: getField(product, ['id']),
        title: getField(product, ['title']),
        handle,
        url: handle ? buildProductUrl(handle) : normalizeUrl(getField(product, ['url'])),
        vendor: getField(product, ['vendor']),
        product_type: getField(product, ['product_type', 'type']),
        description_html: getField(product, ['body_html', 'body', 'description']),
        description_text: stripHtml(getField(product, ['body_html', 'body', 'description'])),
        available: getField(product, ['available']) ?? variants.some((variant) => variant.available === true),
        price: prices.length ? Math.min(...prices) : null,
        price_min: prices.length ? Math.min(...prices) : null,
        price_max: prices.length ? Math.max(...prices) : null,
        compare_at_price_min: compareAtPrices.length ? Math.min(...compareAtPrices) : null,
        compare_at_price_max: compareAtPrices.length ? Math.max(...compareAtPrices) : null,
        currency: 'USD',
        image_url: images[0]?.src,
        image_alt: images[0]?.alt,
        images,
        tags,
        variants,
        variant_count: variants.length,
        available_variant_count: variants.filter((variant) => variant.available === true).length,
        skus: variants.map((variant) => variant.sku).filter(Boolean),
        options: getField(product, ['options']),
        option_values: optionValues,
        published_at: getField(product, ['published_at']),
        created_at: getField(product, ['created_at']),
        updated_at: getField(product, ['updated_at']),
        source,
    });
}

function wait(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

// Reebok blocks some paths (product JSON, product feed) with HTTP 403 for particular client
// fingerprints or IP ranges. Group the URLs so a profile that is blocked on one path is not
// retried for that path, while the paths that still work keep using the same profile.
function blockedPathKey(url) {
    const { pathname } = new URL(url);
    const productPath = pathname.match(/^(\/products\/)[^/]+?(\.json)?$/i);
    return productPath ? `${productPath[1]}*${productPath[2] || ''}` : pathname;
}

function createHttpClient(proxyUrl) {
    const clients = new Map();
    const blocked = new Set();
    let preferred = BROWSER_PROFILES[0];
    let blockedResponses = 0;

    function clientFor(browser) {
        if (!clients.has(browser)) {
            clients.set(browser, new Impit({ browser, ignoreTlsErrors: true, ...(proxyUrl && { proxyUrl }) }));
        }
        return clients.get(browser);
    }

    async function fetch(url, options) {
        const key = blockedPathKey(url);
        const order = [preferred, ...BROWSER_PROFILES].filter(
            (browser, index, list) => list.indexOf(browser) === index && !blocked.has(`${browser} ${key}`),
        );

        let response;
        for (const browser of order) {
            let client;
            try {
                client = clientFor(browser);
            } catch {
                blocked.add(`${browser} ${key}`); // profile not available in the installed impit version
                continue;
            }

            response = await client.fetch(url, options);

            if (response.status !== 403) {
                preferred = browser;
                return response;
            }

            blockedResponses++;
            blocked.add(`${browser} ${key}`);
        }

        if (!response) {
            const error = new Error('HTTP 403');
            error.status = 403;
            throw error;
        }

        return response;
    }

    return { fetch, blockedRequests: () => blockedResponses };
}

async function fetchJson(client, url) {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const response = await client.fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
            const body = await response.text();

            if (!response.ok) {
                const message = `HTTP ${response.status}`;
                if (RETRYABLE_STATUS_CODES.has(response.status) && attempt < maxAttempts) {
                    const delay = attempt * 1000 + Math.round(Math.random() * 500);
                    log.warning(`${message}. Retrying in ${delay} ms.`);
                    await wait(delay);
                    continue;
                }
                const error = new Error(message);
                error.status = response.status;
                throw error;
            }

            try {
                return JSON.parse(body);
            } catch (error) {
                throw new Error(`Malformed JSON response: ${error.message}`);
            }
        } catch (error) {
            if (
                attempt >= maxAttempts ||
                !/timeout|network|fetch|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|429|50\d/i.test(error.message)
            ) {
                throw error;
            }

            const delay = attempt * 1000 + Math.round(Math.random() * 500);
            log.warning(`Request failed: ${error.message}. Retrying in ${delay} ms.`);
            await wait(delay);
        }
    }

    throw new Error('Request failed after retries.');
}

async function getRuntimeInput() {
    const actorInput = await Actor.getInput();
    return actorInput && typeof actorInput === 'object' ? actorInput : {};
}

async function fetchText(client, url) {
    const response = await client.fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const body = await response.text();

    if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        throw error;
    }

    return body;
}

function extractJsonLdProduct(html) {
    for (const match of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
        try {
            const parsed = JSON.parse(match[1]);
            const blocks = Array.isArray(parsed) ? parsed : [parsed];
            const product = blocks.find((block) => /product/i.test(String(block?.['@type'])));
            if (product) return product;
        } catch {
            // ignore a malformed block and keep looking
        }
    }
    return null;
}

function normalizeJsonLdProduct(data, handle, source) {
    const offers = (Array.isArray(data?.offers) ? data.offers : [data?.offers]).filter(
        (offer) => offer && typeof offer === 'object',
    );
    const variants = offers.map((offer) =>
        cleanObject({
            sku: offer.sku,
            barcode: offer.gtin12 || offer.gtin13,
            price: parseMoney(offer.price ?? offer.lowPrice),
            available: /in\s*stock|limited|online/i.test(String(offer.availability || '')) || undefined,
        }),
    );
    const prices = variants.map((variant) => variant.price).filter((price) => Number.isFinite(price));
    const images = (Array.isArray(data?.image) ? data.image : [data?.image])
        .filter(Boolean)
        .map((src) => ({ src: String(src) }));

    return cleanObject({
        title: data?.name,
        handle,
        url: buildProductUrl(handle),
        vendor: data?.brand?.name,
        product_type: data?.category,
        description_text: data?.description,
        available: variants.some((variant) => variant.available),
        price: prices.length ? Math.min(...prices) : null,
        price_min: prices.length ? Math.min(...prices) : null,
        price_max: prices.length ? Math.max(...prices) : null,
        currency: offers[0]?.priceCurrency || 'USD',
        image_url: images[0]?.src,
        images,
        skus: variants.map((variant) => variant.sku).filter(Boolean),
        variants,
        variant_count: variants.length,
        source,
    });
}

async function fetchProductByHandle(client, handle, source) {
    try {
        const json = await fetchJson(client, buildProductJsonUrl(handle));
        return normalizeProduct(getField(json, ['product']) || json, source);
    } catch (error) {
        if (error.status !== 403) throw error;
        // Product JSON is blocked for this client; the HTML page still carries JSON-LD product data.
        const html = await fetchText(client, buildProductUrl(handle));
        const data = extractJsonLdProduct(html);
        if (!data) throw new Error('Product page has no JSON-LD data');
        return normalizeJsonLdProduct(data, handle, `${source}_html`);
    }
}

async function pushUnique(records, seen, limit) {
    const batch = [];
    for (const record of records) {
        if (!record || batch.length >= limit) break;
        // Handle/URL first: a JSON-LD fallback record has no product_id but the same handle as the feed record.
        const key = record.handle || record.url || record.product_id;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        batch.push(record);
    }

    if (batch.length) await Actor.pushData(batch);
    return batch.length;
}

async function scrapeKeyword(client, keyword, resultsWanted, maxPages, seen) {
    let saved = 0;
    let suggestJson = {};
    try {
        suggestJson = await fetchJson(client, buildSuggestUrl(keyword));
    } catch (error) {
        log.warning(`Search suggestions failed for keyword "${keyword}": ${error.message}`);
    }
    const resources = getField(suggestJson, ['resources']);
    const results = getField(resources, ['results']);
    const suggestedProducts = getArrayField(results, ['products']);
    const detailed = [];
    let blockedDetails = 0;

    for (const product of suggestedProducts) {
        if (saved + detailed.length >= resultsWanted) break;
        const handle = getField(product, ['handle']);
        if (!handle) continue;
        try {
            detailed.push(await fetchProductByHandle(client, handle, 'search_suggest'));
        } catch (error) {
            if (error.status === 403) blockedDetails++;
            else log.warning(`Could not fetch product details for ${handle}: ${error.message}`);
            detailed.push(normalizeProduct(product, 'search_suggest'));
        }
    }

    if (blockedDetails) log.info(`Used search result data for ${blockedDetails} products (detail requests blocked).`);

    saved += await pushUnique(detailed, seen, resultsWanted - saved);

    if (saved >= resultsWanted) return saved;

    const feedBuilders = [buildProductsFeedUrl, (page) => buildCollectionFeedUrl('all', page)];
    let feedIndex = 0;

    for (let page = 1; page <= maxPages && saved < resultsWanted;) {
        let json;
        try {
            json = await fetchJson(client, feedBuilders[feedIndex](page));
        } catch (error) {
            if (error.status === 403 && feedIndex + 1 < feedBuilders.length) {
                feedIndex++;
                continue;
            }
            if (error.status === 403) {
                log.info('Product feed is blocked (HTTP 403); keyword results come from search suggestions only.');
                break;
            }
            log.warning(`Skipping keyword fallback page ${page}: ${error.message}`);
            page++;
            continue;
        }

        const products = getArrayField(json, ['products']);
        if (!products.length) break;

        const matched = products
            .filter((product) => productMatchesKeyword(product, keyword))
            .map((product) => normalizeProduct(product, 'products_feed_keyword_filter'));

        saved += await pushUnique(matched, seen, resultsWanted - saved);
        if (products.length < PAGE_SIZE) break;
        page++;
    }

    return saved;
}

async function scrapeFeed(client, feedUrlBuilder, startPage, resultsWanted, maxPages, seen, source) {
    let saved = 0;
    for (let page = startPage; page < startPage + maxPages && saved < resultsWanted; page++) {
        let json = {};
        try {
            json = await fetchJson(client, feedUrlBuilder(page));
        } catch (error) {
            if (error.status === 403) {
                log.info(`${source} feed is blocked (HTTP 403); stopping this feed scan.`);
                break;
            }
            log.warning(`Skipping ${source} page ${page}: ${error.message}`);
            continue;
        }
        const products = getArrayField(json, ['products']);
        if (!products.length) break;
        const records = products.map((product) => normalizeProduct(product, source));
        saved += await pushUnique(records, seen, resultsWanted - saved);
        if (products.length < PAGE_SIZE) break;
    }
    return saved;
}

async function run() {
    const input = await getRuntimeInput();
    const keywordInput = String(input.keyword || '').trim();
    const urls = getStartUrls(input);
    // Documented precedence: an explicit keyword wins, so the URL mode (and its query context) is dropped.
    const startUrls = keywordInput ? [] : urls;
    const keyword = keywordInput || urls.map(getKeywordFromUrl).find(Boolean) || '';
    const resultsWanted = toPositiveInteger(input.results_wanted, 20);
    const maxPages = toPositiveInteger(input.max_pages, 5);
    const seen = new Set();

    if (!keyword && !startUrls.length) {
        throw new Error('Provide either a Reebok search/product/collection URL or a keyword.');
    }

    const shouldUseProxy = Boolean(
        input.proxyConfiguration?.useApifyProxy || input.proxyConfiguration?.proxyUrls?.length,
    );
    const proxyConfiguration =
        shouldUseProxy && Actor.isAtHome()
            ? await Actor.createProxyConfiguration({ ...input.proxyConfiguration })
            : null;

    if (shouldUseProxy && !Actor.isAtHome()) {
        log.info('Local run detected, skipping Apify Proxy configuration.');
    }

    const proxyUrl = proxyConfiguration ? await proxyConfiguration.newUrl() : undefined;
    const client = createHttpClient(proxyUrl);

    let totalSaved = 0;

    for (const startUrl of startUrls) {
        if (totalSaved >= resultsWanted) break;

        const productHandle = getProductHandle(startUrl);
        if (productHandle) {
            try {
                const product = await fetchProductByHandle(client, productHandle, 'product_url');
                totalSaved += await pushUnique([product], seen, resultsWanted - totalSaved);
            } catch (error) {
                if (error.status === 403) {
                    log.info('Product URL is blocked (HTTP 403); skipping it.');
                } else {
                    log.warning(`Skipping product URL input: ${error.message}`);
                }
            }
            continue;
        }

        const collectionHandle = getCollectionHandle(startUrl);
        if (collectionHandle) {
            const startPage = getPageFromUrl(startUrl);
            totalSaved += await scrapeFeed(
                client,
                (page) => buildCollectionFeedUrl(collectionHandle, page),
                startPage,
                resultsWanted - totalSaved,
                maxPages,
                seen,
                `collection_${collectionHandle}`,
            );
        } else if (!getKeywordFromUrl(startUrl)) {
            log.warning('Skipping unsupported Reebok URL input.');
        }
    }

    if (totalSaved < resultsWanted && keyword) {
        totalSaved += await scrapeKeyword(client, keyword, resultsWanted - totalSaved, maxPages, seen);
    }

    const blocked = client.blockedRequests();
    if (blocked) log.info(`Reebok returned HTTP 403 for ${blocked} requests; fallback sources were used.`);
    log.info(`Finished. Saved ${totalSaved} products.`);
}

try {
    await run();
} catch (error) {
    log.error(`Run failed: ${error.message}`);
    process.exitCode = 1;
} finally {
    await Actor.exit();
}
