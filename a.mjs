import fs from "fs";

/* =========================
   LOAD DATA
========================= */

const data = JSON.parse(
  fs.readFileSync("g20_final.json", "utf-8")
);

console.log("📦 Docs loaded:", data.length);

/* =========================
   TEXT NORMALIZATION
========================= */

function normalize(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* =========================
   TOKENIZATION
========================= */

function tokenize(text) {
  return normalize(text)
    .split(" ")
    .filter(w => w.length >= 3);
}

/* =========================
   TOP TERMS ENGINE
========================= */

function getTopTerms(docs, topN = 20) {
  const freq = {};

  for (const d of docs) {
    const words = tokenize(d.title);

    for (const w of words) {
      freq[w] = (freq[w] || 0) + 1;
    }
  }

  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([term, count]) => ({ term, count }));
}

/* =========================
   GROUP BY YEAR
========================= */

function groupByYear(docs) {
  const map = {};

  for (const d of docs) {
    if (!map[d.year]) map[d.year] = [];
    map[d.year].push(d);
  }

  return map;
}

/* =========================
   GROUP BY ORG
========================= */

function groupByOrg(docs) {
  const map = {};

  for (const d of docs) {
    if (!map[d.org]) map[d.org] = [];
    map[d.org].push(d);
  }

  return map;
}

/* =========================
   INSIGHTS ENGINE
========================= */

function buildInsights(docs, byYear, byOrg) {
  return {
    global: {
      totalDocs: docs.length,
      topTerms: getTopTerms(docs, 40)
    },

    yearly: Object.fromEntries(
      Object.entries(byYear).map(([year, items]) => [
        year,
        {
          count: items.length,
          topTerms: getTopTerms(items, 15)
        }
      ])
    ),

    orgs: Object.fromEntries(
      Object.entries(byOrg).map(([org, items]) => [
        org,
        {
          count: items.length,
          topTerms: getTopTerms(items, 20)
        }
      ])
    )
  };
}

/* =========================
   MAIN PIPELINE
========================= */

function run() {
  console.log("⚙️ Processing...");

  const byYear = groupByYear(data);
  const byOrg = groupByOrg(data);

  const insights = buildInsights(data, byYear, byOrg);

  /* =========================
     CONSOLE OUTPUT
  ========================= */

  console.log("\n====================");
  console.log("GLOBAL TOP TERMS");
  console.log("====================");
  console.log(insights.global.topTerms);

  console.log("\n====================");
  console.log("SAMPLE YEAR 2020");
  console.log("====================");
  console.log(insights.yearly["2020"]);

  console.log("\n====================");
  console.log("ORG SUMMARY");
  console.log("====================");

  for (const org of Object.keys(insights.orgs)) {
    console.log("\n", org);
    console.log(insights.orgs[org].count, "docs");
  }

  /* =========================
     SAVE OUTPUTS
  ========================= */

  fs.writeFileSync(
    "g20_insights.json",
    JSON.stringify(insights, null, 2)
  );

  fs.writeFileSync(
    "g20_by_year.json",
    JSON.stringify(byYear, null, 2)
  );

  fs.writeFileSync(
    "g20_by_org.json",
    JSON.stringify(byOrg, null, 2)
  );

  console.log("\n====================");
  console.log("DONE PIPELINE");
  console.log("====================");
}

run();