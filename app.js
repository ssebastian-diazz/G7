/* ============================================================
   G20 / G7 PUBLICATION ANALYTICS — app.js
   ============================================================
   Implementa las capas del spec técnico:
     L1  KPI estructural
     L2  Distribución temporal
     L3  Topic evolution (frecuencia de términos, con filtro de entidades)
     L4  Concept regimes (densidad de señales conceptuales por año)
     L5  Regime detection (régimen dominante + puntos de transición)

   SUPUESTOS TOMADOS (avísame si quieres que los ajuste):
   1. g20_tfidf.json: como no se definió su forma exacta, el código
      intenta detectar 3 formatos comunes (objeto término->score,
      arreglo [{term,score}], o mapa por año) en normalizeTfidf().
      Si no calza con ninguno, el ranking de términos cae a frecuencia
      cruda sin romperse — no se descarta el archivo, solo se ignora
      el boost de relevancia.
   2. kpiYears ahora muestra el rango "min–max" (estilo editorial,
      igual que en APEC) en vez de un conteo de años, porque es más
      informativo a primera vista.

   IDs de HTML que este script espera (los que ya tenías):
     typeFilter, yearFilter, orgFilter, subtypeFilter, searchInput,
     resetFilters, kpiTotal, kpiG20, kpiG7, kpiOther, kpiYears,
     resultCount, resultsList, loadMore,
     yearChart, typeChart, orgChart, otherChart, topicChart

   IDs NUEVOS opcionales (si no existen, esa sección simplemente no
   se renderiza — el script no truena):
     sortFilter            <select> Newest/Oldest/Title A-Z/Title Z-A
     termsChart            <canvas> top términos (barras clickeables)
     termDetail            <div> contenedor del panel de detalle
     termDetailTitle       <strong> título del panel
     termDetailMeta        <p> meta-info del panel
     termDetailList        <div> lista de títulos que matchean el término
     conceptChart          <canvas> densidad de concept regimes (multi-línea)
     regimeChart           <canvas> régimen dominante por año (step function)
   ============================================================ */

const DATA_URL = "g20_clean_final.json";
const TFIDF_URL = "g20_tfidf.json";

const state = {
  data: [],
  filtered: [],
  tfidf: null,
  visibleCount: 50,
  charts: {},
  selectedTopTerm: null
};

// ------------------------------------------------------------
// DOM HELPERS
// ------------------------------------------------------------

function getEl(id) {
  return document.getElementById(id) || null;
}

const els = {
  typeFilter: getEl("typeFilter"),
  yearFilter: getEl("yearFilter"),
  orgFilter: getEl("orgFilter"),
  subtypeFilter: getEl("subtypeFilter"),
  searchInput: getEl("searchInput"),
  sortFilter: getEl("sortFilter"),
  resetFilters: getEl("resetFilters"),

  kpiTotal: getEl("kpiTotal"),
  kpiG20: getEl("kpiG20"),
  kpiG7: getEl("kpiG7"),
  kpiOther: getEl("kpiOther"),
  kpiYears: getEl("kpiYears"),

  resultCount: getEl("resultCount"),
  resultsList: getEl("resultsList"),
  loadMore: getEl("loadMore"),

  yearChart: getEl("yearChart"),
  typeChart: getEl("typeChart"),
  orgChart: getEl("orgChart"),
  otherChart: getEl("otherChart"),
  topicChart: getEl("topicChart"),
  termsChart: getEl("termsChart"),
  conceptChart: getEl("conceptChart"),
  regimeChart: getEl("regimeChart"),

  termsYearSelect: getEl("termsYearSelect"),
  conceptYearFrom: getEl("conceptYearFrom"),
  conceptYearTo: getEl("conceptYearTo"),
  regimeYearFrom: getEl("regimeYearFrom"),
  regimeYearTo: getEl("regimeYearTo"),

  termDetail: getEl("termDetail"),
  termDetailTitle: getEl("termDetailTitle"),
  termDetailMeta: getEl("termDetailMeta"),
  termDetailList: getEl("termDetailList")
};

