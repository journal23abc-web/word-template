/* Journal identity and canonical submission routes for the public author tool. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JepsiAuthorContext = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const DEFAULT_JOURNAL = "https://journal.globresco.com/index.php/JEPSI";
  const DEFAULT_NAME = "Journal of Education Psychology and Social Development";
  const COLORS = { primary: "#65669e", button: "#4e4f86", deep: "#3f4070", background: "#f5f9f1", tint: "#f4f4f9" };
  const FONTS = { jakarta: "'Plus Jakarta Sans',system-ui,sans-serif", inter: "'Inter',system-ui,sans-serif", system: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif' };
  function httpUrl(value, base) {
    try { const u = new URL(value, base); return /^(https?:)$/.test(u.protocol) && !u.username && !u.password ? u : null; }
    catch (_) { return null; }
  }
  function journalRoute(journalUrl, route) {
    const u = new URL(journalUrl); u.hash = "";
    if (u.searchParams.has("journal") || u.searchParams.has("page")) {
      const [page,op] = route.split("/"); u.searchParams.set("page",page || "index");
      if (op) u.searchParams.set("op",op); else u.searchParams.delete("op");
    } else {
      u.pathname = u.pathname.replace(/\/index\/?$/, "").replace(/\/+$/, "") + (route ? "/" + route : "");
      u.search = "";
    }
    return u.href;
  }
  function resolve(search, pageHref) {
    const here = new URL(pageHref), params = new URLSearchParams(search);
    const back = params.get("return"), candidate = back && httpUrl(back, here.href);
    const journal = candidate && candidate.origin === here.origin && candidate.pathname !== here.pathname ? candidate.href : DEFAULT_JOURNAL;
    let brand = {};
    try { const raw = params.get("brand"); if (raw && raw.length <= 4096) { const value = JSON.parse(raw); if (value && typeof value === "object" && !Array.isArray(value)) brand = value; } } catch (_) { /* use the journal defaults */ }
    const text = (value, fallback, max) => typeof value === "string" && value.trim() ? value.trim().slice(0,max) : fallback;
    const asset = (value, allowHostedPhoto) => {
      if (typeof value !== "string" || !value.trim()) return "";
      const url = httpUrl(value, here.href);
      return url && (url.origin === new URL(journal).origin || (allowHostedPhoto && url.protocol === "https:")) && /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(url.pathname) ? url.href : "";
    };
    const colors = Object.assign({}, COLORS);
    Object.keys(colors).forEach((key) => { if (typeof (brand.colors || {})[key] === "string" && /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(brand.colors[key])) colors[key] = brand.colors[key]; });
    return {
      journalUrl: journal, submitUrl: journalRoute(journal,"about/submissions"),
      name: text(brand.name,DEFAULT_NAME,200), acronym: text(brand.acronym,"JEPSI",24),
      icon: Object.prototype.hasOwnProperty.call(brand,"icon") ? asset(brand.icon) : "images/jepsi-favicon.png",
      heroImage: asset(brand.heroImage,true), font: Object.prototype.hasOwnProperty.call(FONTS,brand.font) ? brand.font : "jakarta", colors,
    };
  }
  return { DEFAULT_JOURNAL, DEFAULT_NAME, COLORS, FONTS, resolve, journalRoute };
});
