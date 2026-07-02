import { chromium } from "playwright";
import fs from "fs";

const BASE_URL = "https://g7g20-documents.org/database/";
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function run() {
  const browser = await chromium.launch({
    headless: true
  });

  const page = await browser.newPage();

  const results = [];
  const seen = new Set();

  console.log("Opening page...");

  await page.goto(BASE_URL, {
    waitUntil: "domcontentloaded"
  });

  // -----------------------------
  // 1. Select filters (safe)
  // -----------------------------
  try {
    await page.check('input[value="G20"]');
  } catch {}

  try {
    await page.check('input[value="All"]');
  } catch {}

  // -----------------------------
  // 2. Click SEARCH
  // -----------------------------
  console.log("Clicking search...");

  await page.click('.filter-form__submit');

  await page.waitForTimeout(3000);

  await page.waitForFunction(() => {
    return document.querySelectorAll("a").length > 10;
  }, { timeout: 20000 });

  console.log("Results loaded");

  // -----------------------------
  // 3. MAIN SCRAPE LOOP
  // -----------------------------
  for (let i = 1; i <= 200; i++) {
    console.log("Page:", i);

    // ONLY real result links (IMPORTANT FIX)
    const items = await page.$$eval(
      "a.search__result-title-link, a[href*='/database/']",
      links =>
        links.map(a => ({
          title: (a.innerText || "").trim(),
          url: a.href
        }))
        .filter(x =>
          x.title &&
          x.title.length > 10 &&
          x.url.includes("database")
        )
    );

    let newItems = 0;

    for (const it of items) {
      const key = it.title + it.url;

      if (seen.has(key)) continue;
      seen.add(key);

      results.push(it);
      newItems++;
    }

    console.log("added:", newItems, "total:", results.length);

    if (newItems === 0) break;

    // -----------------------------
    // 4. PAGINATION (FIXED SAFE MODE)
    // -----------------------------
    let next = await page.$('a[rel="next"]');

    if (!next) {
      next = await page.$('.pagination-next');
    }

    if (!next) {
      const loc = page.locator('text=Next');
      if (await loc.count() > 0) {
        next = loc.first();
      }
    }

    if (!next) break;

    try {
      await Promise.all([
        page.waitForLoadState("networkidle"),
        next.click()
      ]);

      await sleep(1500);
    } catch {
      break;
    }
  }

  // -----------------------------
  // 5. SAVE
  // -----------------------------
  fs.writeFileSync(
    "g20_raw.json",
    JSON.stringify(results, null, 2)
  );

  console.log("\nDONE:", results.length);

  await browser.close();
}

run();