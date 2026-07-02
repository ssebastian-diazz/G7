import { chromium } from "playwright";
import fs from "fs";

const BASE_URL =
  "https://g7g20-documents.org/database/?tx_solr[q]=&tx_solr[filter][1]=G7G20&tx_solr[page]=";

const MAX_PAGES = 200;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function run() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  const all = [];
  const seen = new Set();

  for (let i = 1; i <= MAX_PAGES; i++) {
    const url = `${BASE_URL}${i}`;
    console.log("page", i);

    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 60000
    });

    // 🔥 IMPORTANT: wait for JS rendering
    await page.waitForTimeout(2000);

    // DOM extraction AFTER render
    const items = await page.$$eval(
      "a.search__result-title-link",
      (links) =>
        links.map((a) => ({
          title: a.innerText.trim(),
          url: a.href
        }))
    );

    if (!items.length) {
      console.log("no items → stopping");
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
  }

  await browser.close();

  fs.writeFileSync(
    "g20_raw.json",
    JSON.stringify(all, null, 2)
  );

  console.log("DONE:", all.length);
}

run();