// ------------------------------------------------------------
// TEXT / GENERIC UTILS
// ------------------------------------------------------------

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function formatNumber(n) {
  return new Intl.NumberFormat("en-US").format(n || 0);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

function uniqueSorted(values) {
  return [...new Set(values.filter(v => v !== null && v !== undefined && v !== ""))]
    .sort((a, b) => String(a).localeCompare(String(b)));
}

function countBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (key === null || key === undefined || key === "") continue;
    map.set(key, (map.get(key) || 0) + 1);
  }
  return map;
}

function sortEntriesNumeric(entries) {
  return [...entries].sort((a, b) => Number(a[0]) - Number(b[0]));
}

function createOption(value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  return option;
}

function debounce(fn, delay) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function deepMerge(target, source) {
  const output = { ...target };
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === "object" && !Array.isArray(source[key])) {
      output[key] = deepMerge(output[key] || {}, source[key]);
    } else {
      output[key] = source[key];
    }
  }
  return output;
}

// ------------------------------------------------------------
// CHART DEFAULTS (paleta institucional, consistente en todo el dashboard)
// ------------------------------------------------------------

const PALETTE = ["#163b73", "#2f6da8", "#5d82ad", "#8aa3bf", "#b7c6d8", "#d2dce8"];

function chartDefaults() {
  Chart.defaults.font.family = 'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  Chart.defaults.color = "#64748b";
  Chart.defaults.borderColor = "#e3eaf2";
}

function destroyChart(name) {
  if (state.charts[name]) {
    state.charts[name].destroy();
  }
}

function baseChartOptions(extra = {}) {
  return deepMerge({
    responsive: true,
    maintainAspectRatio: false,
    resizeDelay: 150,
    devicePixelRatio: 1.5,
    interaction: { intersect: false, mode: "index" },
    plugins: {
      tooltip: {
        backgroundColor: "#0b1220",
        titleColor: "#ffffff",
        bodyColor: "#dbeafe",
        padding: 10,
        cornerRadius: 8
      }
    },
    scales: {
      x: { grid: { display: false } },
      y: { grid: { color: "#e8eef5" } }
    }
  }, extra);
}

// ------------------------------------------------------------
// VOCABULARIES
// ------------------------------------------------------------

// Stopwords genéricas (gramática + ruido institucional + tipos de documento)
const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "into", "through", "within", "towards",
  "toward", "on", "in", "of", "to", "a", "an", "by", "as", "at", "is", "are",
  "report", "statement", "declaration", "communique", "press", "release",
  "g20", "g7", "g8", "group", "meeting", "ministerial", "summit", "chair",
  "presidency", "document", "paper", "note", "summary", "progress",
  "analysis", "framework", "initiative", "annex", "speech", "joint",
  "their", "our", "its", "new", "high", "level", "via", "based", "using"
]);

// Filtro de entidades: personas, ciudades y sedes históricas de cumbres.
// Curado a partir del rango 1975–2026 mencionado en el dataset.
// Es una lista extensible — si detectas ruido nuevo, agrégalo aquí.
const ENTITY_STOPWORDS = new Set([
  // personas / cargos con nombre propio frecuentes en títulos históricos
  "kissinger", "reagan", "thatcher", "merkel", "macron", "biden", "trump",
  "putin", "obama", "sarkozy", "berlusconi", "trudeau", "abe", "modi",
  "xi", "scholz", "sunak", "meloni",
  // sedes de cumbres G7/G8/G20 (1975–2026)
  "rambouillet", "san", "juan", "puerto", "rico", "london", "bonn",
  "tokyo", "ottawa", "montebello", "versailles", "williamsburg",
  "venice", "naples", "houston", "munich", "paris", "toronto",
  "birmingham", "denver", "cologne", "okinawa", "genoa", "kananaskis",
  "evian", "sea", "island", "gleneagles", "heiligendamm", "hokkaido",
  "aquila", "muskoka", "deauville", "camp", "david", "lough", "erne",
  "brussels", "taormina", "charlevoix", "biarritz", "carbis", "bay",
  "cornwall", "elmau", "schloss", "hiroshima", "apulia", "kananaskis",
  "pittsburgh", "seoul", "cannes", "los", "cabos", "brisbane", "antalya",
  "hangzhou", "hamburg", "buenos", "aires", "osaka", "riyadh", "rome",
  "bali", "nusa", "dua", "delhi", "rio", "janeiro"
]);

