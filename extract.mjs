import fs from "fs";

const BASE =
  "https://g7g20-documents.org/database/";

const TYPE_ENDPOINT =
  "https://g7g20-documents.org/database/?type=7383";

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36",
  "x-requested-with": "XMLHttpRequest",
  "referer": "https://g7g20-documents.org/database/"
};

function clean(t) {
  return (t || "").replace(/\s+/g, " ").trim();
}

/**
 * Extract documents from HTML fragment
 */
function parse(html) {
  const results = [];

  const regex =
    /<a class="search__result-title-link" href="([^"]+)">([\s\S]*?)<\/a>/g;

  let match;
  while ((match = regex.exec(html)) !== null) {
    const url = match[1];
    const title = clean(match[2].replace(/<[^>]*>/g, ""));

    if (!title || !url) continue;

    results.push({
      title,
      url: url.startsWith("http")
        ? url
        : "https://g7g20-documents.org" + url
    });
  }

  return results;
}

/**
 * Fetch one page from AJAX endpoint
 */
async function fetchPage({ year, org, page }) {
  const url =
    `${TYPE_ENDPOINT}` +
    `&tx_solr[q]=` +
    `&tx_solr[filter][]=format:${org}` +
    `&tx_solr[filter][]=yearRange:${year}-${year}` +
    `&tx_solr[page]=${page}`;

  const res = await fetch(url, { headers: HEADERS });

  const html = await res.text();

  return html;
}

/**
 * Main scraper
 */
async function run() {
  console.log("🚀 Starting FINAL scraper...");

  const ORGS = ["G20", "G7", "G8"];
  const YEARS = Array.from({ length: 2026 - 1975 + 1 }, (_, i) => 1975 + i);

  const all = [];
  const seen = new Set();

  for (const org of ORGS) {
    for (const year of YEARS) {
      console.log(`\n=== ${org} ${year} ===`);

      let page = 1;

      while (true) {
        const html = await fetchPage({ year, org, page });

        const items = parse(html);

        console.log(`page ${page} → ${items.length}`);

        // stop condition: empty page
        if (!items.length) break;

        let added = 0;

        for (const it of items) {
          const key = it.title + it.url;

          if (seen.has(key)) continue;
          seen.add(key);

          all.push({
            ...it,
            org,
            year
          });

          added++;
        }

        console.log(`added: ${added} total: ${all.length}`);

        // safety stop (avoid infinite loops)
        if (added === 0 && page > 1) break;

        page++;
        await sleep(200);
      }
    }
  }

  fs.writeFileSync(
    "g20_final.json",
    JSON.stringify(all, null, 2)
  );

  console.log("\n====================");
  console.log("DONE:", all.length);
  console.log("====================");
}

run();