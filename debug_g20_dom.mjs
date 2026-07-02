import { chromium } from "playwright";
import fs from "fs";

const URL =
  "https://g7g20-documents.org/database/G20/year-2020-2020/";

const out = [];

async function run() {
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage();

  console.log("Opening page...");

  // 🔥 CAPTURE EVERYTHING (NO FILTERING)
  page.on("response", async (res) => {
    const url = res.url();

    try {
      const text = await res.text();

      out.push({
        url,
        length: text.length,
        preview: text.slice(0, 300)
      });

      // guardamos SOLO posibles solr responses
      if (
        url.includes("7383") ||
        url.includes("solr") ||
        url.includes("tx_solr")
      ) {
        fs.writeFileSync(
          "last_response.html",
          text
        );
      }

    } catch (e) {}
  });

  await page.goto(URL, { waitUntil: "networkidle" });

  console.log("Clicking search...");

  await page.click(".filter-form__submit").catch(() => {});

  await page.waitForTimeout(8000);

  console.log("Done capturing");

  fs.writeFileSync(
    "network_dump.json",
    JSON.stringify(out, null, 2)
  );

  await browser.close();
}

run();