// Mapa canónico para singularizar/normalizar variantes morfológicas
const CANONICAL_TERMS = new Map([
  ["technologies", "technology"],
  ["policies", "policy"],
  ["regulations", "regulation"],
  ["standards", "standard"],
  ["investments", "investment"],
  ["sustainable", "sustainability"],
  ["environmental", "environment"],
  ["financing", "finance"],
  ["financial", "finance"],
  ["innovative", "innovation"],
  ["innovations", "innovation"],
  ["digitalisation", "digitalization"],
  ["emissions", "emission"],
  ["tariffs", "tariff"],
  ["sanctions", "sanction"]
]);

// L4 — Concept regimes: señales conceptuales fijas (no cambian con filtros)
const CONCEPT_SIGNALS = {
  financial_stress: ["financial", "banking", "debt", "crisis", "stability", "liquidity", "default", "bailout", "recession", "imf"],
  coordination: ["cooperation", "coordination", "joint", "partnership", "collective", "multilateral", "alignment", "dialogue"],
  trade: ["trade", "tariff", "tariffs", "customs", "export", "import", "wto", "supply chain", "investment"],
  climate_energy: ["climate", "energy", "carbon", "emission", "emissions", "renewable", "green", "sustainability", "environment"],
  digitalization: ["digital", "technology", "data", "cyber", "artificial intelligence", "innovation", "internet"],
  crisis_general: ["crisis", "pandemic", "covid", "emergency", "war", "conflict", "disaster", "recovery"],
  geopolitics: ["security", "geopolitical", "sanctions", "ukraine", "russia", "china", "diplomacy", "conflict"]
};

const CONCEPT_COLORS = {
  financial_stress: "#163b73",
  coordination: "#2f6da8",
  trade: "#5d82ad",
  climate_energy: "#3f8f6b",
  digitalization: "#8a6fb0",
  crisis_general: "#b3493f",
  geopolitics: "#c9912f"
};

// ------------------------------------------------------------
// INIT
// ------------------------------------------------------------

async function init() {
  const [data, tfidfRaw] = await Promise.all([
    fetch(DATA_URL).then(res => res.json()),
    fetch(TFIDF_URL).then(res => res.json()).catch(() => null)
  ]);

  state.data = data;
  state.tfidf = normalizeTfidf(tfidfRaw);

  populateFilters();
  bindEvents();
  applyFilters();
}

function populateFilters() {
  if (els.typeFilter) {
    const types = uniqueSorted(state.data.map(d => d.type));
    for (const type of types) {
      els.typeFilter.appendChild(createOption(type, type));
    }
  }

  if (els.yearFilter) {
    const years = [...new Set(state.data.map(d => d.year).filter(Boolean))]
      .sort((a, b) => b - a);
    for (const year of years) {
      els.yearFilter.appendChild(createOption(year, year));
    }
  }
  // orgFilter y subtypeFilter ya vienen con opciones fijas en el HTML.

  populateSectionYearSelectors();
}

// Selectores de año INDEPENDIENTES del filtro maestro "Year" de arriba.
// Se basan en el rango completo del dataset (no en lo ya filtrado), para
// que el usuario pueda saltar a cualquier año sin pelear con el filtro
// general. Se usan en: Top recurring terms, Concept regime density y
// Dominant regime over time.
function populateSectionYearSelectors() {
  const allYears = [...new Set(state.data.map(d => d.year).filter(Boolean))];
  const yearsDesc = [...allYears].sort((a, b) => b - a);
  const yearsAsc = [...allYears].sort((a, b) => a - b);

  if (els.termsYearSelect) {
    for (const year of yearsDesc) {
      els.termsYearSelect.appendChild(createOption(year, year));
    }
  }

  for (const select of [els.conceptYearFrom, els.conceptYearTo, els.regimeYearFrom, els.regimeYearTo]) {
    if (!select) continue;
    for (const year of yearsAsc) {
      select.appendChild(createOption(year, year));
    }
  }

  resetSectionYearDefaults(yearsAsc);
}

