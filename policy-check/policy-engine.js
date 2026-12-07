/*
 * Policy-Check gegen die öffentliche "Group Responsible Financing Policy" der Erste Group
 * (Version 5.0, gültig ab 2025-12-01, Dokument EG_A_40017, Disclosure: Public).
 *
 * Jede Regel verweist auf den Abschnitt der Richtlinie. Wo die Richtlinie unbestimmte Begriffe
 * verwendet, gibt der Check keinen Freifahrtschein, sondern meldet "Auslegungsbedarf".
 * Alle Texte gibt es auf Deutsch und Englisch: evaluate(input, { lang: "en" }).
 * Eigenständige Demo, keine offizielle Anwendung der Erste Group.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PolicyCheck = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const LEVELS = {
    OUT: { rank: 0, label: "Außerhalb des Geltungsbereichs", label_en: "Out of scope" },
    OK: { rank: 1, label: "Richtlinienkonform", label_en: "Compliant with the policy" },
    COND: { rank: 2, label: "Konform nur mit Nachweisen", label_en: "Compliant only with evidence" },
    NE: { rank: 3, label: "Nicht förderfähig: Eskalation möglich (NFR-Entscheid)", label_en: "Not eligible: escalation possible (NFR decision)" },
    EX: { rank: 4, label: "Ausgeschlossen: keine Risikoakzeptanz möglich", label_en: "Excluded: no risk acceptance possible" },
  };

  const SOURCE = "Erste Group, Group Responsible Financing Policy v5.0 (gültig ab 1.12.2025)";
  const SOURCE_EN = "Erste Group, Group Responsible Financing Policy v5.0 (effective 1 Dec 2025)";

  /** Standardwerte eines Falls. Alle Felder optional. */
  const DEFAULTS = {
    kunde: "", segment: "corporate", betrag_eur: 0, im_limit: false, passiv: false, responsible_investment: false,
    neukunde: false, finanzierung: "unternehmen", laufzeit_bis: null,
    land: "eu_home", nfr_ci: null, taxonomie: false, mikrokunde: false,
    // Umsatzanteile in %
    anteil_kohle_bergbau: 0, anteil_kohle_strom: 0, anteil_unkonventionell: 0, anteil_oel_gas: 0, anteil_gluecksspiel: 0,
    // Öl & Gas
    oelsand: false, arktis: false, fracking: false, explorations_projekt: false, gas_energiesicherheit: false,
    umwelt_aktionsplan: false, stakeholder_plan: false, risikogebiet: false,
    // Kohle
    kohle_asset_direkt: false, kohle_wartung_sicherheit: false, petcoke: false, kohle_lieferkette: false,
    kohle_ausbau: false, kohle_handel: false, kohle_metallurgisch: false,
    transitionsplan_2025: false, ausstieg_2030: false, verlaengerung: false,
    // Kernenergie
    kern: "keine", kern_unverzichtbar: false,
    // Erneuerbare
    biomasse: false, wasserkraft: false, kleinwasserkraft: false, uvp: false, unabh_tdd: false,
    // Rüstung
    waffen: "keine",
    embargo: false, menschenrechte: false, verurteilungen: false, kyc_aml: false,
    // Biodiversität
    schutzgebiet: false, entwaldung: false, forst_hochrisiko: false, fsc_pefc: false,
    palmoel: false, rspo: false, soja_amazonas: false, rtrs: false,
    monokultur_jahre: 0, bodenbearbeitung_pro_jahr: 0, gewaesser_verstoss: false, grossprojekt: false,
    // Glücksspiel
    gluecksspiel: "keins", scorecard: null, scorecard_mindestwerte: true, top3_national: false, humanitaer: false,
    compliance_fragebogen: true, rechtsstreit: false, kontroverse: false, kundengelder: false,
  };

  const SCORECARD_MIN = { lotterie: 83, gluecksspiel: 115, wetten: 105 };
  const COUNTRY_LABEL = {
    eu_home: ["EU / Erste-Heimmärkte", "EU / Erste home markets"],
    nato: ["NATO-Staat (außerhalb EU)", "NATO country (outside the EU)"],
    partner: ["Strategischer EU-Verteidigungspartner", "Strategic EU defence partner"],
    sonstig: ["Sonstiges Land", "Other country"],
  };
  const GAMBLING_LABEL = { lotterie: ["Lotterie", "lottery"], gluecksspiel: ["Glücksspiel", "gaming"], wetten: ["Sportwetten", "sports betting"] };

  function evaluate(input, opts = {}) {
    const lang = opts.lang === "en" ? "en" : "de";
    const T = (de, en) => (lang === "en" ? en : de);
    const c = { ...DEFAULTS, ...input };
    const findings = [];
    const evidence = new Set();
    const interpretation = [];
    const add = (level, section, de, en) => findings.push({ level, section, text: T(de, en) });
    const need = (de, en) => evidence.add(T(de, en));
    const vague = (section, term, whyDe, whyEn) => interpretation.push({ section, term: Array.isArray(term) ? T(term[0], term[1]) : term, why: T(whyDe, whyEn) });
    const country = (k) => T(...COUNTRY_LABEL[k]);

    const defense = c.waffen !== "keine";
    const year = c.laufzeit_bis ? Number(c.laufzeit_bis) : null;

    // ---------------- 1.2 Geltungsbereich ----------------
    const sectorShares = [
      [T("Kohlebergbau", "coal mining"), c.anteil_kohle_bergbau], [T("Kohleverstromung", "coal power"), c.anteil_kohle_strom],
      [T("Unkonventionelle Förderung", "unconventional oil & gas"), c.anteil_unkonventionell], [T("Öl & Gas", "oil & gas"), c.anteil_oel_gas],
      [T("Glücksspiel", "gambling"), c.anteil_gluecksspiel],
    ];
    const scopeReasons = [];
    let inScope = true;
    if (c.responsible_investment) { inScope = false; scopeReasons.push(T("„Responsible Investments“ (inkl. Erste Asset Management) sind ausgenommen (1.2).", "Responsible investments (incl. Erste Asset Management) are excluded from the policy (1.2).")); }
    if (c.passiv) { inScope = false; scopeReasons.push(T("Bank handelt nur als passiver Intermediär ohne eigenes Risiko (1.2).", "The bank acts only as a passive intermediary without own risk (1.2).")); }
    if (c.segment === "retail" && !(defense && c.mikrokunde)) { inScope = false; scopeReasons.push(T("Retail-Geschäft ist ausgenommen, außer Rüstungsgeschäfte mit Mikrokunden (1.2).", "Retail business is excluded, except defence business with micro clients (1.2).")); }
    if (!defense && c.im_limit && c.betrag_eur > 0 && c.betrag_eur < 1_000_000) {
      inScope = false;
      scopeReasons.push(T("Kredit unter 1 Mio. € innerhalb eines bereits genehmigten Limits ist ausgenommen (1.2).", "Credit below EUR 1 million within an already approved limit is excluded (1.2)."));
      if (sectorShares.some(([, v]) => v >= 5) || c.palmoel || c.entwaldung || c.kohle_handel) {
        vague("1.2", ["Ausnahme < 1 Mio. € im Limit", "Exemption < EUR 1m within limit"],
          "Der Kunde ist in einem sensiblen Sektor tätig, das Geschäft wird aber wegen des Betrags nicht geprüft. Mehrere kleine Ziehungen unter einem Limit umgehen die Richtlinie vollständig.",
          "The client operates in a sensitive sector, but the deal is not screened because of its size. Several small drawdowns under one limit bypass the policy entirely.");
      }
    }
    if (c.waffen === "jagd_sport") { inScope = false; scopeReasons.push(T("Jagd- und Sportwaffen sind ausgenommen (4.2).", "Hunting and sporting weapons are excluded (4.2).")); }

    if (!inScope) {
      return finish({ c, lang, inScope, scopeReasons, findings: [{ level: "OUT", section: "1.2", text: scopeReasons.join(" ") }], evidence, interpretation });
    }

    const material = sectorShares.filter(([, v]) => v >= 5).map(([k]) => k);
    if (material.length) scopeReasons.push(T(`Wesentliche Tätigkeit (≥ 5 % Konzernumsatz): ${material.join(", ")} (1.2).`, `Material activity (≥ 5% of group revenue): ${material.join(", ")} (1.2).`));
    if (defense) scopeReasons.push(T("Rüstungsgeschäfte sind unabhängig vom Betrag immer im Geltungsbereich (1.2).", "Defence business is always in scope, regardless of amount (1.2)."));
    const touchesSector = material.length || defense || c.oelsand || c.arktis || c.fracking || c.explorations_projekt ||
      c.kohle_asset_direkt || c.petcoke || c.kohle_lieferkette || c.kohle_ausbau || c.kohle_handel || c.kohle_metallurgisch ||
      c.kern !== "keine" || c.biomasse || c.wasserkraft || c.schutzgebiet || c.entwaldung || c.forst_hochrisiko ||
      c.palmoel || c.soja_amazonas || c.monokultur_jahre > 0 || c.bodenbearbeitung_pro_jahr > 0 || c.gewaesser_verstoss ||
      c.grossprojekt || c.gluecksspiel !== "keins";

    // Untergrenze 5 % vs. "jede Umsatzexposition" bei Kohle
    const coalShare = c.anteil_kohle_bergbau + c.anteil_kohle_strom;
    if (coalShare > 0 && coalShare < 5) {
      vague("1.2 / 5.5", ["5-%-Wesentlichkeit vs. „revenue exposure“", "5% materiality vs. “any revenue exposure”"],
        `Kohleanteil ${coalShare} % liegt unter der allgemeinen 5-%-Schwelle. Kapitel 5.5 schließt Neukunden aber bei *jeder* Kohle-Umsatzexposition aus. Welche Regel gilt, ist nicht eindeutig.`,
        `A coal share of ${coalShare}% is below the general 5% threshold, but chapter 5.5 excludes new clients with *any* coal revenue exposure. Which rule applies is unclear.`);
    }

    // ---------------- 4 Rüstung ----------------
    if (defense) {
      if (c.waffen === "kontrovers") add("EX", "4.3 (1) / 4.3.1", "Kontroverse Waffen (ABC-Waffen, Streumunition, Antipersonenminen, vollautonome Waffensysteme) sind strikt ausgeschlossen.", "Controversial weapons (NBC weapons, cluster munitions, anti-personnel mines, fully autonomous weapons) are strictly excluded.");
      const countryOk = c.land === "eu_home" || ((c.land === "nato" || c.land === "partner") && c.nfr_ci !== null && c.nfr_ci >= 1 && c.nfr_ci <= 5);
      if (!countryOk) add("NE", "4.3 (2)",
        `Gegenpartei oder Endnutzer in „${country(c.land)}“${c.nfr_ci ? ` mit NFR-CI ${c.nfr_ci}` : " ohne NFR-CI-Wert"}: nur EU/Heimmärkte oder NATO-/Partnerstaaten mit NFR-CI 1–5 zulässig.`,
        `Counterparty or end user in “${country(c.land)}”${c.nfr_ci ? ` with NFR-CI ${c.nfr_ci}` : " without an NFR-CI value"}: only EU/home markets or NATO/partner countries with NFR-CI 1–5 are allowed.`);
      if ((c.land === "nato" || c.land === "partner") && c.nfr_ci === null) vague("3.3", ["Fehlender NFR-CI-Wert", "Missing NFR-CI value"], "Ohne Länderwert muss die lokale bzw. Group-NFR-Funktion konsultiert werden.", "Without a country value, the local or Group NFR function must be consulted.");
      if (c.embargo) add("NE", "4.3", "Empfänger oder Bestimmungsland unterliegt einem UN-, EU- oder nationalen Waffenembargo.", "Recipient or destination country is subject to a UN, EU or national arms embargo.");
      if (c.menschenrechte) add("NE", "4.3", "Direkter oder indirekter Bezug zu Menschenrechtsverletzungen (UN-Leitprinzipien).", "Direct or indirect link to human rights violations (UN Guiding Principles).");
      if (c.verurteilungen) add("NE", "4.3", "Beteiligte mit Verurteilungen wegen Waffenhandels-, Sanktions- oder Korruptionsdelikten.", "Parties with convictions for arms trafficking, sanctions or corruption offences.");
      if (!c.kyc_aml) add("COND", "4.3", "Alle Transaktionspartner müssen AML- und KYC-Prüfung bestanden haben und je Rüstungsgeschäft Unterlagen liefern.", "All transaction parties must have passed AML and KYC checks and provide documents for each defence deal.");
      need("AML/KYC-Prüfung aller Transaktionspartner (4.3)", "AML/KYC check of all transaction parties (4.3)");
      need("Dokumentation je Rüstungsgeschäft inkl. Endverbleib (4.3)", "Documentation per defence deal incl. end use (4.3)");
      if (c.waffen === "dual_use") vague("4.3.1", "Dual-Use", "Einstufung nur im Kontext des Endprodukts möglich; bei mehreren Komponenten zählt das „aggressivste“ Merkmal. Ohne Angaben zum Endprodukt ist keine Einstufung möglich.", "Classification is only possible in the context of the end product; with several components the “most aggressive” feature counts. Without information on the end product, no classification is possible.");
      if (c.mikrokunde && findings.some((f) => f.level === "NE" && f.section.startsWith("4"))) {
        add("EX", "3.2 / 4.3", "Rüstungsgeschäfte mit Mikrokunden sind nur bei voller Konformität möglich, eine Risikoakzeptanz per NFR-Entscheid ist ausgeschlossen.", "Defence business with micro clients is only possible if fully compliant; risk acceptance by NFR decision is not possible.");
      }
      if (c.waffen === "gross_klein") vague("4.3.2", ["Entscheidungsraster Rüstung", "Defence decision grid"], "Das Raster aus Waffenkategorie und NFR-CI ist in der öffentlichen Fassung nur als Grafik enthalten. Die genaue Matrix ist nicht im Text nachvollziehbar.", "The grid of weapon category and NFR-CI appears only as a graphic in the public version. The exact matrix cannot be traced in the text.");
    }

    // ---------------- 5 Energie: Taxonomie-Vorrang ----------------
    const energy = c.anteil_oel_gas >= 5 || c.anteil_unkonventionell > 0 || c.oelsand || c.arktis || c.fracking || c.explorations_projekt ||
      coalShare > 0 || c.kohle_asset_direkt || c.petcoke || c.kern !== "keine" || c.biomasse || c.wasserkraft;
    if (energy) {
      need("Nachweis der Einhaltung nationaler und internationaler Umweltgesetze (5.3)", "Proof of compliance with national and international environmental law (5.3)");
      need("Nachweis EU-Taxonomie-DNSH für Biodiversität und Ökosysteme (5.3 / 6)", "Proof of EU Taxonomy DNSH for biodiversity and ecosystems (5.3 / 6)");
      if (c.taxonomie) add("OK", "5.3", "Als „ökologisch nachhaltig“ im Sinne der EU-Taxonomie eingestufte Projekte sind laut Richtlinie immer förderfähig.", "Projects classified as “environmentally sustainable” under the EU Taxonomy are always eligible according to the policy.");
    }

    // ---------------- 5.4 Öl & Gas ----------------
    if (c.oelsand) add("EX", "5.4.1.1", "Ölsand/Teersand-Projekt: keine Bankdienstleistungen.", "Oil sands / tar sands project: no banking services.");
    if (c.arktis) add("EX", "5.4.1.2", "Arktisches Öl & Gas (AMAP-Gebiet), inkl. Wartung und dedizierter Lieferkette: keine Finanzierung.", "Arctic oil & gas (AMAP area), incl. maintenance and dedicated supply chain: no financing.");
    if (c.fracking) add("EX", "5.4.1.3", "Transaktion mit Bezug zu Fracking: keine Bankdienstleistungen.", "Transaction linked to fracking: no banking services.");
    if (c.anteil_unkonventionell > 20) add("EX", "5.4 / 5.4.1", `${c.anteil_unkonventionell} % des Umsatzes aus unkonventioneller Förderung (Grenze 20 %).`, `${c.anteil_unkonventionell}% of revenue from unconventional oil & gas (limit 20%).`);
    if (c.explorations_projekt) {
      if (c.gas_energiesicherheit) {
        add("COND", "5.4", "Exploration/Greenfield grundsätzlich nicht finanzierbar, Ausnahme für Erdgas bei Unabhängigkeit von Russland und Unverzichtbarkeit für die Energiesicherheit Europas.", "Exploration/greenfield is generally not financeable; exception for natural gas that reduces dependence on Russia and is indispensable for Europe’s energy security.");
        vague("5.4", "„crucial for energy independence“ / „indispensable for national energy security“",
          "Weder Kriterien noch zuständige Stelle definiert, wer das feststellt (Regierung, NECP, Bank?). Die Ausnahme kann den Grundsatz faktisch aushebeln.",
          "Neither criteria nor the body that decides this (government, NECP, the bank?) are defined. The exception can effectively override the rule.");
        need("Beleg der Unverzichtbarkeit für die nationale Energiesicherheit (Quelle festlegen, z. B. NECP) (5.4)", "Evidence of indispensability for national energy security (define the source, e.g. NECP) (5.4)");
      } else add("NE", "5.4", "Keine Finanzierung von Öl- und Gas-Exploration und Greenfield-Entwicklung (Upstream/Midstream).", "No financing of oil and gas exploration and greenfield development (upstream/midstream).");
    }
    if (c.anteil_oel_gas >= 5 || c.explorations_projekt) {
      if (!c.umwelt_aktionsplan) add("COND", "5.4", "Kunde braucht einen Umwelt-Aktionsplan zu allen UVP-Themen (u. a. Ölunfall-Notfallplan, kein dauerhaftes Abblasen von Begleitgas).", "The client needs an environmental action plan covering all EIA topics (incl. oil spill response, no routine flaring).");
      if (!c.stakeholder_plan) add("COND", "5.4", "Bekenntnis zu Menschen- und Arbeitsrechten und Stakeholder-Engagement-Plan mit Konsultation betroffener Gemeinden.", "Commitment to human and labour rights and a stakeholder engagement plan consulting affected communities.");
      if (c.risikogebiet) add("NE", "5.4", "Projekt liegt überwiegend in einem Hochrisikogebiet (Konflikt, geologische oder Umweltgefahren).", "The project is mainly located in a high-risk area (conflict, geological or environmental hazards).");
      need("Umwelt-Aktionsplan auf Basis der UVP (5.4)", "Environmental action plan based on the EIA (5.4)");
      need("Stakeholder-Engagement-Plan (5.4)", "Stakeholder engagement plan (5.4)");
    }

    // ---------------- 5.5 Kohle ----------------
    if (c.kohle_asset_direkt && !c.kohle_wartung_sicherheit) add("NE", "5.5", "Direkte Finanzierung von Kohle-Assets oder Cashflows aus Kohlebergbau, -aufbereitung oder Kohleverstromung.", "Direct financing of coal assets or cash flows from coal mining, processing or coal power.");
    if (c.kohle_asset_direkt && c.kohle_wartung_sicherheit) {
      add("COND", "5.5", "Sicherheitswartung, Umweltverbesserung und notwendige Reparaturen bestehender Anlagen sind zulässig, aber keine wesentliche Laufzeitverlängerung.", "Safety maintenance, environmental upgrades and necessary repairs of existing plants are allowed, but no significant life extension.");
      vague("5.5", "„significant extension of the service life“", "Ab wann eine Reparatur die Lebensdauer „wesentlich“ verlängert, ist nur beispielhaft (Kessel, ganze Funktionseinheiten) beschrieben.", "When a repair “significantly” extends the service life is only described by example (boilers, whole functional units).");
    }
    if (c.petcoke) add("NE", "5.5", "Direkte Finanzierung von Petrolkoks.", "Direct financing of petroleum coke.");
    if (c.kohle_lieferkette) add("NE", "5.5", "Indirekte Finanzierung über eine Lieferkette, die direkt Kohle-Assets dient.", "Indirect financing via a supply chain that directly serves coal assets.");
    if (c.kohle_ausbau) add("NE", "5.5", "Unternehmensfinanzierung für Gruppen, die Kohle-Förder- oder Kohlekraftkapazitäten ausbauen.", "Corporate financing for groups that expand coal mining or coal power capacity.");
    if (c.kohle_handel) add("NE", "5.5", "Handelsfinanzierung, Lagerung und Aufbereitung von Kraftwerkskohle.", "Trade finance, storage and processing of thermal coal.");
    if (c.kohle_metallurgisch) {
      add("OK", "5.5", "Industrieller Kohleeinsatz (Stahl, Zement, Ziegel, Glas …) ist förderfähig, weil es laut Richtlinie keine industriellen Alternativen gibt.", "Industrial use of coal (steel, cement, bricks, glass …) is eligible because, according to the policy, there are no industrial-scale alternatives.");
      vague("5.5", "„no industrial scale alternatives“",
        "Für Stahl gibt es mit Wasserstoff-Direktreduktion inzwischen industrielle Alternativen. Die Ausnahme ist nicht an einen Transitionsplan gekoppelt.",
        "For steel, hydrogen direct reduction now offers industrial alternatives. The exception is not linked to a transition plan.");
    }
    if (coalShare > 0 && c.finanzierung === "unternehmen") {
      if (c.neukunde) add("NE", "5.5", "Keine Unternehmensfinanzierung für Neukunden mit Umsatz aus Kraftwerkskohle.", "No corporate financing for new clients with revenue from thermal coal.");
      else if (c.transitionsplan_2025 && c.ausstieg_2030) add("COND", "5.5", "Bestandskunde mit glaubwürdigem Transitionsplan (eingereicht bis Ende 2025) und Kohleausstieg bis 2030.", "Existing client with a credible transition plan (submitted by end of 2025) and coal phase-out by 2030.");
      else if (c.verlaengerung) {
        add("COND", "5.5", "Bestandskunde mit gewährter Verlängerung gemäß Entscheidungsraster 5.5.1, abgestimmt mit dem NECP des Landes.", "Existing client with an extension granted under decision grid 5.5.1, aligned with the country’s NECP.");
        need("Dokumentierte Verlängerungsentscheidung nach dem Raster 5.5.1 (5.5)", "Documented extension decision under decision grid 5.5.1 (5.5)");
        vague("5.5.1", ["Entscheidungsraster für die Verlängerung", "Decision grid for the extension"], "Die Richtlinie verweist auf Kapitel 5.5.1. Das Kapitel existiert in der öffentlichen Fassung nicht (auch nicht im Inhaltsverzeichnis).", "The policy refers to chapter 5.5.1, which does not exist in the public version (not even in the table of contents).");
      } else add("NE", "5.5", "Bestandskunde ohne Transitionsplan mit Ausstieg 2030 und ohne gewährte Verlängerung.", "Existing client without a transition plan with 2030 phase-out and without a granted extension.");
      need("Kohle-Transitionsplan mit Ausstiegsdatum, abgestimmt auf den NECP (5.5)", "Coal transition plan with phase-out date, aligned with the NECP (5.5)");
      vague("5.5", "„credible coal transition plan“", "Kriterien für Glaubwürdigkeit (Zwischenziele, CapEx-Plan, externe Prüfung) sind öffentlich nicht festgelegt.", "Criteria for credibility (interim targets, CapEx plan, external verification) are not publicly defined.");
    }
    if (year && c.anteil_kohle_bergbau > 0 && year > 2030 && !c.verlaengerung) add("NE", "5.5", `Laufzeit bis ${year}: ab 2030 keine Finanzierung von Kohlebergbau mehr.`, `Tenor until ${year}: no financing of coal mining after 2030.`);
    if (year && c.anteil_kohle_strom > 0 && year > 2035) add("NE", "5.5", `Laufzeit bis ${year}: ab 2035 keine Finanzierung von Strom- oder Wärmeerzeugung aus Kohle mehr.`, `Tenor until ${year}: no financing of coal-based power or heat after 2035.`);

    // ---------------- 5.6 Kernenergie ----------------
    if (c.kern !== "keine") {
      const countryOk = c.land === "eu_home" && (c.nfr_ci === null || (c.nfr_ci >= 1 && c.nfr_ci <= 5));
      if (!countryOk) add("NE", "5.6 / 5.8", "Nuklear nur in Erste-Heimmärkten oder EU-Ländern mit Energie-NFR-CI 1–5.", "Nuclear only in Erste home markets or EU countries with energy NFR-CI 1–5.");
      if (c.kern === "uran") add("NE", "5.6", "Uranbergbau sowie Konversion, Anreicherung, Verarbeitung und Lagerung von Kernbrennstoff.", "Uranium mining and conversion, enrichment, processing and storage of nuclear fuel.");
      if (c.kern === "neubau") {
        if (c.taxonomie && c.kern_unverzichtbar) add("COND", "5.6", "Neubau nur bei Erfüllung der Delegierten Verordnung (EU) 2022/1214 und Unverzichtbarkeit für die nationale Energiesicherheit.", "New build only if Delegated Regulation (EU) 2022/1214 is met and the plant is indispensable for national energy security.");
        else add("NE", "5.6", "Neubau bzw. Ausbau von Kernkraft ohne Taxonomie-Konformität und/oder ohne Unverzichtbarkeit für die Energiesicherheit.", "New build or expansion of nuclear power without Taxonomy alignment and/or without indispensability for energy security.");
      }
      if (c.kern === "bestand") {
        if (c.kern_unverzichtbar) add("COND", "5.6", "Bestandsanlage: nur Sicherheitsverbesserungen, notwendige Ersatzteile und Wartung oder Rückbau.", "Existing plant: only safety upgrades, necessary spare parts and maintenance, or decommissioning.");
        else add("NE", "5.6", "Bestandsanlage, die vom Staat nicht als unverzichtbar für die Energiesicherheit eingestuft ist.", "Existing plant not classified by the state as indispensable for energy security.");
      }
      if (c.kern === "rueckbau") add("OK", "5.6", "Stilllegung und Rückbau sowie Entsorgung inländischer Abfälle sind förderfähig.", "Decommissioning and disposal of domestic waste are eligible.");
      if (c.kern === "neubau" || c.kern === "bestand") vague("5.6", "„indispensable importance … by a country“", "Unklar, welche staatliche Erklärung genügt und wer das prüft.", "Unclear which government statement is sufficient and who checks it.");
    }

    // ---------------- 5.7 Erneuerbare ----------------
    if (c.biomasse) {
      add("COND", "5.7.1", "Biomasse: Art der Biomasse klar benennen, Gärrest-Monitoring gegen Methanschlupf, keine erheblichen Folgen für Biodiversität, Ernährungssicherheit und Wasser.", "Biomass: name the type of biomass, monitor digestate against methane slip, no significant impact on biodiversity, food security and water.");
      need("Biomasse-Herkunftsnachweis und Methan-Monitoringplan (5.7.1)", "Proof of biomass origin and methane monitoring plan (5.7.1)");
      vague("5.7.1", "„no significant negative impact“ / „do not substantially increase water usage“", "Ohne Messgröße oder Schwelle nicht prüfbar.", "Not testable without a metric or threshold.");
    }
    if (c.wasserkraft) {
      add("COND", "5.7.2", "Wasserkraft: WCD-Rahmen, EU-Wasserrahmenrichtlinie (Art. 4), Taxonomie-DNSH und Wirkungsanalyse vor Baubeginn (Fischwanderung, frei fließende Flüsse).", "Hydropower: WCD framework, EU Water Framework Directive (Art. 4), Taxonomy DNSH and impact assessment before construction (fish migration, free-flowing rivers).");
      if (!c.uvp) add("COND", "5.7.2", "Umweltverträglichkeitsprüfung oder gleichwertige amtliche Dokumentation fehlt noch.", "Environmental impact assessment or equivalent official documentation is still missing.");
      need("UVP / Wirkungsanalyse für Gewässer und wasserabhängige Arten (5.7.2)", "EIA / impact assessment for water bodies and water-dependent species (5.7.2)");
      if (c.kleinwasserkraft) {
        if (!c.unabh_tdd) add("COND", "5.7.2", "Kleinwasserkraft: Technische Due Diligence durch unabhängigen Berater fehlt.", "Small hydropower: technical due diligence by an independent adviser is missing.");
        need("Unabhängige technische Due Diligence inkl. Standort, Anrainer, Kulturerbe im Umkreis von 1 km (5.7.2)", "Independent technical due diligence incl. site, neighbours, cultural heritage within 1 km (5.7.2)");
        need("ESIA durch Dritten inkl. Ortsbesichtigung (5.7.2)", "Third-party ESIA incl. site visit (5.7.2)");
        need("Jährliche Wasserqualitäts- und Sedimentmessung, halbjährliches Monitoring (5.7.2)", "Annual water quality and sediment measurement, semi-annual monitoring (5.7.2)");
      }
    }

    // ---------------- 6 Biodiversität ----------------
    if (c.schutzgebiet) {
      if (c.taxonomie) {
        add("OK", "6.1", "Projekt in oder mit wesentlicher Wirkung auf ein Schutzgebiet. Laut Richtlinie trotzdem förderfähig, weil es als taxonomiekonform eingestuft ist.", "Project in, or with significant impact on, a protected area. Still eligible under the policy because it is classified as Taxonomy-aligned.");
        vague("6 / 6.1", ["Taxonomie-Vorrang in Schutzgebieten", "Taxonomy override in protected areas"],
          "Die Klausel, dass taxonomiekonforme Projekte immer förderfähig sind, gilt auch für UNESCO-Welterbe, Ramsar-, IUCN-I/II- und Natura-2000-Gebiete. Die Taxonomie-Einstufung ersetzt damit die Schutzgebietsprüfung, obwohl gerade dort die Einzelfallprüfung entscheidend ist.",
          "The clause that Taxonomy-aligned projects are always eligible also applies to UNESCO World Heritage, Ramsar, IUCN I/II and Natura 2000 sites. The Taxonomy label thus replaces the protected-area review, although a case-by-case review matters most there.");
      } else add("NE", "6.1", "Tätigkeit in oder mit wesentlicher Wirkung auf UNESCO-Weltnaturerbe, Ramsar-Gebiete, IUCN-Kategorie I/II oder Natura 2000.", "Activity in, or with significant impact on, UNESCO natural World Heritage, Ramsar sites, IUCN category I/II or Natura 2000.");
      need("Verträglichkeitsprüfung nach FFH- und Vogelschutzrichtlinie bzw. IFC PS 6 (6.5)", "Appropriate assessment under the Habitats and Birds Directives or IFC PS 6 (6.5)");
    }
    if (c.bodenbearbeitung_pro_jahr > 3) add("NE", "6.1", `Intensive Bodenbearbeitung (${c.bodenbearbeitung_pro_jahr}× pro Jahr, Grenze 3× außer Zwischenfrüchte).`, `Intensive tillage (${c.bodenbearbeitung_pro_jahr}× per year, limit 3× except cover crops).`);
    if (c.monokultur_jahre > 5) add("NE", "6.1", `Monokultur über ${c.monokultur_jahre} aufeinanderfolgende Jahre (Grenze 5 Jahre).`, `Monoculture for ${c.monokultur_jahre} consecutive years (limit 5 years).`);
    if (c.bodenbearbeitung_pro_jahr > 3 || c.monokultur_jahre > 5) {
      vague("6.1", ["Rechtscharakter von 6.1", "Legal nature of 6.1"], "Formuliert als „will not provide financing“, aber nicht als Ausschlusskriterium gekennzeichnet. Ob eine NFR-Eskalation möglich ist, bleibt offen. Zudem liefern Kreditnehmer diese Daten nicht standardmäßig.", "Worded as “will not provide financing” but not marked as an exclusion criterion, so it is unclear whether NFR escalation is possible. Borrowers also do not provide this data by default.");
      need("Bewirtschaftungsnachweis: Fruchtfolge und Bodenbearbeitung (6.1)", "Farming records: crop rotation and tillage (6.1)");
    }
    if (c.grossprojekt) {
      add("COND", "6.1", "Großprojekt mit hoher Wirkung: Einhaltung von IFC Performance Standards, EBRD Performance Requirements und Äquator-Prinzipien sowie positive UVP nach RL 2011/92/EU.", "Large high-impact project: compliance with IFC Performance Standards, EBRD Performance Requirements and the Equator Principles, plus a positive EIA under Directive 2011/92/EU.");
      need("Positive UVP nach Richtlinie 2011/92/EU inkl. Minderungsmaßnahmen (6.1)", "Positive EIA under Directive 2011/92/EU incl. mitigation measures (6.1)");
      need("Nachweis IFC PS / EBRD PR / Äquator-Prinzipien (6.1)", "Evidence of IFC PS / EBRD PR / Equator Principles (6.1)");
    }
    if (c.entwaldung) add("EX", "6.2", "Abholzung von Primär- oder tropischem Regenwald bzw. Entfernung von HCV2-Wäldern.", "Logging of primary or tropical rainforest or removal of HCV2 forests.");
    if (c.forst_hochrisiko && !c.fsc_pefc) add("EX", "6.2", "Waldbesitzendes Forst-/Zellstoffunternehmen in einem Forest-500-Hochrisikoland ohne FSC- oder PEFC-Zertifizierung.", "Forest-owning forestry/pulp company in a Forest 500 high-risk country without FSC or PEFC certification.");
    if (c.palmoel && !c.rspo) add("EX", "6.2", "Anbau oder Handel von Palmöl ohne RSPO-Mitgliedschaft und RSPO-Zertifizierung (neue Transaktionen).", "Palm oil cultivation or trade without RSPO membership and RSPO certification (new transactions).");
    if (c.palmoel && c.rspo) {
      add("OK", "6.2 / 6.4", "Palmöl mit RSPO-Mitgliedschaft und -Zertifizierung.", "Palm oil with RSPO membership and certification.");
      vague("6.2", ["RSPO-Zertifizierungsstufe", "RSPO certification level"], "Nicht festgelegt, ob „Mass Balance“ reicht oder getrennte Lieferketten (Segregated / Identity Preserved) verlangt sind.", "Not defined whether “Mass Balance” is sufficient or segregated supply chains (Segregated / Identity Preserved) are required.");
    }
    if (c.soja_amazonas && !c.rtrs) add("EX", "6.2", "Anbau oder Handel von Soja aus dem Amazonasbecken ohne RTRS-Zertifizierung.", "Cultivation or trade of soy from the Amazon basin without RTRS certification.");
    if (c.palmoel || c.soja_amazonas || c.entwaldung || c.forst_hochrisiko) {
      vague("6.2", ["Kein Stichtag für Entwaldung", "No deforestation cut-off date"], "Die Richtlinie nennt keinen Stichtag (die EU-Entwaldungsverordnung EUDR nutzt den 31.12.2020) und erfasst weder Rinder noch Soja außerhalb des Amazonas (z. B. Cerrado).", "The policy sets no cut-off date (the EU Deforestation Regulation EUDR uses 31 Dec 2020) and covers neither cattle nor soy outside the Amazon (e.g. Cerrado).");
      need("Zertifikate (RSPO / RTRS / FSC / PEFC) mit Gültigkeit und Umfang (6.2 / 6.4)", "Certificates (RSPO / RTRS / FSC / PEFC) with validity and scope (6.2 / 6.4)");
      need("HCV2-Bewertung durch den Kunden (6.5)", "HCV2 assessment by the client (6.5)");
    }
    if (c.gewaesser_verstoss) add("EX", "6.3", "Keine Einhaltung der nationalen Gewässergüte-Parameter bzw. der Grundwasserrichtlinie 2006/118/EG.", "Non-compliance with national water quality parameters or the Groundwater Directive 2006/118/EC.");

    // ---------------- 7 Glücksspiel ----------------
    if (c.gluecksspiel !== "keins") {
      need("KYC- und AML-Due-Diligence beim Onboarding (7.2)", "KYC and AML due diligence at onboarding (7.2)");
      need("Erste Responsible Gaming Score Card (7.2.1)", "Erste Responsible Gaming Score Card (7.2.1)");
      need("Erste Compliance-Fragebogen (7.2.1)", "Erste compliance questionnaire (7.2.1)");
      if (c.land !== "eu_home") add("NE", "7", "Nur Anbieter im erweiterten EWR (EWR, Erste-Heimmärkte, UK) unter strenger Aufsicht.", "Only operators in the extended EEA (EEA, Erste home markets, UK) under strict supervision.");
      if (!c.compliance_fragebogen) add("NE", "7.2.1", "Compliance-Fragebogen nicht erfüllt: keine Finanzierung und keine sonstigen Bankdienstleistungen.", "Compliance questionnaire not met: no financing and no other banking services.");
      if (c.rechtsstreit) add("NE", "7.2.1", "Verfahren mit Behörden oder Glücksspielaufsicht mit möglicher Auswirkung auf die Lizenz.", "Proceedings with authorities or the gambling regulator that may affect the licence.");
      if (c.kontroverse) add("NE", "7.2.1", "Schwerwiegende Kontroversen im Zusammenhang mit Glücksspiel.", "Severe controversies related to gambling.");
      vague("7.2.1", "„severe controversy“", "Keine Quelle oder Schwelle definiert (z. B. Medienscreening, RepRisk-Index).", "No source or threshold defined (e.g. media screening, RepRisk index).");
      if (c.kundengelder) add("NE", "7.2.1", "Anbieter hält Kundengelder über den Mindesteinlagebetrag hinaus.", "Operator holds client funds above the minimum deposit amount.");
      const min = SCORECARD_MIN[c.gluecksspiel];
      const gl = T(...GAMBLING_LABEL[c.gluecksspiel]);
      if (c.scorecard === null) add("COND", "7.2.1", `Score Card fehlt. Mindestgesamtwert für ${gl}: ${min} Punkte.`, `Score card missing. Minimum total score for ${gl}: ${min} points.`);
      else if (c.scorecard < min || !c.scorecard_mindestwerte) {
        add("EX", "7.2.1",
          `Score Card ${c.scorecard} Punkte${!c.scorecard_mindestwerte ? " bzw. Mindestwerte bei Minderjährigenschutz, Limits oder Spielen auf Kredit verfehlt" : ""} (Mindestgesamtwert ${min}): keine Risikoakzeptanz per NFR-Entscheid.`,
          `Score card ${c.scorecard} points${!c.scorecard_mindestwerte ? " or minimum scores for protection of minors, limits or gambling on credit not met" : ""} (minimum total ${min}): no risk acceptance by NFR decision.`);
      } else if (c.gluecksspiel === "lotterie" && c.humanitaer) add("OK", "7.2.2", "Staatliche Lotterie oder private Lotterie mit humanitärem Zweck mit Mindest-Score: förderfähig für Neufinanzierung.", "State lottery or private lottery with a humanitarian purpose and minimum score: eligible for new financing.");
      else if (c.top3_national) add("OK", "7.2.2", "Anbieter unter den besten 3 Score-Card-Ergebnissen des nationalen Markts: förderfähig für Neufinanzierung.", "Operator among the top 3 score card results in its national market: eligible for new financing.");
      else add("NE", "7.2.2 / 7.2.3", "Score über Minimum: nur sonstige Bankdienstleistungen, keine Neufinanzierung (dafür nötig: Top-3 national oder Lotterie).", "Score above minimum: other banking services only, no new financing (requires national top 3 or lottery).");
    }

    if (!findings.length) {
      if (touchesSector) add("COND", "3.2", "Keine Ausschlussregel greift. Die genannten Nachweise sind trotzdem zu erbringen.", "No exclusion rule applies. The listed evidence must still be provided.");
      else add("OK", "3.2", "Keine sektorspezifische Regel der Richtlinie betroffen.", "No sector-specific rule of the policy applies.");
    }
    return finish({ c, lang, inScope, scopeReasons, findings, evidence, interpretation });
  }

  function finish({ c, lang, inScope, scopeReasons, findings, evidence, interpretation }) {
    const en = lang === "en";
    const verdict = findings.reduce((a, f) => (LEVELS[f.level].rank > LEVELS[a].rank ? f.level : a), "OUT");
    const counts = { OK: 0, COND: 0, NE: 0, EX: 0, OUT: 0 };
    findings.forEach((f) => counts[f.level]++);
    const step = NEXT_STEP[verdict];
    return {
      kunde: c.kunde, inScope, scopeReasons,
      verdict, verdictLabel: en ? LEVELS[verdict].label_en : LEVELS[verdict].label,
      nextStep: { section: step.section, text: en ? step.text_en : step.text }, counts,
      findings: findings.sort((a, b) => LEVELS[b.level].rank - LEVELS[a.level].rank || a.section.localeCompare(b.section, "de", { numeric: true })),
      evidence: [...evidence], interpretation, source: en ? SOURCE_EN : SOURCE,
    };
  }

  /** Nächster Prozessschritt nach Abschnitt 3.1 / 3.2 der Richtlinie. */
  const NEXT_STEP = {
    OUT: { section: "3.2 (1)", text: "Kein Policy-Check erforderlich: Das Geschäft fällt nicht in den Geltungsbereich.", text_en: "No policy check required: the deal is outside the scope of the policy." },
    OK: { section: "3.2 (2)", text: "Richtlinienkonform: ohne weitere Schritte fortfahren.", text_en: "Compliant: proceed without further steps." },
    COND: { section: "3.2 (2)", text: "Fortfahren, sobald die genannten Nachweise vorliegen und geprüft sind. Fehlt ein Nachweis, gilt das Geschäft als nicht konform.", text_en: "Proceed once the listed evidence has been received and checked. If evidence is missing, the deal counts as non-compliant." },
    NE: { section: "3.1 / 3.2 (2)", text: "Nicht im vorab genehmigten Risikoappetit: Geschäft abbrechen oder zur Prüfung im Group-Non-Financial-Risk-Rahmen eskalieren (Risikoakzeptanz per NFR-Entscheid möglich).", text_en: "Outside the pre-approved risk appetite: stop the deal or escalate it for review in the Group non-financial risk framework (risk acceptance by NFR decision possible)." },
    EX: { section: "3.1 / 3.2 (2)", text: "Ausschlusskriterium: nicht genehmigungsfähig. Eine Risikoakzeptanz per NFR-Entscheid ist ausgeschlossen.", text_en: "Exclusion criterion: cannot be approved. Risk acceptance by NFR decision is not possible." },
  };

  /** Kapitel der Richtlinie, für die Gruppierung der Befunde. */
  const CHAPTERS = {
    "1": "Geltungsbereich", "3": "Prozess", "4": "Rüstung", "5": "Energie", "6": "Biodiversität & Landwirtschaft", "7": "Glücksspiel",
  };
  const CHAPTERS_EN = {
    "1": "Scope", "3": "Process", "4": "Defence", "5": "Energy", "6": "Biodiversity & agriculture", "7": "Gambling",
  };
  const chapterOf = (section, lang) => (lang === "en" ? CHAPTERS_EN : CHAPTERS)[String(section).trim().charAt(0)] || (lang === "en" ? "Other" : "Sonstiges");

  /** Fall als kompakte URL-taugliche Zeichenkette (nur Abweichungen von DEFAULTS). */
  function encodeCase(input) {
    const diff = {};
    for (const [k, v] of Object.entries(input || {})) {
      if (!(k in DEFAULTS)) continue;
      if (v === DEFAULTS[k] || (v === "" && DEFAULTS[k] === null)) continue;
      diff[k] = v;
    }
    const json = JSON.stringify(diff);
    const b64 = typeof btoa === "function" ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, "utf8").toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeCase(str) {
    try {
      const b64 = String(str).replace(/-/g, "+").replace(/_/g, "/");
      const json = typeof atob === "function" ? decodeURIComponent(escape(atob(b64))) : Buffer.from(b64, "base64").toString("utf8");
      const obj = JSON.parse(json);
      const out = {};
      for (const [k, v] of Object.entries(obj)) if (k in DEFAULTS) out[k] = v;
      return out;
    } catch (e) { return null; }
  }

  // ---------------- Testfälle aus der Richtlinie ----------------
  const CASES = [
    { id: "kohle_bestand", titel: "Kohlekraftwerksbetreiber, Bestandskunde mit Transitionsplan", title_en: "Coal power operator, existing client with transition plan",
      input: { kunde: "Fernwärme Nord AG (fiktiv)", anteil_kohle_strom: 40, transitionsplan_2025: true, ausstieg_2030: true, laufzeit_bis: 2030, betrag_eur: 25e6 } },
    { id: "kohle_verlaengerung", titel: "Kohleverstromer mit Verlängerung über 2030 hinaus", title_en: "Coal power producer with an extension beyond 2030",
      input: { kunde: "Energie Süd AG (fiktiv)", anteil_kohle_strom: 55, transitionsplan_2025: true, verlaengerung: true, laufzeit_bis: 2034, betrag_eur: 40e6 } },
    { id: "kohle_neukunde_klein", titel: "Neukunde mit 3 % Kohleumsatz", title_en: "New client with 3% coal revenue",
      input: { kunde: "Industriegruppe Ost (fiktiv)", neukunde: true, anteil_kohle_strom: 3, betrag_eur: 15e6 } },
    { id: "kohle_unter_1mio", titel: "Kohlehändler, 800.000 € Ziehung im bestehenden Limit", title_en: "Coal trader, EUR 800,000 drawdown within an existing limit",
      input: { kunde: "Kohlehandel KMU (fiktiv)", anteil_kohle_bergbau: 60, kohle_handel: true, im_limit: true, betrag_eur: 800000 } },
    { id: "stahl", titel: "Stahlwerk mit Kokskohle, ohne Transitionsplan", title_en: "Steel plant using coking coal, no transition plan",
      input: { kunde: "Stahlwerk Mitte (fiktiv)", kohle_metallurgisch: true, betrag_eur: 60e6 } },
    { id: "gas_exploration", titel: "Gas-Exploration „für die Energiesicherheit“", title_en: "Gas exploration “for energy security”",
      input: { kunde: "Gasförderung Adria (fiktiv)", anteil_oel_gas: 90, explorations_projekt: true, gas_energiesicherheit: true, umwelt_aktionsplan: true, stakeholder_plan: true, finanzierung: "projekt", betrag_eur: 80e6 } },
    { id: "oelsand", titel: "Ölkonzern mit 25 % Ölsand-Umsatz", title_en: "Oil company with 25% oil sands revenue",
      input: { kunde: "Petro Global (fiktiv)", anteil_oel_gas: 100, anteil_unkonventionell: 25, betrag_eur: 100e6 } },
    { id: "wasserkraft_natura", titel: "Kleinwasserkraftwerk in Natura 2000, als taxonomiekonform eingestuft", title_en: "Small hydropower plant in a Natura 2000 site, classified as Taxonomy-aligned",
      input: { kunde: "Wasserkraft Alpin GmbH (fiktiv)", wasserkraft: true, kleinwasserkraft: true, schutzgebiet: true, taxonomie: true, uvp: true, finanzierung: "projekt", betrag_eur: 6e6 } },
    { id: "palmoel", titel: "Palmölhändler mit RSPO (Mass Balance)", title_en: "Palm oil trader with RSPO (mass balance)",
      input: { kunde: "Tropic Oils Trading (fiktiv)", palmoel: true, rspo: true, finanzierung: "handel", betrag_eur: 12e6 } },
    { id: "ruestung_dualuse", titel: "Dual-Use-Elektronik nach NATO-Staat ohne NFR-CI-Wert", title_en: "Dual-use electronics to a NATO country without NFR-CI value",
      input: { kunde: "Sensortechnik GmbH (fiktiv)", waffen: "dual_use", land: "nato", nfr_ci: null, kyc_aml: true, betrag_eur: 3e6 } },
    { id: "ruestung_kontrovers", titel: "Zulieferer für Streumunition", title_en: "Supplier for cluster munitions",
      input: { kunde: "Munitionswerk (fiktiv)", waffen: "kontrovers", kyc_aml: true, betrag_eur: 2e6 } },
    { id: "gluecksspiel", titel: "Sportwettenanbieter mit Score 108", title_en: "Sports betting operator with score 108",
      input: { kunde: "BetNow (fiktiv)", gluecksspiel: "wetten", anteil_gluecksspiel: 100, scorecard: 108, betrag_eur: 5e6 } },
    { id: "agrar", titel: "Agrarbetrieb, Mais-Monokultur seit 7 Jahren", title_en: "Farm with maize monoculture for 7 years",
      input: { kunde: "Agrar Marchfeld (fiktiv)", monokultur_jahre: 7, bodenbearbeitung_pro_jahr: 4, betrag_eur: 2e6 } },
  ];

  return { LEVELS, DEFAULTS, CASES, SCORECARD_MIN, SOURCE, NEXT_STEP, CHAPTERS, chapterOf, evaluate, encodeCase, decodeCase };
});
