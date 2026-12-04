/*
 * Sprachumschaltung Deutsch / Englisch für alle Prototypen.
 * Im <head> laden (synchron), damit die Sprache vor dem ersten Zeichnen feststeht.
 *
 * Statische Inhalte:
 *   <span data-l="de">…</span><span data-l="en">…</span>   → das jeweils andere wird per CSS ausgeblendet
 *   <button data-en="Start">Starten</button>                → Text wird bei Englisch ersetzt
 *   <input placeholder="Suche" data-ph-en="Search">          → Platzhalter wird ersetzt
 * Dynamische Inhalte im Seitenskript: t("Deutsch", "English"), I18N.locale für Zahlen.
 *
 * Reihenfolge: ?lang=de|en in der Adresse, sonst gespeicherte Wahl, sonst Browsersprache.
 */
(function () {
  "use strict";
  const params = new URLSearchParams(location.search);
  let stored = null;
  try { stored = localStorage.getItem("sfLang"); } catch (e) { /* Speicher gesperrt */ }
  let lang = params.get("lang") || stored || ((navigator.language || "").toLowerCase().startsWith("de") ? "de" : "en");
  if (lang !== "de" && lang !== "en") lang = "en";
  try { localStorage.setItem("sfLang", lang); } catch (e) { /* egal */ }

  const root = document.documentElement;
  root.lang = lang;
  root.classList.add("l-" + lang);

  const I18N = {
    lang,
    locale: lang === "en" ? "en-GB" : "de-AT",
    t: (de, en) => (lang === "en" ? en : de),
    set(l) {
      try { localStorage.setItem("sfLang", l); } catch (e) { /* egal */ }
      const u = new URL(location.href);
      u.searchParams.set("lang", l);
      location.href = u.toString();
    },
  };
  window.I18N = I18N;
  window.t = I18N.t;

  function apply() {
    if (lang === "en") {
      document.querySelectorAll("[data-en]").forEach((el) => { el.innerHTML = el.dataset.en; });
      document.querySelectorAll("[data-ph-en]").forEach((el) => { el.placeholder = el.dataset.phEn; });
      document.querySelectorAll("[data-title-en]").forEach((el) => { el.title = el.dataset.titleEn; });
      const te = document.querySelector('meta[name="title-en"]');
      if (te) document.title = te.content;
    }
    const bar = document.querySelector(".topbar-in");
    if (bar && !bar.querySelector(".langsw")) {
      const sw = document.createElement("div");
      sw.className = "langsw no-print";
      sw.setAttribute("role", "group");
      sw.setAttribute("aria-label", lang === "en" ? "Language" : "Sprache");
      sw.innerHTML = ["de", "en"].map((l) =>
        `<button type="button" data-lang="${l}" aria-pressed="${l === lang}">${l.toUpperCase()}</button>`).join("");
      sw.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-lang]");
        if (b && b.dataset.lang !== lang) I18N.set(b.dataset.lang);
      });
      bar.appendChild(sw);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply);
  else apply();
})();