// Regresa los selectores de año independientes al rango completo del
// dataset, sin volver a crear <option> (evita duplicados al hacer Reset).
function resetSectionYearDefaults(yearsAsc) {
  const years = yearsAsc || [...new Set(state.data.map(d => d.year).filter(Boolean))].sort((a, b) => a - b);

  if (els.termsYearSelect) els.termsYearSelect.value = "";
  if (els.conceptYearFrom) els.conceptYearFrom.value = String(years[0] ?? "");
  if (els.conceptYearTo) els.conceptYearTo.value = String(years[years.length - 1] ?? "");
  if (els.regimeYearFrom) els.regimeYearFrom.value = String(years[0] ?? "");
  if (els.regimeYearTo) els.regimeYearTo.value = String(years[years.length - 1] ?? "");
}

function bindEvents() {
  const refresh = () => {
    state.visibleCount = 50;
    applyFilters();
  };

  els.typeFilter?.addEventListener("change", refresh);
  els.yearFilter?.addEventListener("change", refresh);
  els.orgFilter?.addEventListener("change", refresh);
  els.subtypeFilter?.addEventListener("change", refresh);
  els.sortFilter?.addEventListener("change", refresh);
  els.searchInput?.addEventListener("input", debounce(refresh, 160));

  els.resetFilters?.addEventListener("click", () => {
    document.querySelectorAll("#typeFilter, #yearFilter, #orgFilter, #subtypeFilter, #sortFilter")
      .forEach(el => { el.value = ""; });
    if (els.searchInput) els.searchInput.value = "";
    if (els.termsYearSelect) els.termsYearSelect.value = "";
    state.selectedTopTerm = null;
    resetSectionYearDefaults();
    refresh();
  });

  els.loadMore?.addEventListener("click", () => {
    state.visibleCount += 50;
    renderResults();
  });

  // Estos NO disparan applyFilters completo — solo re-renderizan su
  // propia sección, para que cambiar el año aquí no toque KPIs,
  // charts core ni la lista de resultados.
  els.termsYearSelect?.addEventListener("change", () => renderTermsChart());
  els.conceptYearFrom?.addEventListener("change", () => renderConceptDensityChart());
  els.conceptYearTo?.addEventListener("change", () => renderConceptDensityChart());
  els.regimeYearFrom?.addEventListener("change", () => renderRegimeStepChart());
  els.regimeYearTo?.addEventListener("change", () => renderRegimeStepChart());
}

// ------------------------------------------------------------
// FILTER ENGINE (con el fix del bug de subtype)
// ------------------------------------------------------------

function matchesNonYearFilters(item, { type, org, subtype, query }) {
  if (type && item.type !== type) return false;
  if (org && item.org !== org) return false;
  // FIX: subtype solo aplica a documentos type === "other".
  // Antes, "!d.subtype" colaba documentos sin subtype en cualquier
  // filtro seleccionado. Ahora exige coincidencia explícita.
  if (subtype && !(item.type === "other" && item.subtype === subtype)) return false;
  if (query && !normalizeText(item.title).includes(query)) return false;
  return true;
}

function getActiveFilterValues() {
  return {
    type: els.typeFilter?.value || "",
    org: els.orgFilter?.value || "",
    subtype: els.subtypeFilter?.value || "",
    query: normalizeText(els.searchInput?.value.trim() || "")
  };
}

// Subconjunto base para Top recurring terms / Concept regime density /
// Dominant regime over time: respeta type, org, subtype y búsqueda, pero
// IGNORA el filtro maestro de año — esas secciones tienen su propio
// control de año, independiente del de arriba.
function getBaseFilteredExcludingYear() {
  const values = getActiveFilterValues();
  return state.data.filter(item => matchesNonYearFilters(item, values));
}

function applyFilters() {
  const values = getActiveFilterValues();
  const year = els.yearFilter?.value ? Number(els.yearFilter.value) : null;
  const sort = els.sortFilter?.value || "newest";

  let filtered = state.data.filter(item => {
    if (year && item.year !== year) return false;
    return matchesNonYearFilters(item, values);
  });

  filtered = sortData(filtered, sort);

  state.filtered = filtered;

  renderKPIs(filtered);
  renderCoreCharts(filtered);
  renderTermsChart();
  renderConceptCharts();
  renderResults();
}

