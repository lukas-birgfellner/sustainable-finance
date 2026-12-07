/*
 * PCAF-Rechenkern: finanzierte Emissionen eines Kreditportfolios
 * (Unternehmenskredite / nicht börsennotiertes Eigenkapital und
 * börsennotierte Aktien / Unternehmensanleihen) nach dem PCAF-Standard Teil A.
 *
 * Läuft im Browser (window.PCAF) und in Node (module.exports), ohne Abhängigkeiten.
 *
 * WICHTIG: Die Emissionsfaktoren unten sind ILLUSTRATIVE Demo-Werte in der
 * Größenordnung öffentlicher EEIO-Datenbanken. Für echten Einsatz durch die
 * PCAF-Emissionsfaktor-Datenbank oder EXIOBASE ersetzen.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PCAF = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Scope 1+2, t CO2e je Mio. € Umsatz (illustrativ) und typischer Kapitalumschlag
  // (Umsatz / Bilanzsumme), aus dem der vermögensbasierte Faktor abgeleitet wird.
  const SECTORS = {
    A:   { name: "Landwirtschaft", name_en: "Agriculture",               revEF: 600,  turnover: 0.4 },
    C10: { name: "Lebensmittelherstellung", name_en: "Food manufacturing",      revEF: 150,  turnover: 1.2 },
    C23: { name: "Zement, Glas, Baustoffe", name_en: "Cement, glass, building materials",      revEF: 1500, turnover: 0.5 },
    C24: { name: "Metallerzeugung", name_en: "Basic metals",              revEF: 1000, turnover: 0.8 },
    C28: { name: "Maschinenbau", name_en: "Machinery",                 revEF: 60,   turnover: 1.0 },
    D:   { name: "Energieversorgung", name_en: "Energy supply",            revEF: 1800, turnover: 0.3 },
    F:   { name: "Bau", name_en: "Construction",                          revEF: 50,   turnover: 1.2 },
    G:   { name: "Handel", name_en: "Trade",                       revEF: 25,   turnover: 2.0 },
    H:   { name: "Transport & Logistik", name_en: "Transport & logistics",         revEF: 400,  turnover: 0.8 },
    I:   { name: "Beherbergung & Gastronomie", name_en: "Accommodation & food service",   revEF: 80,   turnover: 0.5 },
    J:   { name: "Information & Kommunikation", name_en: "Information & communication",  revEF: 10,   turnover: 0.9 },
    L:   { name: "Immobilien", name_en: "Real estate",                   revEF: 40,   turnover: 0.1 },
    M:   { name: "Freiberufliche Dienstleistungen", name_en: "Professional services", revEF: 12, turnover: 1.0 },
  };

  // t CO2e je MWh (illustrativ; Strom standortbasiert für Österreich grob gerundet);
  // Diesel in t CO2e je Liter (Verbrennung, gerundet)
  const ENERGY_EF = { strom: 0.15, gas: 0.201, diesel_l: 0.00265 };

  // Datenqualität nach PCAF Teil A (Unternehmenskredite, Aktien, Anleihen):
  // Score 1 = Option 1a, Score 2 = Option 1b oder 2a, Score 3 = Option 2b, Score 4 = Option 3a, Score 5 = Option 3b/3c.
  const OPTIONS = {
    "1a": { score: 1, de: "Berichtete Emissionen, verifiziert (Option 1a)", en: "Reported emissions, verified (option 1a)" },
    "1b": { score: 2, de: "Berichtete Emissionen, nicht verifiziert (Option 1b)", en: "Reported emissions, unverified (option 1b)" },
    "2a": { score: 2, de: "Energieverbrauch × Emissionsfaktor (Option 2a)", en: "Energy consumption × emission factor (option 2a)" },
    "3a": { score: 4, de: "Umsatz × Branchenfaktor (Option 3a)", en: "Revenue × sector factor (option 3a)" },
    "3b": { score: 5, de: "Kreditbetrag × Branchenfaktor je Bilanzsumme (Option 3b)", en: "Outstanding amount × sector factor per total assets (option 3b)" },
  };
  // Kurzbeschreibung je Score (Legende, Tooltips)
  const METHODS = {
    1: "Berichtete Emissionen, verifiziert",
    2: "Berichtete Emissionen (nicht verifiziert) oder Energieverbrauch",
    3: "Produktionsmengen × Faktor (hier nicht abgebildet)",
    4: "Umsatz × Branchenfaktor",
    5: "Kreditbetrag × Branchenfaktor",
  };
  const METHODS_EN = {
    1: "Reported emissions, verified",
    2: "Reported emissions (unverified) or energy consumption",
    3: "Production volumes × factor (not covered here)",
    4: "Revenue × sector factor",
    5: "Outstanding amount × sector factor",
  };

  const num = (v) => {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    const n = Number(String(v).trim());
    return Number.isFinite(n) ? n : null;
  };
  const yes = (v) => /^(ja|yes|true|1|x)$/i.test(String(v ?? "").trim());
  const assetEF = (s) => s.revEF * s.turnover; // t je Mio. € Bilanzsumme

  /** Berechnet eine einzelne Finanzierung. Gibt {ok:false, error} oder das Ergebnis zurück. */
  function calcLoan(raw, lang = "de") {
    const T = (de, en) => (lang === "en" ? en : de);
    const warnings = [];
    const id = String(raw.id ?? "").trim();
    const name = String(raw.kreditnehmer ?? "").trim() || id;
    const sectorKey = String(raw.nace ?? "").trim().toUpperCase();
    const sector = SECTORS[sectorKey];
    const outstanding = num(raw.ausstehend_eur);
    const listed = /^(boersennotiert|börsennotiert|listed)$/i.test(String(raw.anlageklasse ?? "").trim());

    if (!sector) return { ok: false, id, name, error: T(`Unbekannte Branche „${raw.nace ?? ""}“`, `Unknown sector “${raw.nace ?? ""}”`) };
    if (!(outstanding > 0)) return { ok: false, id, name, error: T("Ausstehender Betrag fehlt oder ist nicht positiv", "Outstanding amount missing or not positive") };

    const denominator = listed ? num(raw.evic_eur) : num(raw.bilanzsumme_eur);
    let af = denominator > 0 ? outstanding / denominator : null;
    if (af !== null && af > 1) {
      warnings.push(T("Zurechnungsfaktor > 1, auf 1 begrenzt", "Attribution factor > 1, capped at 1"));
      af = 1;
    }

    const reported = num(raw.emissionen_t);
    const strom = num(raw.strom_mwh);
    const gas = num(raw.gas_mwh);
    const diesel = num(raw.diesel_l);
    const revenue = num(raw.umsatz_eur);

    let option, companyEmissions = null, financed;
    if (af !== null && reported !== null && reported >= 0) {
      option = yes(raw.verifiziert) ? "1a" : "1b";
      companyEmissions = reported;
    } else if (af !== null && (strom !== null || gas !== null || diesel !== null)) {
      option = "2a";
      companyEmissions = (strom ?? 0) * ENERGY_EF.strom + (gas ?? 0) * ENERGY_EF.gas + (diesel ?? 0) * ENERGY_EF.diesel_l;
    } else if (af !== null && revenue > 0) {
      option = "3a";
      companyEmissions = (revenue / 1e6) * sector.revEF;
    } else {
      option = "3b";
      if (af === null && (reported !== null || strom !== null || gas !== null || diesel !== null || revenue > 0)) {
        warnings.push(listed ? T("EVIC fehlt: bessere Daten nicht nutzbar", "EVIC missing: better data cannot be used") : T("Bilanzsumme fehlt: bessere Daten nicht nutzbar", "Total assets missing: better data cannot be used"));
      }
    }

    const score = OPTIONS[option].score;
    if (option === "3b") {
      financed = (outstanding / 1e6) * assetEF(sector);
      if (af !== null) companyEmissions = (denominator / 1e6) * assetEF(sector);
    } else {
      financed = af * companyEmissions;
    }

    return {
      ok: true, id, name, sectorKey, sectorName: lang === "en" ? sector.name_en : sector.name, listed,
      outstanding, af, companyEmissions, financed, score, option,
      method: OPTIONS[option][lang === "en" ? "en" : "de"], warnings,
    };
  }

  /** Portfolio-Auswertung. */
  function calcPortfolio(rows, opts = {}) {
    const engageTop = opts.engageTop ?? 10;
    const lang = opts.lang === "en" ? "en" : "de";
    const loans = [], errors = [];
    for (const r of rows) {
      const res = calcLoan(r, lang);
      (res.ok ? loans : errors).push(res);
    }
    const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
    const totalOutstanding = sum(loans, (l) => l.outstanding);
    const totalFinanced = sum(loans, (l) => l.financed);
    const weightedScore = totalOutstanding ? sum(loans, (l) => l.score * l.outstanding) / totalOutstanding : null;

    const bySector = {};
    for (const l of loans) {
      const s = (bySector[l.sectorKey] ??= { key: l.sectorKey, name: l.sectorName, outstanding: 0, financed: 0, count: 0 });
      s.outstanding += l.outstanding; s.financed += l.financed; s.count++;
    }
    const sectors = Object.values(bySector)
      .map((s) => ({
        ...s,
        shareOutstanding: totalOutstanding ? s.outstanding / totalOutstanding : 0,
        shareFinanced: totalFinanced ? s.financed / totalFinanced : 0,
        intensity: s.outstanding ? s.financed / (s.outstanding / 1e6) : 0,
      }))
      .sort((a, b) => b.financed - a.financed);

    const byScore = [1, 2, 3, 4, 5].map((score) => {
      const ls = loans.filter((l) => l.score === score);
      return {
        score, count: ls.length,
        outstanding: sum(ls, (l) => l.outstanding),
        financed: sum(ls, (l) => l.financed),
      };
    });

    // Engagement: geschätzte (Score 4–5) Finanzierungen mit den höchsten Emissionen
    const estimated = loans.filter((l) => l.score >= 4).sort((a, b) => b.financed - a.financed);
    const engage = estimated.slice(0, engageTop);
    const engageIds = new Set(engage.map((l) => l.id));
    // Szenario: diese Kreditnehmer liefern berichtete (unverifizierte) Daten oder Energiedaten -> Score 2
    const scenarioScore = totalOutstanding
      ? sum(loans, (l) => (engageIds.has(l.id) ? 2 : l.score) * l.outstanding) / totalOutstanding
      : null;

    // PCAF-Offenlegung je Anlageklasse
    const byAssetClass = [
      { key: "kredit", name: lang === "en" ? "Business loans & unlisted equity" : "Unternehmenskredite & nicht börsennotiertes Eigenkapital", listed: false },
      { key: "boersennotiert", name: lang === "en" ? "Listed equity & corporate bonds" : "Börsennotierte Aktien & Unternehmensanleihen", listed: true },
    ].map((ac) => {
      const ls = loans.filter((l) => l.listed === ac.listed);
      const out = sum(ls, (l) => l.outstanding), fin = sum(ls, (l) => l.financed);
      return {
        ...ac, count: ls.length, outstanding: out, financed: fin,
        intensity: out ? fin / (out / 1e6) : null,
        weightedScore: out ? sum(ls, (l) => l.score * l.outstanding) / out : null,
      };
    }).filter((ac) => ac.count > 0);

    // Konzentration: Anteil der 5 größten Emittenten an den finanzierten Emissionen
    const top5Share = totalFinanced ? sum([...loans].sort((a, b) => b.financed - a.financed).slice(0, 5), (l) => l.financed) / totalFinanced : 0;
    // Abdeckung mit Unternehmensdaten (Score 1–3) nach Kreditvolumen
    const dataCoverage = totalOutstanding ? sum(loans.filter((l) => l.score <= 3), (l) => l.outstanding) / totalOutstanding : 0;

    return {
      loans, errors, byAssetClass,
      totals: {
        top5Share, dataCoverage,
        count: loans.length,
        outstanding: totalOutstanding,
        financed: totalFinanced,
        intensity: totalOutstanding ? totalFinanced / (totalOutstanding / 1e6) : null,
        weightedScore,
        estimatedShare: totalFinanced ? sum(estimated, (l) => l.financed) / totalFinanced : 0,
      },
      sectors, byScore,
      engagement: {
        loans: engage,
        financedShare: totalFinanced ? sum(engage, (l) => l.financed) / totalFinanced : 0,
        scenarioScore,
      },
    };
  }

  // ---------- CSV ----------
  const COLUMNS = ["id", "kreditnehmer", "nace", "anlageklasse", "ausstehend_eur", "bilanzsumme_eur",
    "evic_eur", "umsatz_eur", "emissionen_t", "verifiziert", "strom_mwh", "gas_mwh", "diesel_l"];
  const NUMERIC = new Set(["ausstehend_eur", "bilanzsumme_eur", "evic_eur", "umsatz_eur", "emissionen_t", "strom_mwh", "gas_mwh", "diesel_l"]);

  function splitLine(line, delim) {
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === delim) { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  }

  /** Liest CSV mit , oder ; (bei ; gilt deutsches Zahlenformat 1.234,5). */
  function parseCSV(text) {
    const lines = String(text).replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
    if (!lines.length) return [];
    const delim = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ";" : ",";
    const header = splitLine(lines[0], delim).map((h) => h.toLowerCase());
    return lines.slice(1).map((line) => {
      const cells = splitLine(line, delim);
      const row = {};
      header.forEach((h, i) => {
        let v = cells[i] ?? "";
        if (NUMERIC.has(h) && v !== "") {
          v = v.replace(/[\s'€]/g, "");
          if (delim === ";" && v.includes(",")) v = v.replace(/\./g, "").replace(",", "."); // 1.234,5
          else if (delim === ";" && /^-?\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, ""); // 1.234.567
        }
        row[h] = v;
      });
      return row;
    });
  }

  function toCSV(rows, columns) {
    const esc = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [columns.join(";"), ...rows.map((r) => columns.map((c) => esc(r[c])).join(";"))].join("\n");
  }

  // ---------- Beispielportfolio (fiktiv, deterministisch) ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const NAME_PARTS = {
    A: ["Hofgut", "Agrar"], C10: ["Molkerei", "Backwaren"], C23: ["Beton", "Ziegelwerk"],
    C24: ["Gießerei", "Stahlbau"], C28: ["Anlagenbau", "Präzisionstechnik"], D: ["Energie", "Fernwärme"],
    F: ["Baumeister", "Hochbau"], G: ["Großhandel", "Handelshaus"], H: ["Spedition", "Logistik"],
    I: ["Hotel", "Gasthof"], J: ["Software", "Digital"], L: ["Immobilien", "Wohnbau"], M: ["Ingenieurbüro", "Beratung"],
  };
  const PLACES = ["Alpen", "Donau", "Mur", "Inn", "Enns", "Traun", "Ybbs", "Kamp", "Lavant", "Salzach", "Leitha", "Gurk"];
  const WEIGHTS = { A: 3, C10: 3, C23: 2, C24: 2, C28: 4, D: 1, F: 5, G: 6, H: 4, I: 4, J: 3, L: 5, M: 3 };

  function samplePortfolio(n = 40, seed = 2026) {
    const rnd = mulberry32(seed);
    const keys = Object.keys(WEIGHTS).flatMap((k) => Array(WEIGHTS[k]).fill(k));
    const rows = [];
    for (let i = 0; i < n; i++) {
      const nace = keys[Math.floor(rnd() * keys.length)];
      const s = SECTORS[nace];
      const assets = Math.round((2 + rnd() ** 2 * 120) * 1e5) * 10; // ca. 2–120 Mio. €
      const outstanding = Math.round(assets * (0.05 + rnd() * 0.35) / 1000) * 1000;
      const revenue = Math.round(assets * s.turnover * (0.7 + rnd() * 0.6) / 1000) * 1000;
      const trueEm = (revenue / 1e6) * s.revEF * (0.6 + rnd() * 0.8);
      const big = assets > 40e6;
      const r = rnd();
      const row = {
        id: `K-${String(1001 + i)}`,
        kreditnehmer: `${PLACES[Math.floor(rnd() * PLACES.length)]} ${NAME_PARTS[nace][Math.floor(rnd() * 2)]} GmbH (fiktiv)`,
        nace, anlageklasse: "kredit",
        ausstehend_eur: outstanding, bilanzsumme_eur: assets, evic_eur: "",
        umsatz_eur: "", emissionen_t: "", verifiziert: "", strom_mwh: "", gas_mwh: "",
      };
      if (r < (big ? 0.35 : 0.08)) {
        row.emissionen_t = Math.round(trueEm);
        row.verifiziert = rnd() < 0.4 ? "ja" : "nein";
      } else if (r < (big ? 0.5 : 0.2)) {
        const mwh = trueEm / 0.18;
        row.strom_mwh = Math.round(mwh * 0.4);
        row.gas_mwh = Math.round(mwh * 0.6);
      } else if (r < 0.85) {
        row.umsatz_eur = revenue;
      } else if (rnd() < 0.5) {
        row.bilanzsumme_eur = ""; // nur Kreditbetrag bekannt
      }
      rows.push(row);
    }
    // Rund 10 % börsennotierte Positionen (Aktien / Anleihen): EVIC als Nenner, meist berichtete Emissionen
    const nListed = Math.round(n / 10);
    for (let j = 0; j < nListed; j++) {
      const row = rows[n - 1 - j];
      const s = SECTORS[row.nace];
      const assets = Number(row.bilanzsumme_eur) || Math.round(row.ausstehend_eur * 4);
      const evic = Math.round(assets * 6 * (0.8 + rnd() * 0.6) / 1000) * 1000;
      const revenue = Math.round(evic * s.turnover * 0.6 / 1000) * 1000;
      Object.assign(row, {
        kreditnehmer: row.kreditnehmer.replace(" GmbH (fiktiv)", " AG (fiktiv, börsennotiert)"),
        anlageklasse: "boersennotiert", bilanzsumme_eur: "", evic_eur: evic,
        ausstehend_eur: Math.round(evic * (0.002 + rnd() * 0.01) / 1000) * 1000,
        emissionen_t: Math.round((revenue / 1e6) * s.revEF * (0.6 + rnd() * 0.8)), verifiziert: "ja",
        umsatz_eur: "", strom_mwh: "", gas_mwh: "",
      });
    }
    return rows;
  }

  return { SECTORS, ENERGY_EF, OPTIONS, METHODS, METHODS_EN, COLUMNS, calcLoan, calcPortfolio, parseCSV, toCSV, samplePortfolio, assetEF };
});
