/*
 * Datenaufnahme für PCAF: liest Kennzahlen aus verstreuten Kundendokumenten
 * (Kreditakte, Jahresabschluss, Nachhaltigkeitsbericht, Energierechnung),
 * führt sie zu einem Datensatz zusammen, prüft sie und übergibt sie an den
 * PCAF-Rechenkern (engine.js).
 *
 * Zwei Wege liefern Fundstellen im selben Format:
 *   1. Regelbasiert (extractRules): Muster für typische Formulierungen, läuft offline.
 *   2. KI (in datenaufnahme.html): ein Sprachmodell liefert Fundstellen nach
 *      EXTRACTION_SCHEMA; groundCandidates() verwirft jede Fundstelle, deren
 *      Zitat nicht wörtlich im Dokument steht.
 * Gerechnet wird immer regelbasiert im PCAF-Kern, nie im Sprachmodell.
 *
 * Läuft im Browser (window.PCAFIntake) und in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"));
  else root.PCAFIntake = factory(root.PCAF);
})(typeof self !== "undefined" ? self : this, function (PCAF) {
  "use strict";

  // ---------- Datenmodell ----------
  const FIELDS = {
    kreditnehmer:   { label: "Kreditnehmer", label_en: "Borrower",                   kind: "text" },
    anlageklasse:   { label: "Anlageklasse", label_en: "Asset class",                   kind: "text" },
    nace:           { label: "Branche (NACE)", label_en: "Sector (NACE)",                  kind: "text" },
    ausstehend_eur: { label: "Ausstehender Betrag", label_en: "Outstanding amount",             kind: "eur" },
    bilanzsumme_eur:{ label: "Bilanzsumme", label_en: "Total assets",                     kind: "eur" },
    marktkap_eur:   { label: "Marktkapitalisierung", label_en: "Market capitalisation",            kind: "eur" },
    finanzschulden_eur: { label: "Finanzverbindlichkeiten", label_en: "Financial debt",     kind: "eur" },
    umsatz_eur:     { label: "Umsatz", label_en: "Revenue",                          kind: "eur" },
    scope1_t:       { label: "Scope-1-Emissionen", label_en: "Scope 1 emissions",              kind: "t" },
    scope2_t:       { label: "Scope-2-Emissionen (standortbasiert)", label_en: "Scope 2 emissions (location-based)", kind: "t" },
    verifiziert:    { label: "Emissionen extern geprüft", label_en: "Emissions externally verified",       kind: "text" },
    strom_mwh:      { label: "Stromverbrauch", label_en: "Electricity consumption",                  kind: "mwh" },
    gas_mwh:        { label: "Gasverbrauch", label_en: "Gas consumption",                    kind: "mwh" },
    diesel_l:       { label: "Dieselverbrauch", label_en: "Diesel consumption",                 kind: "liter" },
  };
  const FIELD_KEYS = Object.keys(FIELDS);

  // ---------- Zahlen und Einheiten ----------
  /** Deutsche und englische Zahlenschreibweise: 1.234.567 / 1.234,5 / 38,4 / 1,234.5 */
  function parseNumber(s) {
    let t = String(s ?? "").replace(/[\s  ']/g, "");
    if (!/\d/.test(t)) return null;
    if (t.includes(",") && t.includes(".")) {
      t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
    } else if (t.includes(",")) {
      t = /^-?\d{1,3}(,\d{3})+$/.test(t) && !/,\d{1,2}$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) {
      t = t.replace(/\./g, "");
    }
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }

  const UNIT_FACTORS = {
    eur: [[/^(mrd\.?|milliarden)/i, 1e9], [/^(mio\.?|millionen)/i, 1e6], [/^(teur|tsd\.?|tausend|k€)/i, 1e3], [/^(€|eur)/i, 1]],
    mwh: [[/^gwh/i, 1000], [/^mwh/i, 1], [/^kwh/i, 0.001]],
    t:   [[/^(kt|tsd\.?\s*t)/i, 1000], [/^(t|tonnen)/i, 1], [/^kg/i, 0.001]],
    liter: [[/^(m³|m3)/i, 1000], [/^(l|liter)$/i, 1]],
  };
  /** Rechnet einen Wert in die Basiseinheit des Feldes um (€, MWh, t CO2e). */
  function normalize(field, value, unit) {
    const kind = FIELDS[field]?.kind;
    if (kind === "text") return { value: String(value).trim(), unitNote: "" };
    const n = typeof value === "number" ? value : parseNumber(value);
    if (n === null) return null;
    const u = String(unit ?? "").trim();
    const table = UNIT_FACTORS[kind];
    const hit = table.find(([re]) => re.test(u));
    if (!hit) return null;
    return { value: n * hit[1], unitNote: hit[1] === 1 ? "" : `${u} → ×${hit[1]}` };
  }

  // ---------- Branche ----------
  const NACE_KEYWORDS = [
    [/spedition|logistik|transport|frächter/i, "H"], [/beton|zement|ziegel|baustoff|glas/i, "C23"],
    [/hotel|gasthof|gastronomie|beherbergung/i, "I"], [/molkerei|lebensmittel|bäckerei|backwaren/i, "C10"],
    [/stahl|gießerei|metall/i, "C24"], [/maschinenbau|anlagenbau/i, "C28"], [/energieversorg|fernwärme|kraftwerk/i, "D"],
    [/baumeister|hochbau|tiefbau/i, "F"], [/großhandel|einzelhandel|handelshaus/i, "G"], [/software|it-dienst/i, "J"],
    [/immobilien|wohnbau/i, "L"], [/landwirtschaft|agrar/i, "A"], [/ingenieurbüro|beratung/i, "M"],
  ];
  /** NACE-Code (z. B. „C23.51“, „H 49.41“) auf die Branchen des Rechners abbilden. */
  function naceToSector(code) {
    const m = String(code ?? "").toUpperCase().match(/([A-U])\s*(\d{2})?/);
    if (!m) return null;
    const [, letter, two] = m;
    if (letter === "C" && two && PCAF.SECTORS["C" + two]) return "C" + two;
    if (PCAF.SECTORS[letter]) return letter;
    return null;
  }

  // ---------- Regelbasierte Extraktion ----------
  const NUM = String.raw`(\d{1,3}(?:[.\s ]\d{3})+(?:,\d+)?|\d+(?:,\d+)?)`;
  const EUR_U = String.raw`(Mrd\.?\s*(?:€|EUR)|Mio\.?\s*(?:€|EUR)|TEUR|Tsd\.?\s*(?:€|EUR)|€|EUR)`;
  const E_U = String.raw`(GWh|MWh|kWh)`;
  const T_U = String.raw`(kt|t|Tonnen|kg)\s*CO\s?(?:2|₂)(?:e|-?Äq\.?|-?eq)?`;
  const GAP = String.raw`[^\n]{0,60}?`;

  const RULES = [
    { field: "ausstehend_eur", re: new RegExp(String.raw`(?:aushaftend|ausstehend|Obligo|Inanspruchnahme|Buchwert der Position)${GAP}${NUM}\s*${EUR_U}`, "gi") },
    { field: "bilanzsumme_eur", re: new RegExp(String.raw`Bilanzsumme${GAP}${NUM}\s*${EUR_U}`, "gi") },
    { field: "marktkap_eur", re: new RegExp(String.raw`(?:Markt|Börsen)kapitalisierung${GAP}${NUM}\s*${EUR_U}`, "gi") },
    { field: "finanzschulden_eur", re: new RegExp(String.raw`(?:Finanzverbindlichkeiten|Bruttofinanzverschuldung)${GAP}${NUM}\s*${EUR_U}`, "gi") },
    { field: "umsatz_eur", re: new RegExp(String.raw`(?:Umsatzerlöse|Nettoumsatz|Umsatz)${GAP}${NUM}\s*${EUR_U}`, "gi") },
    { field: "scope1_t", re: new RegExp(String.raw`Scope[\s-]*1${GAP}${NUM}\s*${T_U}`, "gi") },
    { field: "scope2_t", re: new RegExp(String.raw`Scope[\s-]*2[^\n]{0,40}?(?:standortbasiert|location[\s-]based)${GAP}${NUM}\s*${T_U}`, "gi") },
    { field: "strom_mwh", re: new RegExp(String.raw`(?:Stromverbrauch|Wirkarbeit|Strombezug|Elektrizität)${GAP}${NUM}\s*${E_U}`, "gi") },
    { field: "diesel_l", re: new RegExp(String.raw`Diesel(?:verbrauch)?${GAP}${NUM}\s*(Liter|l|m³|m3)(?![a-zäöü])`, "gi") },
    { field: "gas_mwh", re: new RegExp(String.raw`(?:Erdgasverbrauch|Gasverbrauch|Erdgas)${GAP}${NUM}\s*${E_U}`, "gi") },
  ];

  function lineAround(text, start, end) {
    const a = text.lastIndexOf("\n", start) + 1;
    let b = text.indexOf("\n", end);
    if (b < 0) b = text.length;
    return { start: a, end: b, quote: text.slice(a, b).trim() };
  }

  function yearOf(text) {
    const m = String(text).match(/(?:Geschäftsjahr|Berichtsjahr|Abrechnungszeitraum|Stichtag|GJ)[^\n\d]{0,20}(?:\d{1,2}\.\d{1,2}\.)?(20\d{2})/i);
    return m ? Number(m[1]) : null;
  }

  /** Bezugsjahr einer Zeile, sonst des Dokuments. */
  function lineYear(line, docYear) {
    const kw = yearOf(line);
    if (kw) return kw;
    const m = String(line).match(/\b(20\d{2})\b(?!\s*\/)/);
    return m ? Number(m[1]) : docYear;
  }

  /** Regelbasierte Fundstellen aus einem Dokument. */
  function extractRules(doc) {
    const text = doc.text;
    const docYear = doc.year ?? yearOf(text);
    const out = [];
    const push = (field, raw, unit, idx, len) => {
      const norm = normalize(field, raw, unit);
      if (!norm) return;
      const ctx = lineAround(text, idx, idx + len);
      out.push({ field, value: norm.value, raw: unit ? `${raw} ${unit}` : String(raw), unitNote: norm.unitNote,
        docId: doc.id, quote: ctx.quote, start: ctx.start, end: ctx.end, year: FIELDS[field].kind === "text" ? docYear : lineYear(ctx.quote, docYear), via: "Regel" });
    };
    for (const { field, re } of RULES) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) push(field, m[1], m[2], m.index, m[0].length);
    }
    // Scope 2 ohne Angabe der Methode: nur nehmen, wenn kein standortbasierter Wert gefunden wurde
    if (!out.some((c) => c.field === "scope2_t")) {
      const re = new RegExp(String.raw`Scope[\s-]*2(?![^\n]{0,40}marktbasiert)${GAP}${NUM}\s*${T_U}`, "gi");
      let m;
      while ((m = re.exec(text))) push("scope2_t", m[1], m[2], m.index, m[0].length);
    }
    // Kreditnehmer
    const name = text.match(/^(?:Kreditnehmer|Kunde|Emittent|Unternehmen|Firma)\s*:\s*(.+)$/im);
    if (name) push("kreditnehmer", name[1].trim(), "", name.index, name[0].length);
    // NACE
    const nace = text.match(/NACE[^\w\n]{0,12}([A-U]\s?\d{2}(?:\.\d{1,2})?|[A-U]\b)/i);
    if (nace) {
      const key = naceToSector(nace[1]);
      if (key) push("nace", key, "", nace.index, nace[0].length);
    } else {
      for (const [re, key] of NACE_KEYWORDS) {
        const m = text.match(re);
        if (m && doc.kind === "kreditakte") { push("nace", key, "", m.index, m[0].length); break; }
      }
    }
    // Anlageklasse
    const listed = text.match(/börsennotiert|Aktie(?:n)?\b|Anleihe|ISIN/i);
    if (doc.kind === "kreditakte") {
      if (listed) push("anlageklasse", "boersennotiert", "", listed.index, listed[0].length);
      else {
        const k = text.match(/Kredit|Darlehen|Betriebsmittel|Investitionsfinanzierung/i);
        if (k) push("anlageklasse", "kredit", "", k.index, k[0].length);
      }
    }
    // Prüfung der Emissionsdaten
    const neg = text.match(/nicht (?:extern )?(?:geprüft|verifiziert)|ohne externe Prüfung/i);
    const pos = text.match(/(?:begrenzte|hinreichende)r? Prüfsicherheit|limited assurance|reasonable assurance|extern (?:geprüft|verifiziert)/i);
    if (neg) push("verifiziert", "nein", "", neg.index, neg[0].length);
    else if (pos) push("verifiziert", "ja", "", pos.index, pos[0].length);
    return out;
  }

  // ---------- KI-Fundstellen prüfen ----------
  const squash = (s) => String(s).replace(/\s+/g, " ").trim();
  /** Behält nur KI-Fundstellen, deren Zitat wörtlich im angegebenen Dokument steht. */
  function groundCandidates(items, docs) {
    const byId = Object.fromEntries(docs.map((d) => [d.id, d]));
    const kept = [], rejected = [];
    for (const it of items) {
      const doc = byId[it.doc_id];
      const reason = !FIELDS[it.field] ? "unbekanntes Feld"
        : !doc ? "unbekanntes Dokument"
        : !it.quote || !squash(doc.text).includes(squash(it.quote)) ? "Zitat steht nicht im Dokument"
        : null;
      let norm = null;
      if (!reason) {
        const value = it.field === "nace" ? naceToSector(it.value) : it.value;
        norm = value === null ? null : normalize(it.field, value, it.unit);
      }
      if (reason || !norm) { rejected.push({ ...it, reason: reason || "Wert oder Einheit nicht lesbar" }); continue; }
      // Position des Zitats für die Markierung
      const idx = doc.text.indexOf(it.quote.trim());
      kept.push({ field: it.field, value: norm.value, raw: `${it.value} ${it.unit ?? ""}`.trim(), unitNote: norm.unitNote,
        docId: doc.id, quote: it.quote.trim(), start: idx >= 0 ? idx : null, end: idx >= 0 ? idx + it.quote.trim().length : null,
        year: it.year ?? doc.year ?? yearOf(doc.text), via: "KI" });
    }
    return { kept, rejected };
  }

  // ---------- Zusammenführen ----------
  const SOURCE_RANK = { kreditakte: 4, nachhaltigkeit: 3, jahresabschluss: 3, energie: 2, sonstiges: 1 };
  const PREFERRED_SOURCE = {
    diesel_l: "sonstiges",
    ausstehend_eur: "kreditakte", anlageklasse: "kreditakte", nace: "kreditakte", kreditnehmer: "kreditakte",
    scope1_t: "nachhaltigkeit", scope2_t: "nachhaltigkeit", verifiziert: "nachhaltigkeit",
    strom_mwh: "energie", gas_mwh: "energie",
  };

  /** Führt Fundstellen je Feld zusammen und markiert Widersprüche. */
  function mergeCandidates(cands, docs) {
    const kindOf = Object.fromEntries(docs.map((d) => [d.id, d.kind]));
    const titleOf = Object.fromEntries(docs.map((d) => [d.id, d.title]));
    const merged = {};
    for (const key of FIELD_KEYS) {
      const list = cands.filter((c) => c.field === key).map((c) => ({ ...c, docTitle: titleOf[c.docId] ?? c.docId }));
      if (!list.length) continue;
      const score = (c) => (c.year ?? 0) * 100 + (PREFERRED_SOURCE[key] === kindOf[c.docId] ? 10 : 0) + (SOURCE_RANK[kindOf[c.docId]] ?? 0);
      const sorted = [...list].sort((a, b) => score(b) - score(a));
      const chosen = sorted[0];
      const differs = (a, b) => (typeof a.value === "number" && typeof b.value === "number")
        ? Math.abs(a.value - b.value) / Math.max(Math.abs(a.value), Math.abs(b.value), 1e-9) > 0.02
        : String(a.value) !== String(b.value);
      const alternatives = sorted.slice(1).filter((c) => differs(c, chosen));
      merged[key] = { ...chosen, alternatives, conflict: alternatives.length > 0, sources: list.length };
    }
    return merged;
  }

  // ---------- Prüfregeln ----------
  /** Plausibilitätsprüfungen auf dem zusammengeführten Datensatz. */
  function validate(merged, lang = "de") {
    const issues = [];
    const en = lang === "en";
    const T = (d, e) => (en ? e : d);
    const L = (k) => (en ? FIELDS[k].label_en : FIELDS[k].label);
    const f = (val, k) => fmt(val, k, lang);
    const v = (k) => merged[k]?.value;
    const add = (level, field, text) => issues.push({ level, field, text });

    for (const [k, m] of Object.entries(merged)) {
      if (m.conflict) {
        const alt = m.alternatives.map((a) => `${f(a.value, k)} (${a.docTitle ?? a.docId}${a.year ? ", " + a.year : ""})`).join("; ");
        add("pruefen", k, T(
          `${L(k)}: widersprüchliche Angaben. Gewählt: ${f(m.value, k)} aus „${m.docTitle ?? m.docId}“${m.year ? " (" + m.year + ")" : ""}, weil neuer bzw. fachlich passender; außerdem gefunden: ${alt}.`,
          `${L(k)}: conflicting figures. Chosen: ${f(m.value, k)} from “${m.docTitle ?? m.docId}”${m.year ? " (" + m.year + ")" : ""}, because it is newer or the better source; also found: ${alt}.`));
      }
    }
    if (!merged.ausstehend_eur) add("fehlt", "ausstehend_eur", T("Kein ausstehender Betrag gefunden. Ohne ihn ist keine Berechnung möglich.", "No outstanding amount found. Without it, nothing can be calculated."));
    if (!merged.nace) add("fehlt", "nace", T("Keine Branche gefunden. Sie wird für Schätzungen (Score 4–5) gebraucht.", "No sector found. It is needed for estimates (score 4–5)."));
    const listed = v("anlageklasse") === "boersennotiert";
    if (listed && !(v("marktkap_eur") > 0)) add("fehlt", "marktkap_eur", T("Börsennotiert, aber keine Marktkapitalisierung: EVIC kann nicht gebildet werden.", "Listed, but no market capitalisation: EVIC cannot be calculated."));
    if (!listed && !(v("bilanzsumme_eur") > 0)) add("fehlt", "bilanzsumme_eur", T("Keine Bilanzsumme: Zurechnungsfaktor fehlt, nur Score 5 möglich.", "No total assets: attribution factor missing, only score 5 possible."));
    if (merged.scope1_t && !merged.scope2_t) add("pruefen", "scope2_t", T("Nur Scope 1 gefunden. PCAF verlangt Scope 1 und 2; Scope 2 fehlt in der Summe.", "Only scope 1 found. PCAF requires scope 1 and 2; scope 2 is missing from the total."));
    if (merged.scope2_t && !merged.scope1_t) add("pruefen", "scope1_t", T("Nur Scope 2 gefunden. Scope 1 fehlt in der Summe.", "Only scope 2 found. Scope 1 is missing from the total."));
    if ((merged.scope1_t || merged.scope2_t) && !merged.verifiziert) add("info", "verifiziert", T("Kein Prüfvermerk gefunden: als nicht geprüft gewertet (Score 2 statt 1).", "No assurance statement found: treated as not verified (score 2 instead of 1)."));

    // Plausibilität gegen Branchenwerte
    const sector = PCAF.SECTORS[v("nace")];
    const rev = v("umsatz_eur");
    const em = (v("scope1_t") ?? 0) + (v("scope2_t") ?? 0);
    if (sector && rev > 0 && em > 0) {
      const ratio = em / ((rev / 1e6) * sector.revEF);
      const fac = ratio > 1 ? ratio.toFixed(0) : (1 / ratio).toFixed(0);
      if (ratio > 10 || ratio < 0.1) add("pruefen", "scope1_t", T(`Emissionen je Mio. € Umsatz weichen um Faktor ${fac} vom Branchenwert ab. Einheit prüfen (kg statt t?).`, `Emissions per EUR m revenue differ from the sector value by a factor of ${fac}. Check the unit (kg instead of t?).`));
    }
    const energyKeys = ["strom_mwh", "gas_mwh", "diesel_l"].filter((k) => merged[k]);
    if (energyKeys.length && !(merged.scope1_t || merged.scope2_t)) {
      const relevant = ["strom_mwh", "gas_mwh", ...(["H", "F", "A"].includes(v("nace")) ? ["diesel_l"] : [])];
      const missing = relevant.filter((k) => !merged[k]).map(L);
      if (missing.length) add("info", energyKeys[0], T(`Die Berechnung über den Energieverbrauch (Option 2a) nutzt nur die gefundenen Energieträger. Nicht gefunden: ${missing.join(", ")}. Fehlt ein relevanter Träger, sind die Emissionen zu niedrig.`, `The energy-based calculation (option 2a) only uses the energy sources found. Not found: ${missing.join(", ")}. If a relevant source is missing, emissions are too low.`));
    }
    const mwh = (v("strom_mwh") ?? 0) + (v("gas_mwh") ?? 0);
    if (rev > 0 && mwh > 0 && mwh / (rev / 1e6) > 20000) add("pruefen", "strom_mwh", T("Energieverbrauch je Mio. € Umsatz sehr hoch. Einheit prüfen (kWh statt MWh?).", "Energy use per EUR m revenue is very high. Check the unit (kWh instead of MWh?)."));
    if (merged.ausstehend_eur && v("bilanzsumme_eur") > 0 && !listed && v("ausstehend_eur") > v("bilanzsumme_eur"))
      add("pruefen", "ausstehend_eur", T("Ausstehender Betrag größer als die Bilanzsumme. Stichtage und Einheiten prüfen.", "Outstanding amount larger than total assets. Check reporting dates and units."));
    const ya = merged.ausstehend_eur?.year;
    const old = ["umsatz_eur", "bilanzsumme_eur", "scope1_t", "scope2_t", "strom_mwh", "gas_mwh", "diesel_l"]
      .filter((k) => merged[k]?.year && ya && ya - merged[k].year >= 2);
    if (old.length) add("info", old[0], T(
      `Veraltete Angaben (Stichtag der Position ${ya}): ${old.map((k) => `${L(k)} aus ${merged[k].year}`).join(", ")}. Aktuelle Werte beim Kunden anfordern.`,
      `Outdated figures (position date ${ya}): ${old.map((k) => `${L(k)} from ${merged[k].year}`).join(", ")}. Request current figures from the client.`));
    return issues;
  }

  // ---------- Übergabe an den PCAF-Kern ----------
  /** Baut aus dem (geprüften) Datensatz eine Zeile im Format des PCAF-Rechners. */
  function toLoanRow(merged, id = "N-1") {
    const v = (k) => merged[k]?.value;
    const listed = v("anlageklasse") === "boersennotiert";
    const hasEm = merged.scope1_t || merged.scope2_t;
    const evic = listed && v("marktkap_eur") > 0 ? v("marktkap_eur") + (v("finanzschulden_eur") ?? 0) : "";
    return {
      id, kreditnehmer: v("kreditnehmer") ?? id, nace: v("nace") ?? "",
      anlageklasse: listed ? "boersennotiert" : "kredit",
      ausstehend_eur: v("ausstehend_eur") ?? "",
      bilanzsumme_eur: listed ? "" : (v("bilanzsumme_eur") ?? ""),
      evic_eur: evic,
      umsatz_eur: v("umsatz_eur") ?? "",
      emissionen_t: hasEm ? Math.round(((v("scope1_t") ?? 0) + (v("scope2_t") ?? 0)) * 10) / 10 : "",
      verifiziert: hasEm ? (v("verifiziert") === "ja" ? "ja" : "nein") : "",
      strom_mwh: merged.strom_mwh ? Math.round(v("strom_mwh") * 10) / 10 : "",
      gas_mwh: merged.gas_mwh ? Math.round(v("gas_mwh") * 10) / 10 : "",
      diesel_l: merged.diesel_l ? Math.round(v("diesel_l")) : "",
    };
  }

  /** Ganze Kette: Dokumente → Fundstellen → Datensatz → Prüfungen → PCAF-Ergebnis. */
  function run(docs, extraCandidates = null, id = "N-1", lang = "de") {
    const cands = extraCandidates ?? docs.flatMap(extractRules);
    const merged = mergeCandidates(cands, docs);
    const issues = validate(merged, lang);
    const row = toLoanRow(merged, id);
    const result = PCAF.calcLoan(row, lang);
    // Vergleich: was die Bank nur mit der Kreditakte rechnen könnte
    const aktenDocs = docs.filter((d) => d.kind === "kreditakte");
    const baseRow = toLoanRow(mergeCandidates(cands.filter((c) => aktenDocs.some((d) => d.id === c.docId)), docs), id);
    const baseline = PCAF.calcLoan(baseRow, lang);
    return { candidates: cands, merged, issues, row, result, baseline };
  }

  // ---------- Formatierung ----------
  function fmt(value, field, lang = "de") {
    const kind = FIELDS[field]?.kind;
    const en = lang === "en";
    if (typeof value !== "number") return en ? ({ ja: "yes", nein: "no", kredit: "loan", boersennotiert: "listed" }[value] ?? String(value)) : String(value);
    const de = (n, d = 0) => n.toLocaleString(en ? "en-GB" : "de-AT", { maximumFractionDigits: d, minimumFractionDigits: d });
    if (kind === "eur") return en ? (value >= 1e6 ? `EUR ${de(value / 1e6, 2)}m` : `EUR ${de(value)}`) : (value >= 1e6 ? `${de(value / 1e6, 2)} Mio. €` : `${de(value)} €`);
    if (kind === "mwh") return `${de(value, 1)} MWh`;
    if (kind === "t") return `${de(value, 1)} t CO₂e`;
    if (kind === "liter") return `${de(value)} l`;
    return de(value, 2);
  }

  // ---------- Schema und Anweisung für den KI-Weg ----------
  const EXTRACTION_SCHEMA = {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            field: { type: "string", enum: FIELD_KEYS },
            value: { type: "string", description: "Wert genau wie im Dokument geschrieben, ohne Einheit (z. B. \"38,4\" oder \"1.284.500\"); bei Textfeldern der Text" },
            unit: { type: "string", enum: ["Mrd. €", "Mio. €", "TEUR", "€", "GWh", "MWh", "kWh", "kt", "t", "kg", "l", "m³", "text"] },
            doc_id: { type: "string" },
            quote: { type: "string", description: "Wörtliches Zitat aus dem Dokument (eine Zeile), das den Wert enthält" },
            year: { anyOf: [{ type: "integer" }, { type: "null" }], description: "Geschäfts- oder Abrechnungsjahr, auf das sich der Wert bezieht" },
          },
          required: ["field", "value", "unit", "doc_id", "quote", "year"],
          additionalProperties: false,
        },
      },
    },
    required: ["items"],
    additionalProperties: false,
  };

  const SYSTEM_PROMPT = `Du liest Unterlagen zu einem Firmenkunden einer Bank und extrahierst Kennzahlen für die Berechnung finanzierter Emissionen nach PCAF.

Gib für jede Kennzahl, die in einem Dokument steht, eine Fundstelle zurück: Feld, Wert wie geschrieben, Einheit, Dokument-ID, ein wörtliches Zitat der Zeile und das Bezugsjahr. Steht eine Kennzahl in mehreren Dokumenten, gib jede Fundstelle zurück; Widersprüche löst eine Person bei der Prüfung. Rechne nichts aus und schätze nichts: Was nicht dasteht, lässt du weg.

Felder:
- kreditnehmer: Firmenname (unit "text")
- anlageklasse: "kredit" für Kredite und nicht börsennotiertes Eigenkapital, "boersennotiert" für Aktien und Anleihen (unit "text")
- nace: NACE-Code wie im Dokument, z. B. "H 49.41" (unit "text")
- ausstehend_eur: aushaftender Betrag bzw. Buchwert der Position der Bank
- bilanzsumme_eur, umsatz_eur, marktkap_eur (Marktkapitalisierung), finanzschulden_eur (Finanzverbindlichkeiten)
- scope1_t, scope2_t: Treibhausgasemissionen; für Scope 2 den standortbasierten Wert nehmen, wenn beide angegeben sind. Scope 3 nicht erfassen.
- verifiziert: "ja", wenn die Emissionen extern geprüft sind (begrenzte oder hinreichende Prüfsicherheit), "nein", wenn ausdrücklich nicht geprüft (unit "text")
- strom_mwh, gas_mwh: Jahresverbrauch Strom und Erdgas
- diesel_l: Jahresverbrauch Diesel (Summe, nicht einzelne Fahrzeuge)

Das Zitat muss Zeichen für Zeichen im Dokument stehen.`;

  function buildUserMessage(docs) {
    return docs.map((d) => `<dokument id="${d.id}" art="${d.kind}" titel="${d.title}">\n${d.text}\n</dokument>`).join("\n\n");
  }

  // ---------- Beispielfälle (fiktiv) ----------
  const CASES = [
    {
      key: "spedition", title: "Traun Logistik GmbH", note: "KMU, Daten über Jahresabschluss, Energierechnungen und eine Excel-Liste verstreut", note_en: "SME, data scattered across annual accounts, energy bills and an Excel list",
      docs: [
        { id: "akte", kind: "kreditakte", title: "Auszug Kreditakte", title_en: "Credit file extract", text:
`Kreditnehmer: Traun Logistik GmbH (fiktiv)
Kundennummer 4471-022, Firmenbuch FN 000000x
Branche: Straßengüterverkehr, NACE H 49.41
Produkt: Investitionsfinanzierung Fuhrpark (Darlehen)
Stichtag 31.12.2025: aushaftend 4.350.000 €
Umsatz laut letzter Bilanzanalyse (GJ 2023): 36,9 Mio. €
Sicherheiten: Fahrzeuge, Bürgschaft Gesellschafter` },
        { id: "bilanz", kind: "jahresabschluss", title: "Jahresabschluss 2024 (Auszug)", title_en: "Annual accounts 2024 (extract)", text:
`Traun Logistik GmbH – Jahresabschluss zum 31.12.2024
Geschäftsjahr 2024
Umsatzerlöse                           38.412 TEUR
Materialaufwand                        21.050 TEUR
Bilanzsumme                            24.860 TEUR
Eigenkapitalquote                      31 %` },
        { id: "strom", kind: "energie", title: "Stromrechnung 2024", title_en: "Electricity bill 2024", text:
`Netz Oberösterreich – Jahresabrechnung
Abrechnungszeitraum 01.01.2024 – 31.12.2024
Zählpunkt AT0031000000000000000000000000000
Wirkarbeit gesamt: 612.400 kWh
Netznutzung, Abgaben und Steuern siehe Beiblatt` },
        { id: "fuhrpark", kind: "sonstiges", title: "Excel-Export Tankkarten", title_en: "Fuel card Excel export", text:
`Export Tankkarten 2024 (Blatt „Summe“)
Fahrzeuge;Diesel_Liter;km
LKW 40t;1.912.000;5.480.000
Transporter;96.300;1.130.000
Summe Diesel 2024: 2.008.300 l` },
      ],
    },
    {
      key: "beton", title: "Donau Beton AG", note: "Börsennotiert, Nachhaltigkeitsbericht mit geprüften Scope-1/2-Daten", note_en: "Listed, sustainability report with verified scope 1/2 data",
      docs: [
        { id: "akte", kind: "kreditakte", title: "Positionsdaten Depot A", title_en: "Position data, securities account A", text:
`Emittent: Donau Beton AG (fiktiv)
Instrument: Unternehmensanleihe 4,25 % 2024/2031, ISIN AT0000000000
NACE C23.63 (Herstellung von Frischbeton)
Stichtag 31.12.2025: Buchwert der Position 12.000.000 €` },
        { id: "nhb", kind: "nachhaltigkeit", title: "Nachhaltigkeitserklärung 2024 (ESRS E1, Auszug)", title_en: "Sustainability statement 2024 (ESRS E1, extract)", text:
`E1-6 Treibhausgasemissionen, Berichtsjahr 2024
Scope 1 (direkte Emissionen): 412.300 t CO2e
Scope 2 standortbasiert: 38.900 t CO2e
Scope 2 marktbasiert: 21.400 t CO2e
Scope 3 (Kategorien 1, 4, 9): 268.000 t CO2e
Die Angaben wurden mit begrenzter Prüfsicherheit durch einen Wirtschaftsprüfer geprüft.` },
        { id: "konzern", kind: "jahresabschluss", title: "Konzernabschluss 2024 (Kennzahlen)", title_en: "Consolidated accounts 2024 (key figures)", text:
`Geschäftsjahr 2024
Umsatzerlöse 486,2 Mio. €
Bilanzsumme 1.104,5 Mio. €
Finanzverbindlichkeiten 395,0 Mio. €
Marktkapitalisierung zum 31.12.2024: 640,0 Mio. €` },
      ],
    },
    {
      key: "hotel", title: "Gasthof Mur GmbH", note: "Kleiner Betrieb ohne Nachhaltigkeitsbericht, Werte in uneinheitlichen Einheiten", note_en: "Small business without a sustainability report, figures in mixed units",
      docs: [
        { id: "akte", kind: "kreditakte", title: "Auszug Kreditakte", title_en: "Credit file extract", text:
`Kunde: Gasthof Mur GmbH (fiktiv)
Hotel und Restaurant, 48 Zimmer
Betriebsmittelkredit und Darlehen Sanierung
Stichtag 31.12.2025: Obligo 1,85 Mio. €` },
        { id: "bilanz", kind: "jahresabschluss", title: "Bilanz 2023 (Steuerberater)", title_en: "Balance sheet 2023 (tax adviser)", text:
`Gasthof Mur GmbH, Bilanz zum 31.12.2023
Geschäftsjahr 2023
Bilanzsumme 5.420.300 €
Umsatz 3,1 Mio. €` },
        { id: "energie", kind: "energie", title: "Energieausweis und Gasrechnung", title_en: "Energy certificate and gas bill", text:
`Gasrechnung Energie Steiermark, Abrechnungszeitraum 2024
Erdgasverbrauch 1.020 MWh
Stromverbrauch 2024: 0,41 GWh (laut Energieausweis Hauptgebäude)` },
      ],
    },
  ];

  return { FIELDS, FIELD_KEYS, CASES, EXTRACTION_SCHEMA, SYSTEM_PROMPT, parseNumber, normalize, naceToSector,
    extractRules, groundCandidates, mergeCandidates, validate, toLoanRow, run, fmt, buildUserMessage };
});