function sortData(items, sort) {
  const arr = [...items];

  if (sort === "oldest") {
    return arr.sort((a, b) => (a.year || 0) - (b.year || 0) || String(a.title).localeCompare(String(b.title)));
  }
  if (sort === "title_az") {
    return arr.sort((a, b) => String(a.title).localeCompare(String(b.title)));
  }
  if (sort === "title_za") {
    return arr.sort((a, b) => String(b.title).localeCompare(String(a.title)));
  }
  // newest (default)
  return arr.sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.title).localeCompare(String(b.title)));
}

// ------------------------------------------------------------
// L1 — KPI LAYER
// ------------------------------------------------------------

function renderKPIs(items) {
  const total = items.length;
  const g20 = items.filter(d => d.org === "G20").length;
  const g7 = items.filter(d => d.org === "G7").length;
  const other = items.filter(d => d.type === "other").length;

  const years = items.map(d => d.year).filter(Boolean);
  const yearMin = years.length ? Math.min(...years) : "—";
  const yearMax = years.length ? Math.max(...years) : "—";

  if (els.kpiTotal) els.kpiTotal.textContent = formatNumber(total);
  if (els.kpiG20) els.kpiG20.textContent = formatNumber(g20);
  if (els.kpiG7) els.kpiG7.textContent = formatNumber(g7);
  if (els.kpiOther) els.kpiOther.textContent = formatNumber(other);
  if (els.kpiYears) els.kpiYears.textContent = `${yearMin}–${yearMax}`;
}

// ------------------------------------------------------------
// L1/L2 — CORE CHARTS (year, type, org, other-breakdown)
// ------------------------------------------------------------

function renderCoreCharts(items) {
  renderYearChart(items);
  renderTypeChart(items);
  renderOrgChart(items);
  renderOtherChart(items);
}

function renderYearChart(items) {
  if (!els.yearChart) return;
  destroyChart("year");

  const entries = sortEntriesNumeric(countBy(items, d => d.year).entries());

  state.charts.year = new Chart(els.yearChart, {
    type: "line",
    data: {
      labels: entries.map(([year]) => year),
      datasets: [{
        label: "Documents",
        data: entries.map(([, count]) => count),
        borderColor: "#163b73",
        backgroundColor: "#163b73",
        tension: 0.25,
        pointRadius: 1.6,
        borderWidth: 2,
        fill: false
      }]
    },
    options: baseChartOptions({
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 14 } },
        y: { beginAtZero: true }
      }
    })
  });
}

function renderTypeChart(items) {
  if (!els.typeChart) return;
  destroyChart("type");

  const entries = [...countBy(items, d => d.type).entries()].sort((a, b) => b[1] - a[1]);

  state.charts.type = new Chart(els.typeChart, {
    type: "bar",
    data: {
      labels: entries.map(([type]) => type),
      datasets: [{
        label: "Documents",
        data: entries.map(([, count]) => count),
        backgroundColor: "#2f6da8",
        borderRadius: 4
      }]
    },
    options: baseChartOptions({
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { maxRotation: 0, autoSkip: false } },
        y: { beginAtZero: true }
      }
    })
  });
}

function renderOrgChart(items) {
  if (!els.orgChart) return;
  destroyChart("org");

  const g20 = items.filter(d => d.org === "G20").length;
  const g7 = items.filter(d => d.org === "G7").length;

  state.charts.org = new Chart(els.orgChart, {
    type: "doughnut",
    data: {
      labels: ["G20", "G7"],
      datasets: [{
        data: [g20, g7],
        backgroundColor: ["#163b73", "#9aadc4"],
        borderColor: "#ffffff",
        borderWidth: 2
      }]
    },
    options: baseChartOptions({
      cutout: "68%",
      radius: "82%",
      plugins: { legend: { position: "bottom", labels: { boxWidth: 10, usePointStyle: true } } }
    })
  });
}

function renderOtherChart(items) {
  if (!els.otherChart) return;
  destroyChart("other");

  const buckets = { institutional: 0, technical: 0, procedural: 0, unspecified: 0 };

  for (const d of items) {
    if (d.type === "other") {
      const key = buckets.hasOwnProperty(d.subtype) ? d.subtype : "unspecified";
      buckets[key]++;
    }
  }

  state.charts.other = new Chart(els.otherChart, {
    type: "bar",
    data: {
      labels: Object.keys(buckets),
      datasets: [{
        label: "OTHER breakdown",
        data: Object.values(buckets),
        backgroundColor: "#6b8fb9",
        borderRadius: 4
      }]
    },
    options: baseChartOptions({
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true } }
    })
  });
}

