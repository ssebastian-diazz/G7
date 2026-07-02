import { load } from "cheerio";
import fs from "fs";

const BASE =
  "https://g7g20-documents.org/database/?tx_solr[q]=&tx_solr[filter][1]=G7G20&tx_solr[page]=";

const MAX_PAGES = 250;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function clean(t) {
  return (t || "").replace(/\s+/g, " ").trim();
}

async function fetchPage(page) {
  const url = `${BASE}${page}`;
  console.log("page", page, url);

  const res = await fetch(url);
  const html = await res.text();

  console.log("HTML length:", html.length);
  console.log("snippet:", html.slice(0, 500));

  return html;
}

function parse(html) {
  const $ = load(html);

  const items = [];

  $(".search__result-title-link").each((_, el) => {
    const title = clean($(el).text());
    const href = $(el).attr("href");

    if (!title || !href) return;

    const fullUrl = href.startsWith("http")
      ? href
      : `https://g7g20-documents.org${href}`;

    const yearMatch = title.match(/(19|20)\d{2}/);

    items.push({
      title,
      url: fullUrl,
      year: yearMatch ? Number(yearMatch[0]) : null,
    });
  });

  return items;
}

async function run() {
  const all = [];
  const seen = new Set();

  for (let page = 1; page <= MAX_PAGES; page++) {
    try {
      const html = await fetchPage(page);
      const items = parse(html);

      if (!items.length) {
        console.log("No more items, stopping.");
        break;
      }

      for (const it of items) {
        const key = it.title + it.url;
        if (seen.has(key)) continue;
        seen.add(key);
        all.push(it);
      }

      console.log("total:", all.length);

      await sleep(300);
    } catch (e) {
      console.log("error page", page, e.message);
    }
  }

  fs.writeFileSync("g20_raw.json", JSON.stringify(all, null, 2));

  console.log("DONE:", all.length);
}

run();