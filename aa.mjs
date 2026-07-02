import fs from "fs";

// ----------------------------
// LOAD DATA
// ----------------------------
const data = JSON.parse(
  fs.readFileSync("g20_clean_final_v2.json", "utf-8")
);

// ----------------------------
// HELPERS
// ----------------------------
function tokenize(text) {
  return (text || "")
    .toLowerCase()
    .split(" ")
    .filter(w => w.length > 2);
}

// term frequency
function tf(docTokens) {
  const map = {};
  for (const t of docTokens) {
    map[t] = (map[t] || 0) + 1;
  }
  return map;
}

// inverse document frequency
function idf(allDocsTokens, term) {
  const n = allDocsTokens.length;
  let count = 0;

  for (const doc of allDocsTokens) {
    if (doc.includes(term)) count++;
  }

  return Math.log((n + 1) / (count + 1)) + 1;
}

// tf-idf score for a doc
function tfidf(docTokens, allDocsTokens) {
  const tfMap = tf(docTokens);
  const scores = {};

  for (const term in tfMap) {
    scores[term] = tfMap[term] * idf(allDocsTokens, term);
  }

  return scores;
}

// top N terms
function topN(obj, n = 15) {
  return Object.entries(obj)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}

// ----------------------------
// PREP TOKENIZED DATASET
// ----------------------------
const enriched = data.map(d => ({
  ...d,
  tokens: tokenize(d.title_clean)
}));

const allTokens = enriched.map(d => d.tokens);

// ----------------------------
// GROUPS
// ----------------------------
function groupBy(keyFn) {
  const map = {};

  for (const d of enriched) {
    const key = keyFn(d);
    if (!map[key]) map[key] = [];
    map[key].push(d.tokens);
  }

  return map;
}

// ----------------------------
// 1. TF-IDF BY YEAR
// ----------------------------
const byYear = groupBy(d => d.year);

const tfidfByYear = {};

for (const year in byYear) {
  const docs = byYear[year];
  const scores = {};

  for (const doc of docs) {
    const tfidfDoc = tfidf(doc, allTokens);

    for (const [term, score] of Object.entries(tfidfDoc)) {
      scores[term] = (scores[term] || 0) + score;
    }
  }

  tfidfByYear[year] = topN(scores, 20);
}

// ----------------------------
// 2. TF-IDF BY TYPE
// ----------------------------
const byType = groupBy(d => d.type);

const tfidfByType = {};

for (const type in byType) {
  const docs = byType[type];
  const scores = {};

  for (const doc of docs) {
    const tfidfDoc = tfidf(doc, allTokens);

    for (const [term, score] of Object.entries(tfidfDoc)) {
      scores[term] = (scores[term] || 0) + score;
    }
  }

  tfidfByType[type] = topN(scores, 20);
}

// ----------------------------
// 3. TF-IDF BY ORG
// ----------------------------
const byOrg = groupBy(d => d.org);

const tfidfByOrg = {};

for (const org in byOrg) {
  const docs = byOrg[org];
  const scores = {};

  for (const doc of docs) {
    const tfidfDoc = tfidf(doc, allTokens);

    for (const [term, score] of Object.entries(tfidfDoc)) {
      scores[term] = (scores[term] || 0) + score;
    }
  }

  tfidfByOrg[org] = topN(scores, 20);
}

// ----------------------------
// 4. SIMPLE TOPIC SHIFT (2000s vs 2010s vs 2020s)
// ----------------------------
function decade(year) {
  if (year < 2010) return "2000s";
  if (year < 2020) return "2010s";
  return "2020s";
}

const byDecade = groupBy(d => decade(d.year));

const tfidfByDecade = {};

for (const dec in byDecade) {
  const docs = byDecade[dec];
  const scores = {};

  for (const doc of docs) {
    const tfidfDoc = tfidf(doc, allTokens);

    for (const [term, score] of Object.entries(tfidfDoc)) {
      scores[term] = (scores[term] || 0) + score;
    }
  }

  tfidfByDecade[dec] = topN(scores, 25);
}

// ----------------------------
// OUTPUT
// ----------------------------
const output = {
  tfidfByYear,
  tfidfByType,
  tfidfByOrg,
  tfidfByDecade
};

fs.writeFileSync(
  "g20_tfidf.json",
  JSON.stringify(output, null, 2)
);

console.log("🚀 TF-IDF ENGINE COMPLETE");
console.log("Years:", Object.keys(tfidfByYear).length);
console.log("Types:", Object.keys(tfidfByType));
console.log("Orgs:", Object.keys(tfidfByOrg));
console.log("Decades:", Object.keys(tfidfByDecade));