// ------------------------------------------------------------
// L3 — TOPIC EVOLUTION (con filtro de entidades + canonicalización)
// ------------------------------------------------------------

function tokenizeTitle(title) {
  return normalizeText(title)
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map(w => w.trim())
    .filter(Boolean)
    .map(w => CANONICAL_TERMS.get(w) || w)
    .filter(w => {
      if (STOPWORDS.has(w)) return false;
      if (ENTITY_STOPWORDS.has(w)) return false;
      if (w.length < 4) return false;
      if (/^\d+$/.test(w)) return false;
      return true;
    });
}

function tfidfScore(term) {
  if (!state.tfidf) return null;
  return state.tfidf.get(term) ?? null;
}

function extractTopTerms(items, limit = 14) {
  const counts = new Map();

  for (const item of items) {
    for (const word of tokenizeTitle(item.title)) {
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }

  return [...counts.entries()]
    .map(([term, count]) => ({
      term,
      count,
      // Si hay TF-IDF disponible, se usa como criterio de orden secundario
      // para priorizar términos distintivos sobre términos solo frecuentes.
      score: (tfidfScore(term) ?? 0) * 0.001 + count
    }))
    .sort((a, b) => b.score - a.score || a.term.localeCompare(b.term))
    .slice(0, limit);
}

function getTermMatches(items, term, limit = 10) {
  if (!term) return [];

  const matches = [];
  for (const item of items) {
    const occurrences = tokenizeTitle(item.title).filter(t => t === term).length;
    if (occurrences > 0) {
      matches.push({ occurrences, title: item.title, type: item.type, year: item.year, org: item.org });
    }
  }

  return matches
    .sort((a, b) => b.occurrences - a.occurrences || String(a.title).localeCompare(String(b.title)))
    .slice(0, limit);
}

function renderTermsChart() {
  if (!els.termsChart) return;
  destroyChart("terms");

  const base = getBaseFilteredExcludingYear();
  const selectedYear = els.termsYearSelect?.value ? Number(els.termsYearSelect.value) : null;
  const items = selectedYear ? base.filter(d => d.year === selectedYear) : base;

  const terms = extractTopTerms(items, 14);
  const stillVisible = terms.some(d => d.term === state.selectedTopTerm);
  if (!stillVisible) state.selectedTopTerm = null;

  state.charts.terms = new Chart(els.termsChart, {
    type: "bar",
    data: {
      labels: terms.map(d => d.term),
      datasets: [{
        label: "Frequency",
        data: terms.map(d => d.count),
        backgroundColor: "#163b73",
        hoverBackgroundColor: "#1d4f91",
        borderRadius: 3,
        barThickness: 12,
        categoryPercentage: 0.72,
        barPercentage: 0.78
      }]
    },
    options: baseChartOptions({
      indexAxis: "y",
      interaction: { mode: "nearest", axis: "y", intersect: false },
      onHover: (event, _els, chart) => {
        const points = chart.getElementsAtEventForMode(event, "nearest", { intersect: false, axis: "y" }, true);
        chart.canvas.style.cursor = points.length ? "pointer" : "default";
      },
      onClick: (event, _els, chart) => {
        const points = chart.getElementsAtEventForMode(event, "nearest", { intersect: false, axis: "y" }, true);
        if (!points.length) return;
        const term = terms[points[0].index]?.term;
        if (!term) return;
        state.selectedTopTerm = term;
        renderTermDetail(items, term);
      },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { afterBody: () => "Click to read matching titles" } }
      },
      scales: {
        x: { beginAtZero: true },
        y: { ticks: { autoSkip: false, font: { size: 11 } } }
      }
    })
  });

  renderTermDetail(items, state.selectedTopTerm);
}

