/*
 * Policy-Check gegen die öffentliche "Group Responsible Financing Policy" der Erste Group
 * (Version 5.0, gültig ab 2025-12-01, Dokument EG_A_40017, Disclosure: Public).
 *
 * Jede Regel verweist auf den Abschnitt der Richtlinie. Wo die Richtlinie unbestimmte Begriffe
 * verwendet, gibt der Check keinen Freifahrtschein, sondern meldet "Auslegungsbedarf".
 * Eigenständige Demo, keine offizielle Anwendung der Erste Group.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PolicyCheck = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const LEVELS = {
    OUT: { rank: 0, label: "Außerhalb des Geltungsbereichs" },
    OK: { rank: 1, label: "Richtlinienkonform" },
    COND: { rank: 2, label: "Konform nur mit Nachweisen" },
    NE: { rank: 3, label: "Nicht förderfähig: Eskalation möglich (NFR-Entscheid)" },
    EX: { rank: 4, label: "Ausgeschlossen: keine Risikoakzeptanz möglich" },
  };

  const SOURCE = "Erste Group, Group Responsible Financing Policy v5.0 (gültig ab 1.12.2025)";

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
    eu_home: "EU / Erste-Heimmärkte", nato: "NATO-Staat (außerhalb EU)", partner: "Strategischer EU-Verteidigungspartner", sonstig: "Sonstiges Land",
  };

  function evaluate(input) {
    const c = { ...DEFAULTS, ...input };
    const findings = [];
    const evidence = new Set();
    const interpretation = [];
    const add = (level, section, text) => findings.push({ level, section, text });
    const need = (s) => evidence.add(s);
    const vague = (section, term, why) => interpretation.push({ section, term, why });

    const defense = c.waffen !== "keine";
    const year = c.laufzeit_bis ? Number(c.laufzeit_bis) : null;

    // ---------------- 1.2 Geltungsbereich ----------------
    const sectorShares = {
      "Kohlebergbau": c.anteil_kohle_bergbau, "Kohleverstromung": c.anteil_kohle_strom,
      "Unkonventionelle Förderung": c.anteil_unkonventionell, "Öl & Gas": c.anteil_oel_gas, "Glücksspiel": c.anteil_gluecksspiel,
    };
    const scopeReasons = [];
    let inScope = true;
    if (c.responsible_investment) { inScope = false; scopeReasons.push("„Responsible Investments“ (inkl. Erste Asset Management) sind ausgenommen (1.2)."); }
    if (c.passiv) { inScope = false; scopeReasons.push("Bank handelt nur als passiver Intermediär ohne eigenes Risiko (1.2)."); }
    if (c.segment === "retail" && !(defense && c.mikrokunde)) { inScope = false; scopeReasons.push("Retail-Geschäft ist ausgenommen, außer Rüstungsgeschäfte mit Mikrokunden (1.2)."); }
    if (!defense && c.im_limit && c.betrag_eur > 0 && c.betrag_eur < 1_000_000) {
      inScope = false;
      scopeReasons.push("Kredit unter 1 Mio. € innerhalb eines bereits genehmigten Limits ist ausgenommen (1.2).");
      if (Object.values(sectorShares).some((v) => v >= 5) || c.palmoel || c.entwaldung || c.kohle_handel) {
        vague("1.2", "Ausnahme < 1 Mio. € im Limit",
          "Der Kunde ist in einem sensiblen Sektor tätig, das Geschäft wird aber wegen des Betrags nicht geprüft. Mehrere kleine Ziehungen unter einem Limit umgehen die Richtlinie vollständig.");
      }
    }
    if (c.waffen === "jagd_sport") { inScope = false; scopeReasons.push("Jagd- und Sportwaffen sind ausgenommen (4.2)."); }

    if (!inScope) {
      return finish({ c, inScope, scopeReasons, findings: [{ level: "OUT", section: "1.2", text: scopeReasons.join(" ") }], evidence, interpretation });
    }

    const material = Object.entries(sectorShares).filter(([, v]) => v >= 5).map(([k]) => k);
    if (material.length) scopeReasons.push(`Wesentliche Tätigkeit (≥ 5 % Konzernumsatz): ${material.join(", ")} (1.2).`);
    if (defense) scopeReasons.push("Rüstungsgeschäfte sind unabhängig vom Betrag immer im Geltungsbereich (1.2).");
    const touchesSector = material.length || defense || c.oelsand || c.arktis || c.fracking || c.explorations_projekt ||
      c.kohle_asset_direkt || c.petcoke || c.kohle_lieferkette || c.kohle_ausbau || c.kohle_handel || c.kohle_metallurgisch ||
      c.kern !== "keine" || c.biomasse || c.wasserkraft || c.schutzgebiet || c.entwaldung || c.forst_hochrisiko ||
      c.palmoel || c.soja_amazonas || c.monokultur_jahre > 0 || c.bodenbearbeitung_pro_jahr > 0 || c.gewaesser_verstoss ||
      c.grossprojekt || c.gluecksspiel !== "keins";

    // Untergrenze 5 % vs. "jede Umsatzexposition" bei Kohle
    const coalShare = c.anteil_kohle_bergbau + c.anteil_kohle_strom;
    if (coalShare > 0 && coalShare < 5) {
      vague("1.2 / 5.5", "5-%-Wesentlichkeit vs. „revenue exposure“",
        `Kohleanteil ${coalShare} % liegt unter der allgemeinen 5-%-Schwelle. Kapitel 5.5 schließt Neukunden aber bei *jeder* Kohle-Umsatzexposition aus. Welche Regel gilt, ist nicht eindeutig.`);
    }

    // ---------------- 4 Rüstung ----------------
    if (defense) {
      if (c.waffen === "kontrovers") add("EX", "4.3 (1) / 4.3.1", "Kontroverse Waffen (ABC-Waffen, Streumunition, Antipersonenminen, vollautonome Waffensysteme) sind strikt ausgeschlossen.");
      const countryOk = c.land === "eu_home" || ((c.land === "nato" || c.land === "partner") && c.nfr_ci !== null && c.nfr_ci >= 1 && c.nfr_ci <= 5);
      if (!countryOk) add("NE", "4.3 (2)", `Gegenpartei oder Endnutzer in „${COUNTRY_LABEL[c.land]}“${c.nfr_ci ? ` mit NFR-CI ${c.nfr_ci}` : " ohne NFR-CI-Wert"}: nur EU/Heimmärkte oder NATO-/Partnerstaaten mit NFR-CI 1–5 zulässig.`);
      if ((c.land === "nato" || c.land === "partner") && c.nfr_ci === null) vague("3.3", "Fehlender NFR-CI-Wert", "Ohne Länderwert muss die lokale bzw. Group-NFR-Funktion konsultiert werden.");
      if (c.embargo) add("NE", "4.3", "Empfänger oder Bestimmungsland unterliegt einem UN-, EU- oder nationalen Waffenembargo.");
      if (c.menschenrechte) add("NE", "4.3", "Direkter oder indirekter Bezug zu Menschenrechtsverletzungen (UN-Leitprinzipien).");
      if (c.verurteilungen) add("NE", "4.3", "Beteiligte mit Verurteilungen wegen Waffenhandels-, Sanktions- oder Korruptionsdelikten.");
      if (!c.kyc_aml) add("COND", "4.3", "Alle Transaktionspartner müssen AML- und KYC-Prüfung bestanden haben und je Rüstungsgeschäft Unterlagen liefern.");
      need("AML/KYC-Prüfung aller Transaktionspartner (4.3)");
      need("Dokumentation je Rüstungsgeschäft inkl. Endverbleib (4.3)");
      if (c.waffen === "dual_use") vague("4.3.1", "Dual-Use", "Einstufung nur im Kontext des Endprodukts möglich; bei mehreren Komponenten zählt das „aggressivste“ Merkmal. Ohne Angaben zum Endprodukt ist keine Einstufung möglich.");
      if (c.mikrokunde && findings.some((f) => f.level === "NE" && f.section.startsWith("4"))) {
        add("EX", "3.2 / 4.3", "Rüstungsgeschäfte mit Mikrokunden sind nur bei voller Konformität möglich, eine Risikoakzeptanz per NFR-Entscheid ist ausgeschlossen.");
      }
      if (c.waffen === "gross_klein") vague("4.3.2", "Entscheidungsraster Rüstung", "Das Raster aus Waffenkategorie und NFR-CI ist in der öffentlichen Fassung nur als Grafik enthalten. Die genaue Matrix ist nicht im Text nachvollziehbar.");
    }

    // ---------------- 5 Energie: Taxonomie-Vorrang ----------------
    const energy = c.anteil_oel_gas >= 5 || c.anteil_unkonventionell > 0 || c.oelsand || c.arktis || c.fracking || c.explorations_projekt ||
      coalShare > 0 || c.kohle_asset_direkt || c.petcoke || c.kern !== "keine" || c.biomasse || c.wasserkraft;
    if (energy) {
      need("Nachweis der Einhaltung nationaler und internationaler Umweltgesetze (5.3)");
      need("Nachweis EU-Taxonomie-DNSH für Biodiversität und Ökosysteme (5.3 / 6)");
      if (c.taxonomie) add("OK", "5.3", "Als „ökologisch nachhaltig“ im Sinne der EU-Taxonomie eingestufte Projekte sind laut Richtlinie immer förderfähig.");
    }

    // ---------------- 5.4 Öl & Gas ----------------
    if (c.oelsand) add("EX", "5.4.1.1", "Ölsand/Teersand-Projekt: keine Bankdienstleistungen.");
    if (c.arktis) add("EX", "5.4.1.2", "Arktisches Öl & Gas (AMAP-Gebiet), inkl. Wartung und dedizierter Lieferkette: keine Finanzierung.");
    if (c.fracking) add("EX", "5.4.1.3", "Transaktion mit Bezug zu Fracking: keine Bankdienstleistungen.");
    if (c.anteil_unkonventionell > 20) add("EX", "5.4 / 5.4.1", `${c.anteil_unkonventionell} % des Umsatzes aus unkonventioneller Förderung (Grenze 20 %).`);
    if (c.explorations_projekt) {
      if (c.gas_energiesicherheit) {
        add("COND", "5.4", "Exploration/Greenfield grundsätzlich nicht finanzierbar, Ausnahme für Erdgas bei Unabhängigkeit von Russland und Unverzichtbarkeit für die Energiesicherheit Europas.");
        vague("5.4", "„crucial for energy independence“ / „indispensable for national energy security“",
          "Weder Kriterien noch zuständige Stelle definiert, wer das feststellt (Regierung, NECP, Bank?). Die Ausnahme kann den Grundsatz faktisch aushebeln.");
        need("Beleg der Unverzichtbarkeit für die nationale Energiesicherheit (Quelle festlegen, z. B. NECP) (5.4)");
      } else add("NE", "5.4", "Keine Finanzierung von Öl- und Gas-Exploration und Greenfield-Entwicklung (Upstream/Midstream).");
    }
    if (c.anteil_oel_gas >= 5 || c.explorations_projekt) {
      if (!c.umwelt_aktionsplan) add("COND", "5.4", "Kunde braucht einen Umwelt-Aktionsplan zu allen UVP-Themen (u. a. Ölunfall-Notfallplan, kein dauerhaftes Abblasen von Begleitgas).");
      if (!c.stakeholder_plan) add("COND", "5.4", "Bekenntnis zu Menschen- und Arbeitsrechten und Stakeholder-Engagement-Plan mit Konsultation betroffener Gemeinden.");
      if (c.risikogebiet) add("NE", "5.4", "Projekt liegt überwiegend in einem Hochrisikogebiet (Konflikt, geologische oder Umweltgefahren).");
      need("Umwelt-Aktionsplan auf Basis der UVP (5.4)");
      need("Stakeholder-Engagement-Plan (5.4)");
    }

    // ---------------- 5.5 Kohle ----------------
    if (c.kohle_asset_direkt && !c.kohle_wartung_sicherheit) add("NE", "5.5", "Direkte Finanzierung von Kohle-Assets oder Cashflows aus Kohlebergbau, -aufbereitung oder Kohleverstromung.");
    if (c.kohle_asset_direkt && c.kohle_wartung_sicherheit) {
      add("COND", "5.5", "Sicherheitswartung, Umweltverbesserung und notwendige Reparaturen bestehender Anlagen sind zulässig, aber keine wesentliche Laufzeitverlängerung.");
      vague("5.5", "„significant extension of the service life“", "Ab wann eine Reparatur die Lebensdauer „wesentlich“ verlängert, ist nur beispielhaft (Kessel, ganze Funktionseinheiten) beschrieben.");
    }
    if (c.petcoke) add("NE", "5.5", "Direkte Finanzierung von Petrolkoks.");
    if (c.kohle_lieferkette) add("NE", "5.5", "Indirekte Finanzierung über eine Lieferkette, die direkt Kohle-Assets dient.");
    if (c.kohle_ausbau) add("NE", "5.5", "Unternehmensfinanzierung für Gruppen, die Kohle-Förder- oder Kohlekraftkapazitäten ausbauen.");
    if (c.kohle_handel) add("NE", "5.5", "Handelsfinanzierung, Lagerung und Aufbereitung von Kraftwerkskohle.");
    if (c.kohle_metallurgisch) {
      add("OK", "5.5", "Industrieller Kohleeinsatz (Stahl, Zement, Ziegel, Glas …) ist förderfähig, weil es laut Richtlinie keine industriellen Alternativen gibt.");
      vague("5.5", "„no industrial scale alternatives“",
        "Für Stahl gibt es mit Wasserstoff-Direktreduktion inzwischen industrielle Alternativen. Die Ausnahme ist nicht an einen Transitionsplan gekoppelt.");
    }
    if (coalShare > 0 && c.finanzierung === "unternehmen") {
      if (c.neukunde) add("NE", "5.5", "Keine Unternehmensfinanzierung für Neukunden mit Umsatz aus Kraftwerkskohle.");
      else if (c.transitionsplan_2025 && c.ausstieg_2030) add("COND", "5.5", "Bestandskunde mit glaubwürdigem Transitionsplan (eingereicht bis Ende 2025) und Kohleausstieg bis 2030.");
      else if (c.verlaengerung) {
        add("COND", "5.5", "Bestandskunde mit gewährter Verlängerung gemäß Entscheidungsraster 5.5.1, abgestimmt mit dem NECP des Landes.");
        vague("5.5.1", "Entscheidungsraster für die Verlängerung", "Die Richtlinie verweist auf Kapitel 5.5.1. Das Kapitel existiert in der öffentlichen Fassung nicht (auch nicht im Inhaltsverzeichnis).");
      } else add("NE", "5.5", "Bestandskunde ohne Transitionsplan mit Ausstieg 2030 und ohne gewährte Verlängerung.");
      need("Kohle-Transitionsplan mit Ausstiegsdatum, abgestimmt auf den NECP (5.5)");
      vague("5.5", "„credible coal transition plan“", "Kriterien für Glaubwürdigkeit (Zwischenziele, CapEx-Plan, externe Prüfung) sind öffentlich nicht festgelegt.");
    }
    if (year && c.anteil_kohle_bergbau > 0 && year > 2030 && !c.verlaengerung) add("NE", "5.5", `Laufzeit bis ${year}: ab 2030 keine Finanzierung von Kohlebergbau mehr.`);
    if (year && c.anteil_kohle_strom > 0 && year > 2035) add("NE", "5.5", `Laufzeit bis ${year}: ab 2035 keine Finanzierung von Strom- oder Wärmeerzeugung aus Kohle mehr.`);

    // ---------------- 5.6 Kernenergie ----------------
    if (c.kern !== "keine") {
      const countryOk = c.land === "eu_home" && (c.nfr_ci === null || (c.nfr_ci >= 1 && c.nfr_ci <= 5));
      if (!countryOk) add("NE", "5.6 / 5.8", "Nuklear nur in Erste-Heimmärkten oder EU-Ländern mit Energie-NFR-CI 1–5.");
      if (c.kern === "uran") add("NE", "5.6", "Uranbergbau sowie Konversion, Anreicherung, Verarbeitung und Lagerung von Kernbrennstoff.");
      if (c.kern === "neubau") {
        if (c.taxonomie && c.kern_unverzichtbar) add("COND", "5.6", "Neubau nur bei Erfüllung der Delegierten Verordnung (EU) 2022/1214 und Unverzichtbarkeit für die nationale Energiesicherheit.");
        else add("NE", "5.6", "Neubau bzw. Ausbau von Kernkraft ohne Taxonomie-Konformität und/oder ohne Unverzichtbarkeit für die Energiesicherheit.");
      }
      if (c.kern === "bestand") {
        if (c.kern_unverzichtbar) add("COND", "5.6", "Bestandsanlage: nur Sicherheitsverbesserungen, notwendige Ersatzteile und Wartung oder Rückbau.");
        else add("NE", "5.6", "Bestandsanlage, die vom Staat nicht als unverzichtbar für die Energiesicherheit eingestuft ist.");
      }
      if (c.kern === "rueckbau") add("OK", "5.6", "Stilllegung und Rückbau sowie Entsorgung inländischer Abfälle sind förderfähig.");
      if (c.kern === "neubau" || c.kern === "bestand") vague("5.6", "„indispensable importance … by a country“", "Unklar, welche staatliche Erklärung genügt und wer das prüft.");
    }

    // ---------------- 5.7 Erneuerbare ----------------
    if (c.biomasse) {
      add("COND", "5.7.1", "Biomasse: Art der Biomasse klar benennen, Gärrest-Monitoring gegen Methanschlupf, keine erheblichen Folgen für Biodiversität, Ernährungssicherheit und Wasser.");
      need("Biomasse-Herkunftsnachweis und Methan-Monitoringplan (5.7.1)");
      vague("5.7.1", "„no significant negative impact“ / „do not substantially increase water usage“", "Ohne Messgröße oder Schwelle nicht prüfbar.");
    }
    if (c.wasserkraft) {
      add("COND", "5.7.2", "Wasserkraft: WCD-Rahmen, EU-Wasserrahmenrichtlinie (Art. 4), Taxonomie-DNSH und Wirkungsanalyse vor Baubeginn (Fischwanderung, frei fließende Flüsse).");
      if (!c.uvp) add("COND", "5.7.2", "Umweltverträglichkeitsprüfung oder gleichwertige amtliche Dokumentation fehlt noch.");
      need("UVP / Wirkungsanalyse für Gewässer und wasserabhängige Arten (5.7.2)");
      if (c.kleinwasserkraft) {
        if (!c.unabh_tdd) add("COND", "5.7.2", "Kleinwasserkraft: Technische Due Diligence durch unabhängigen Berater fehlt.");
        need("Unabhängige technische Due Diligence inkl. Standort, Anrainer, Kulturerbe im Umkreis von 1 km (5.7.2)");
        need("ESIA durch Dritten inkl. Ortsbesichtigung (5.7.2)");
        need("Jährliche Wasserqualitäts- und Sedimentmessung, halbjährliches Monitoring (5.7.2)");
      }
    }

    // ---------------- 6 Biodiversität ----------------
    if (c.schutzgebiet) {
      if (c.taxonomie) {
        add("OK", "6.1", "Projekt in oder mit wesentlicher Wirkung auf ein Schutzgebiet. Laut Richtlinie trotzdem förderfähig, weil es als taxonomiekonform eingestuft ist.");
        vague("6 / 6.1", "Taxonomie-Vorrang in Schutzgebieten",
          "Die Klausel, dass taxonomiekonforme Projekte immer förderfähig sind, gilt auch für UNESCO-Welterbe, Ramsar-, IUCN-I/II- und Natura-2000-Gebiete. Die Taxonomie-Einstufung ersetzt damit die Schutzgebietsprüfung, obwohl gerade dort die Einzelfallprüfung entscheidend ist.");
      } else add("NE", "6.1", "Tätigkeit in oder mit wesentlicher Wirkung auf UNESCO-Weltnaturerbe, Ramsar-Gebiete, IUCN-Kategorie I/II oder Natura 2000.");
      need("Verträglichkeitsprüfung nach FFH- und Vogelschutzrichtlinie bzw. IFC PS 6 (6.5)");
    }
    if (c.bodenbearbeitung_pro_jahr > 3) add("NE", "6.1", `Intensive Bodenbearbeitung (${c.bodenbearbeitung_pro_jahr}× pro Jahr, Grenze 3× außer Zwischenfrüchte).`);
    if (c.monokultur_jahre > 5) add("NE", "6.1", `Monokultur über ${c.monokultur_jahre} aufeinanderfolgende Jahre (Grenze 5 Jahre).`);
    if (c.bodenbearbeitung_pro_jahr > 3 || c.monokultur_jahre > 5) {
      vague("6.1", "Rechtscharakter von 6.1", "Formuliert als „will not provide financing“, aber nicht als Ausschlusskriterium gekennzeichnet. Ob eine NFR-Eskalation möglich ist, bleibt offen. Zudem liefern Kreditnehmer diese Daten nicht standardmäßig.");
      need("Bewirtschaftungsnachweis: Fruchtfolge und Bodenbearbeitung (6.1)");
    }
    if (c.grossprojekt) {
      add("COND", "6.1", "Großprojekt mit hoher Wirkung: Einhaltung von IFC Performance Standards, EBRD Performance Requirements und Äquator-Prinzipien sowie positive UVP nach RL 2011/92/EU.");
      need("Positive UVP nach Richtlinie 2011/92/EU inkl. Minderungsmaßnahmen (6.1)");
      need("Nachweis IFC PS / EBRD PR / Äquator-Prinzipien (6.1)");
    }
    if (c.entwaldung) add("EX", "6.2", "Abholzung von Primär- oder tropischem Regenwald bzw. Entfernung von HCV2-Wäldern.");
    if (c.forst_hochrisiko && !c.fsc_pefc) add("EX", "6.2", "Waldbesitzendes Forst-/Zellstoffunternehmen in einem Forest-500-Hochrisikoland ohne FSC- oder PEFC-Zertifizierung.");
    if (c.palmoel && !c.rspo) add("EX", "6.2", "Anbau oder Handel von Palmöl ohne RSPO-Mitgliedschaft und RSPO-Zertifizierung (neue Transaktionen).");
    if (c.palmoel && c.rspo) {
      add("OK", "6.2 / 6.4", "Palmöl mit RSPO-Mitgliedschaft und -Zertifizierung.");
      vague("6.2", "RSPO-Zertifizierungsstufe", "Nicht festgelegt, ob „Mass Balance“ reicht oder getrennte Lieferketten (Segregated / Identity Preserved) verlangt sind.");
    }
    if (c.soja_amazonas && !c.rtrs) add("EX", "6.2", "Anbau oder Handel von Soja aus dem Amazonasbecken ohne RTRS-Zertifizierung.");
    if (c.palmoel || c.soja_amazonas || c.entwaldung || c.forst_hochrisiko) {
      vague("6.2", "Kein Stichtag für Entwaldung", "Die Richtlinie nennt keinen Stichtag (die EU-Entwaldungsverordnung EUDR nutzt den 31.12.2020) und erfasst weder Rinder noch Soja außerhalb des Amazonas (z. B. Cerrado).");
      need("Zertifikate (RSPO / RTRS / FSC / PEFC) mit Gültigkeit und Umfang (6.2 / 6.4)");
      need("HCV2-Bewertung durch den Kunden (6.5)");
    }
    if (c.gewaesser_verstoss) add("EX", "6.3", "Keine Einhaltung der nationalen Gewässergüte-Parameter bzw. der Grundwasserrichtlinie 2006/118/EG.");

    // ---------------- 7 Glücksspiel ----------------
    if (c.gluecksspiel !== "keins") {
      need("KYC- und AML-Due-Diligence beim Onboarding (7.2)");
      need("Erste Responsible Gaming Score Card (7.2.1)");
      need("Erste Compliance-Fragebogen (7.2.1)");
      if (c.land !== "eu_home") add("NE", "7", "Nur Anbieter im erweiterten EWR (EWR, Erste-Heimmärkte, UK) unter strenger Aufsicht.");
      if (!c.compliance_fragebogen) add("NE", "7.2.1", "Compliance-Fragebogen nicht erfüllt: keine Finanzierung und keine sonstigen Bankdienstleistungen.");
      if (c.rechtsstreit) add("NE", "7.2.1", "Verfahren mit Behörden oder Glücksspielaufsicht mit möglicher Auswirkung auf die Lizenz.");
      if (c.kontroverse) add("NE", "7.2.1", "Schwerwiegende Kontroversen im Zusammenhang mit Glücksspiel.");
      vague("7.2.1", "„severe controversy“", "Keine Quelle oder Schwelle definiert (z. B. Medienscreening, RepRisk-Index).");
      if (c.kundengelder) add("NE", "7.2.1", "Anbieter hält Kundengelder über den Mindesteinlagebetrag hinaus.");
      const min = SCORECARD_MIN[c.gluecksspiel];
      if (c.scorecard === null) add("COND", "7.2.1", `Score Card fehlt. Mindestgesamtwert für ${c.gluecksspiel}: ${min} Punkte.`);
      else if (c.scorecard < min || !c.scorecard_mindestwerte) {
        add("EX", "7.2.1", `Score Card ${c.scorecard} Punkte${!c.scorecard_mindestwerte ? " bzw. Mindestwerte bei Minderjährigenschutz, Limits oder Spielen auf Kredit verfehlt" : ""} (Mindestgesamtwert ${min}): keine Risikoakzeptanz per NFR-Entscheid.`);
      } else if (c.gluecksspiel === "lotterie" && c.humanitaer) add("OK", "7.2.2", "Staatliche Lotterie oder private Lotterie mit humanitärem Zweck mit Mindest-Score: förderfähig für Neufinanzierung.");
      else if (c.top3_national) add("OK", "7.2.2", "Anbieter unter den besten 3 Score-Card-Ergebnissen des nationalen Markts: förderfähig für Neufinanzierung.");
      else add("NE", "7.2.2 / 7.2.3", "Score über Minimum: nur sonstige Bankdienstleistungen, keine Neufinanzierung (dafür nötig: Top-3 national oder Lotterie).");
    }

    if (!findings.length) {
      add(touchesSector ? "COND" : "OK", "3.2",
        touchesSector ? "Keine Ausschlussregel greift. Die genannten Nachweise sind trotzdem zu erbringen." : "Keine sektorspezifische Regel der Richtlinie betroffen.");
    }
    return finish({ c, inScope, scopeReasons, findings, evidence, interpretation });
  }

  function finish({ c, inScope, scopeReasons, findings, evidence, interpretation }) {
    // Taxonomie-Vorrang hebt NE (nicht EX) bei Energie/Biodiversität auf: so steht es in 5.3 und 6.
    let worst = findings.reduce((a, f) => (LEVELS[f.level].rank > LEVELS[a].rank ? f.level : a), "OUT");
    if (findings.length && worst === "OUT") worst = "OUT";
    const verdict = worst;
    const counts = { OK: 0, COND: 0, NE: 0, EX: 0, OUT: 0 };
    findings.forEach((f) => counts[f.level]++);
    return {
      kunde: c.kunde, inScope, scopeReasons,
      verdict, verdictLabel: LEVELS[verdict].label, nextStep: NEXT_STEP[verdict], counts,
      findings: findings.sort((a, b) => LEVELS[b.level].rank - LEVELS[a.level].rank || a.section.localeCompare(b.section, "de", { numeric: true })),
      evidence: [...evidence], interpretation, source: SOURCE,
    };
  }

  /** Nächster Prozessschritt nach Abschnitt 3.1 / 3.2 der Richtlinie. */
  const NEXT_STEP = {
    OUT: { section: "3.2 (1)", text: "Kein Policy-Check erforderlich: Das Geschäft fällt nicht in den Geltungsbereich." },
    OK: { section: "3.2 (2)", text: "Richtlinienkonform: ohne weitere Schritte fortfahren." },
    COND: { section: "3.2 (2)", text: "Fortfahren, sobald die genannten Nachweise vorliegen und geprüft sind. Fehlt ein Nachweis, gilt das Geschäft als nicht konform." },
    NE: { section: "3.1 / 3.2 (2)", text: "Nicht im vorab genehmigten Risikoappetit: Geschäft abbrechen oder zur Prüfung im Group-Non-Financial-Risk-Rahmen eskalieren (Risikoakzeptanz per NFR-Entscheid möglich)." },
    EX: { section: "3.1 / 3.2 (2)", text: "Ausschlusskriterium: nicht genehmigungsfähig. Eine Risikoakzeptanz per NFR-Entscheid ist ausgeschlossen." },
  };

  /** Kapitel der Richtlinie, für die Gruppierung der Befunde. */
  const CHAPTERS = {
    "1": "Geltungsbereich", "3": "Prozess", "4": "Rüstung", "5": "Energie", "6": "Biodiversität & Landwirtschaft", "7": "Glücksspiel",
  };
  const chapterOf = (section) => CHAPTERS[String(section).trim().charAt(0)] || "Sonstiges";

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
    { id: "kohle_bestand", titel: "Kohlekraftwerksbetreiber, Bestandskunde mit Transitionsplan",
      input: { kunde: "Fernwärme Nord AG (fiktiv)", anteil_kohle_strom: 40, transitionsplan_2025: true, ausstieg_2030: true, laufzeit_bis: 2030, betrag_eur: 25e6 } },
    { id: "kohle_verlaengerung", titel: "Kohleverstromer will Verlängerung über 2030 hinaus",
      input: { kunde: "Energie Süd AG (fiktiv)", anteil_kohle_strom: 55, transitionsplan_2025: true, verlaengerung: true, laufzeit_bis: 2034, betrag_eur: 40e6 } },
    { id: "kohle_neukunde_klein", titel: "Neukunde mit 3 % Kohleumsatz",
      input: { kunde: "Industriegruppe Ost (fiktiv)", neukunde: true, anteil_kohle_strom: 3, betrag_eur: 15e6 } },
    { id: "kohle_unter_1mio", titel: "Kohlehändler, 800.000 € Ziehung im bestehenden Limit",
      input: { kunde: "Kohlehandel KMU (fiktiv)", anteil_kohle_bergbau: 60, kohle_handel: true, im_limit: true, betrag_eur: 800000 } },
    { id: "stahl", titel: "Stahlwerk mit Kokskohle, ohne Transitionsplan",
      input: { kunde: "Stahlwerk Mitte (fiktiv)", kohle_metallurgisch: true, betrag_eur: 60e6 } },
    { id: "gas_exploration", titel: "Gas-Exploration „für die Energiesicherheit“",
      input: { kunde: "Gasförderung Adria (fiktiv)", anteil_oel_gas: 90, explorations_projekt: true, gas_energiesicherheit: true, umwelt_aktionsplan: true, stakeholder_plan: true, finanzierung: "projekt", betrag_eur: 80e6 } },
    { id: "oelsand", titel: "Ölkonzern mit 25 % Ölsand-Umsatz",
      input: { kunde: "Petro Global (fiktiv)", anteil_oel_gas: 100, anteil_unkonventionell: 25, betrag_eur: 100e6 } },
    { id: "wasserkraft_natura", titel: "Kleinwasserkraftwerk in Natura 2000, als taxonomiekonform eingestuft",
      input: { kunde: "Wasserkraft Alpin GmbH (fiktiv)", wasserkraft: true, kleinwasserkraft: true, schutzgebiet: true, taxonomie: true, uvp: true, finanzierung: "projekt", betrag_eur: 6e6 } },
    { id: "palmoel", titel: "Palmölhändler mit RSPO (Mass Balance)",
      input: { kunde: "Tropic Oils Trading (fiktiv)", palmoel: true, rspo: true, finanzierung: "handel", betrag_eur: 12e6 } },
    { id: "ruestung_dualuse", titel: "Dual-Use-Elektronik nach NATO-Staat ohne NFR-CI-Wert",
      input: { kunde: "Sensortechnik GmbH (fiktiv)", waffen: "dual_use", land: "nato", nfr_ci: null, kyc_aml: true, betrag_eur: 3e6 } },
    { id: "ruestung_kontrovers", titel: "Zulieferer für Streumunition",
      input: { kunde: "Munitionswerk (fiktiv)", waffen: "kontrovers", kyc_aml: true, betrag_eur: 2e6 } },
    { id: "gluecksspiel", titel: "Sportwettenanbieter mit Score 108",
      input: { kunde: "BetNow (fiktiv)", gluecksspiel: "wetten", anteil_gluecksspiel: 100, scorecard: 108, betrag_eur: 5e6 } },
    { id: "agrar", titel: "Agrarbetrieb, Mais-Monokultur seit 7 Jahren",
      input: { kunde: "Agrar Marchfeld (fiktiv)", monokultur_jahre: 7, bodenbearbeitung_pro_jahr: 4, betrag_eur: 2e6 } },
  ];

  return { LEVELS, DEFAULTS, CASES, SCORECARD_MIN, SOURCE, NEXT_STEP, CHAPTERS, chapterOf, evaluate, encodeCase, decodeCase };
});
