import fs from "fs";
import crypto from "crypto";

const raw = JSON.parse(
  fs.readFileSync("g20_final.json", "utf-8")
);

function makeId(url) {
  return crypto.createHash("sha1").update(url).digest("hex");
}

function normalizeText(text) {
  return (text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const cleaned = raw.map(d => ({
  id: makeId(d.url),
  title_raw: d.title,
  title_clean: normalizeText(d.title),
  url: d.url,
  org: d.org,
  year: Number(d.year)
}));

console.log("INPUT:", raw.length);
console.log("OUTPUT:", cleaned.length);

// sanity check duplicates
const ids = new Set(cleaned.map(d => d.id));
console.log("UNIQUE IDS:", ids.size);

fs.writeFileSync(
  "g20_clean_step1.json",
  JSON.stringify(cleaned, null, 2)
);

console.log("✅ Step 1 done");