function renderTermDetail(items, term) {
  if (!els.termDetail || !els.termDetailTitle || !els.termDetailMeta || !els.termDetailList) return;

  if (!term) {
    els.termDetailTitle.textContent = "Select a term";
    els.termDetailMeta.textContent = "Click a bar above to inspect up to 10 matching document titles.";
    els.termDetailList.innerHTML = "";
    els.termDetail.classList.remove("active");
    return;
  }

  const matches = getTermMatches(items, term, 10);

  els.termDetailTitle.textContent = `Titles containing "${term}"`;
  els.termDetailMeta.textContent = `${matches.length} title${matches.length === 1 ? "" : "s"} shown.`;

  if (!matches.length) {
    els.termDetailList.innerHTML = `<div class="term-detail-empty">No matching titles under the current filters.</div>`;
    els.termDetail.classList.add("active");
    return;
  }

  els.termDetailList.innerHTML = matches.map((item, index) => `
    <article class="term-title-item">
      <div>
        <span class="term-title-index">${index + 1}</span>
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.org || "")} · ${escapeHtml(item.type || "Unknown")} · ${escapeHtml(item.year || "")} · ${item.occurrences} occurrence${item.occurrences === 1 ? "" : "s"}</p>
      </div>
    </article>
  `).join("");

  els.termDetail.classList.add("active");
}

// ------------------------------------------------------------
// L4 — CONCEPT REGIMES (densidad por año)
// ------------------------------------------------------------

function computeConceptDensity(items) {
  const years = [...new Set(items.map(d => d.year).filter(Boolean))].sort((a, b) => a - b);
  const conceptNames = Object.keys(CONCEPT_SIGNALS);

  const totalsByYear = new Map(years.map(y => [y, items.filter(d => d.year === y).length]));

  const density = {};
  for (const concept of conceptNames) {
    density[concept] = years.map(year => {
      const total = totalsByYear.get(year) || 0;
      if (!total) return 0;

      const keywords = CONCEPT_SIGNALS[concept];
      const matches = items.filter(d => {
        if (d.year !== year) return false;
        const title = normalizeText(d.title);
        return keywords.some(k => title.includes(normalizeText(k)));
      }).length;

      return matches / total;
    });
  }

  return { years, conceptNames, density };
}

function renderConceptCharts(items) {
  renderConceptDensityChart(items);
  renderRegimeStepChart(items);
}

function renderConceptDensityChart(items) {
  if (!els.conceptChart) return;
  destroyChart("concept");

  const { years, conceptNames, density } = computeConceptDensity(items);

  state.charts.concept = new Chart(els.conceptChart, {
    type: "line",
    data: {
      labels: years,
      datasets: conceptNames.map(concept => ({
        label: concept.replace(/_/g, " "),
        data: density[concept],
        borderColor: CONCEPT_COLORS[concept],
        backgroundColor: CONCEPT_COLORS[concept],
        tension: 0.28,
        pointRadius: 1.6,
        borderWidth: 2
      }))
    },
    options: baseChartOptions({
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 10, usePointStyle: true } },
        tooltip: {
          callbacks: {
            label: ctx => `${ctx.dataset.label}: ${(ctx.parsed.y * 100).toFixed(0)}% of docs that year`
          }
        }
      },
      scales: {
        x: { ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 14 } },
        y: { beginAtZero: true, ticks: { callback: v => `${Math.round(v * 100)}%` } }
      }
    })
  });
}

// ------------------------------------------------------------
// L5 — REGIME DETECTION (régimen dominante + transiciones)
// ------------------------------------------------------------

function computeDominantRegimes(items) {
  const { years, conceptNames, density } = computeConceptDensity(items);

  const dominant = years.map((year, i) => {
    let best = null;
    let bestScore = 0;

    for (const concept of conceptNames) {
      const score = density[concept][i];
      if (score > bestScore) {
        bestScore = score;
        best = concept;
      }
    }

    return { year, regime: bestScore > 0 ? best : "none" };
  });

  const shifts = [];
  for (let i = 1; i < dominant.length; i++) {
    if (dominant[i].regime !== dominant[i - 1].regime) {
      shifts.push(dominant[i].year);
    }
  }

  return { years, dominant, shifts, conceptNames };
}

function renderRegimeStepChart(items) {
  if (!els.regimeChart) return;
  destroyChart("regime");

  const { years, dominant, shifts, conceptNames } = computeDominantRegimes(items);
  const labels = ["none", ...conceptNames];
  const indexOf = name => labels.indexOf(name);

  state.charts.regime = new Chart(els.regimeChart, {
    type: "line",
    data: {
      labels: years,
      datasets: [{
        label: "Dominant regime",
        data: dominant.map(d => indexOf(d.regime)),
        stepped: true,
        borderColor: "#163b73",
        backgroundColor: years.map(y => shifts.includes(y) ? "#b3493f" : "#163b73"),
        pointRadius: years.map(y => shifts.includes(y) ? 5 : 2),
        pointBackgroundColor: years.map(y => shifts.includes(y) ? "#b3493f" : "#163b73"),
        borderWidth: 2
      }]
    },
    options: baseChartOptions({
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => {
              const regime = labels[ctx.parsed.y];
              const year = ctx.label;
              const isShift = shifts.includes(Number(year));
              return isShift ? `${regime.replace(/_/g, " ")} (regime shift)` : regime.replace(/_/g, " ");
            }
          }
        }
      },
      scales: {
        x: { ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 14 } },
        y: {
          ticks: {
            stepSize: 1,
            callback: v => (labels[v] || "").replace(/_/g, " ")
          },
          min: 0,
          max: labels.length - 1
        }
      }
    })
  });
}

// ------------------------------------------------------------
// RESULTS LIST + PAGINATION
// ------------------------------------------------------------

function renderResults() {
  if (!els.resultsList) return;

  const shown = state.filtered.slice(0, state.visibleCount);

  if (els.resultCount) {
    els.resultCount.textContent = `${formatNumber(state.filtered.length)} documents found`;
  }

  if (!shown.length) {
    els.resultsList.innerHTML = `<div class="empty-state">No documents match the selected filters.</div>`;
    if (els.loadMore) els.loadMore.style.display = "none";
    return;
  }

  els.resultsList.innerHTML = shown.map(item => `
    <div class="doc-item">
      <strong>${escapeHtml(item.title)}</strong>
      <div class="meta">
        ${escapeHtml(item.year || "")} · ${escapeHtml(item.org || "")} · ${escapeHtml(item.type || "")}${item.subtype ? ` · ${escapeHtml(item.subtype)}` : ""}
      </div>
    </div>
  `).join("");

  if (els.loadMore) {
    els.loadMore.style.display = state.filtered.length > state.visibleCount ? "inline-flex" : "none";
  }
}

// ------------------------------------------------------------
// TF-IDF NORMALIZATION
// ------------------------------------------------------------
// La forma exacta de g20_tfidf.json no estaba especificada, así que se
// soportan 3 formatos comunes. Si ninguno calza, se ignora sin romper
// el ranking de términos (cae a frecuencia cruda).

function normalizeTfidf(raw) {
  if (!raw) return null;

  try {
    // Formato 1: objeto plano { "trade": 4.21, "climate": 3.8, ... }
    if (!Array.isArray(raw) && typeof raw === "object") {
      const values = Object.values(raw);
      if (values.every(v => typeof v === "number")) {
        return new Map(Object.entries(raw));
      }
    }

    // Formato 2: arreglo [{ term, score }, ...]
    if (Array.isArray(raw) && raw.length && raw[0].term !== undefined) {
      return new Map(raw.map(d => [normalizeText(d.term), d.score ?? d.tfidf ?? 0]));
    }

    // Formato 3: mapa por año { "2020": { "trade": 3.1, ... }, ... }
    // Se agrega (suma) a un mapa global de término -> score.
    if (!Array.isArray(raw) && typeof raw === "object") {
      const merged = new Map();
      let looksLikeYearMap = true;

      for (const [key, value] of Object.entries(raw)) {
        if (typeof value !== "object" || value === null) {
          looksLikeYearMap = false;
          break;
        }
        for (const [term, score] of Object.entries(value)) {
          if (typeof score !== "number") { looksLikeYearMap = false; break; }
          merged.set(term, (merged.get(term) || 0) + score);
        }
      }

      if (looksLikeYearMap) return merged;
    }
  } catch (err) {
    console.warn("Could not parse g20_tfidf.json, falling back to raw frequency.", err);
  }

  return null;
}

// ------------------------------------------------------------
// BOOTSTRAP
// ------------------------------------------------------------

chartDefaults();

init().catch(error => {
  console.error(error);
  if (els.resultsList) {
    els.resultsList.innerHTML = `<div class="empty-state">Could not load the documents dataset. Check that g20_clean_final.json is reachable.</div>`;
  }
});